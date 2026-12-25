import { isBotWall } from "./bot-walls.js";
import robotsParser from "robots-parser";

/** @typedef {import("./audit/types").FetchedText} RobotsFile */
/** @typedef {{ agent: string, product: string, purpose?: string, usageToken?: boolean, store?: boolean, languages?: string[] }} Crawler */
/** @typedef {{ url?: string, status?: number | null, error?: unknown, plainFailed?: boolean, headers?: Record<string, unknown>, body?: string }} ProbeResult */
/** @typedef {{ search?: boolean, "ai-input"?: boolean, "ai-train"?: boolean }} ContentSignal */

/** @type {Crawler[]} */
export const SEARCH_CRAWLERS = [
  { agent: "Googlebot", product: "Google Search" },
  { agent: "Bingbot", product: "Bing" }
];

/** @type {Crawler[]} */
export const GOOGLE_PRODUCT_CRAWLERS = [
  { agent: "Googlebot-Image", product: "Google Images" },
  { agent: "Storebot-Google", product: "Google Shopping", store: true },
  { agent: "Google-CloudVertexBot", product: "Vertex AI Search" }
];

export const REGIONAL_SEARCH_CRAWLERS = [
  { agent: "Applebot", product: "Apple Spotlight, Siri and Safari suggestions", languages: [] },
  { agent: "YandexBot", product: "Yandex", languages: ["ru", "kk", "be", "uz"] },
  { agent: "Baiduspider", product: "Baidu", languages: ["zh"] },
  { agent: "Yeti", product: "Naver", languages: ["ko"] },
  { agent: "SeznamBot", product: "Seznam", languages: ["cs"] },
  { agent: "Slurp", product: "Yahoo Search", languages: [] }
];

export function regionalCrawlersFor(lang = "") {
  const primary = String(lang || "")
    .toLowerCase()
    .split(/[-_]/)[0];
  return REGIONAL_SEARCH_CRAWLERS.filter((bot) => !bot.languages.length || bot.languages.includes(primary));
}

/** @type {Crawler[]} */
export const AI_CRAWLERS = [
  { agent: "OAI-SearchBot", product: "ChatGPT search", purpose: "answers" },
  { agent: "ChatGPT-User", product: "ChatGPT", purpose: "answers" },
  { agent: "PerplexityBot", product: "Perplexity", purpose: "answers" },
  { agent: "Perplexity-User", product: "Perplexity", purpose: "answers" },
  { agent: "Claude-SearchBot", product: "Claude search", purpose: "answers" },
  { agent: "Claude-User", product: "Claude", purpose: "answers" },
  { agent: "DuckAssistBot", product: "DuckDuckGo AI answers", purpose: "answers" },
  { agent: "MistralAI-User", product: "Mistral Le Chat", purpose: "answers" },
  { agent: "Google-Agent", product: "Google AI agents acting for a user", purpose: "answers" },
  { agent: "meta-webindexer", product: "Meta AI search", purpose: "answers" },
  { agent: "Amzn-SearchBot", product: "Alexa and Alexa for Shopping answers", purpose: "answers" },
  { agent: "Amzn-User", product: "Alexa, fetching a page a user asked about", purpose: "answers" },
  { agent: "GPTBot", product: "OpenAI model training", purpose: "training" },
  { agent: "ClaudeBot", product: "Anthropic model training", purpose: "training", usageToken: true },
  { agent: "Google-Extended", product: "Gemini training and grounding", purpose: "training" },
  { agent: "Applebot-Extended", product: "Apple Intelligence training", purpose: "training" },
  { agent: "Meta-ExternalAgent", product: "Meta AI training", purpose: "training" },
  { agent: "Amazonbot", product: "Amazon model training", purpose: "training" },
  { agent: "CCBot", product: "Common Crawl", purpose: "training" }
];

export const KEY_SECTION_PATTERN =
  /^\/(blog|docs?|documentation|guides?|help|support|learn|resources|articles?|pricing|plans|compare|comparisons?|alternatives?|vs|features?|products?|solutions?)(\/|$)/i;

const GOOGLEBOT_FALLBACK = new Set(["Googlebot-Image", "Applebot"]);
export const TRAINING_USAGE_TOKEN = "__usage_ai-training";

/** @param {RobotsFile | null | undefined} robots */
export function robotsUnavailable(robots) {
  const status = Number(robots?.status) || 0;
  return !robots?.ok && status >= 400 && status < 500 && status !== 429;
}

/** @param {RobotsFile | null | undefined} robots
 * @param {string} pageUrl */
export function robotsAccess(robots, pageUrl) {
  if (robotsUnavailable(robots)) robots = { ...robots, ok: true, body: "" };
  if (!robots?.ok || typeof robots.body !== "string") return null;
  const robotsUrl = robots.url || new URL("/robots.txt", pageUrl).href;
  const parser = robotsParser(robotsUrl, robots.body);
  const target = new URL(pageUrl);
  const probe = `${new URL(robotsUrl).origin}${target.pathname}${target.search}`;
  const named = new Set(
    [...robots.body.matchAll(/^\s*user-agent\s*:\s*([^\s#]+)/gim)].map((match) => match[1].toLowerCase())
  );
  const body = robots.body;
  /** @param {number} line */
  const lineText = (line) => (line > 0 ? body.split(/\r?\n/)[line - 1].trim() : "");
  const usageBlocked =
    named.has(TRAINING_USAGE_TOKEN) && parser.isAllowed(probe, TRAINING_USAGE_TOKEN) === false
      ? lineText(parser.getMatchingLineNumber(probe, TRAINING_USAGE_TOKEN))
      : "";
  /** @param {Crawler} bot */
  const check = ({ agent, usageToken, ...rest }) => {
    const ruleAgent =
      GOOGLEBOT_FALLBACK.has(agent) && !named.has(agent.toLowerCase()) && named.has("googlebot") ? "Googlebot" : agent;
    if (usageToken && usageBlocked && !named.has(agent.toLowerCase())) {
      return { agent, ...rest, allowed: false, rule: `User-agent: ${TRAINING_USAGE_TOKEN} ${usageBlocked}` };
    }
    return {
      agent,
      ...rest,
      allowed: parser.isAllowed(probe, ruleAgent) !== false,
      rule: lineText(parser.getMatchingLineNumber(probe, ruleAgent))
    };
  };
  const search = SEARCH_CRAWLERS.map(check);
  const ai = AI_CRAWLERS.map(check);
  const google = GOOGLE_PRODUCT_CRAWLERS.map(check);
  const searchBlocked = search.some((bot) => !bot.allowed);
  const regional = REGIONAL_SEARCH_CRAWLERS.map(check);
  return {
    path: `${target.pathname}${target.search}`,
    sitemaps: parser.getSitemaps(),
    search,
    ai,
    blockedSearch: search.filter((bot) => !bot.allowed),
    blockedGoogleProducts: search.some((bot) => bot.agent === "Googlebot" && !bot.allowed)
      ? []
      : google.filter((bot) => !bot.allowed),
    blockedRegionalSearch: searchBlocked ? [] : regional.filter((bot) => !bot.allowed),
    blockedAnswerBots: ai.filter((bot) => bot.purpose === "answers" && !bot.allowed),
    blockedTrainingBots: ai.filter((bot) => bot.purpose === "training" && !bot.allowed)
  };
}

/** @param {RobotsFile | null | undefined} robots
 * @param {string[]} urls */
export function sectionBlocks(robots, urls = [], limit = 8) {
  if (!robots?.ok || typeof robots.body !== "string") return [];
  const robotsUrl = robots.url || "";
  const origin = URL.canParse(robotsUrl) ? new URL(robotsUrl).origin : "";
  if (!origin) return [];
  const body = robots.body;
  const parser = robotsParser(robotsUrl, body);
  const bots = [
    ...SEARCH_CRAWLERS.map((bot) => ({ ...bot, purpose: "search" })),
    ...AI_CRAWLERS.filter((bot) => bot.purpose === "answers")
  ];
  const seen = new Set();
  const out = [];
  for (const raw of urls) {
    let target;
    try {
      target = new URL(raw);
    } catch {
      continue;
    }
    if (target.origin !== origin) continue;
    const section = target.pathname.match(KEY_SECTION_PATTERN)?.[1]?.toLowerCase();
    if (!section || seen.has(section)) continue;
    seen.add(section);
    const probe = `${origin}${target.pathname}${target.search}`;
    const blocked = bots
      .filter((bot) => parser.isAllowed(probe, bot.agent) === false)
      .map((bot) => {
        const line = parser.getMatchingLineNumber(probe, bot.agent);
        return {
          agent: bot.agent,
          product: bot.product,
          purpose: bot.purpose,
          rule: line > 0 ? body.split(/\r?\n/)[line - 1].trim() : ""
        };
      });
    if (blocked.length) out.push({ path: target.pathname, url: probe, blocked });
    if (seen.size >= limit) break;
  }
  return out;
}

/** @param {string} startUrl
 * @param {string[]} hrefs */
export function contentSubdomains(startUrl, hrefs = [], limit = 2) {
  let site;
  try {
    site = new URL(startUrl).hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return [];
  }
  const origins = new Set();
  for (const href of hrefs) {
    let url;
    try {
      url = new URL(href);
    } catch {
      continue;
    }
    const host = url.hostname.toLowerCase();
    if (!/^https?:$/.test(url.protocol) || !host.endsWith(`.${site}`)) continue;
    const label = host.slice(0, -site.length - 1);
    if (!/^(docs|developers?|dev|blog|help|support|learn|kb|guides?)$/.test(label)) continue;
    origins.add(url.origin);
    if (origins.size >= limit) break;
  }
  return [...origins];
}

/** @param {unknown} url */
const siteHost = (url) => {
  try {
    return new URL(String(url)).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

/** @param {unknown} error */
export const probeDropped = (error) =>
  /socket|reset|hang up|closed|terminated|connection lost|fetch failed|network/i.test(String(error || "")) &&
  !/time ?out|timed out|abort/i.test(String(error));

/** @param {ProbeResult | null | undefined} baseline
 * @param {ProbeResult | null | undefined} probe */
export function probeRedirectedAway(baseline, probe) {
  const home = siteHost(baseline?.url);
  const landed = siteHost(probe?.url);
  return Boolean(home && landed && home !== landed);
}

/** @param {ProbeResult | null | undefined} baseline
 * @param {ProbeResult | null | undefined} probe */
export function firewallBlocked(baseline, probe) {
  /** @param {unknown} status */
  const ok = (status) => Number(status) >= 200 && Number(status) < 400;
  if (!ok(baseline?.status) || !probe) return false;
  if (!probe.status) return !baseline?.plainFailed && probeDropped(probe.error);
  if (probeRedirectedAway(baseline, probe)) return true;
  if ([401, 402, 403, 406, 429, 451, 503].includes(Number(probe.status))) return true;
  if (Number(probe.status) === 0 && probe.error) return true;
  if (isBotWall(probe) && !isBotWall(baseline)) return true;
  const mitigated = String(probe.headers?.["cf-mitigated"] || "").toLowerCase();
  if (mitigated === "challenge") return true;
  const head = String(probe.body || "").slice(0, 4000);
  return /<title>\s*(just a moment|attention required|access denied|verifying you are human)/i.test(head);
}

export const AI_PROBE_AGENTS = [
  {
    agent: "OAI-SearchBot",
    userAgent:
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot"
  },
  {
    agent: "ChatGPT-User",
    userAgent:
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot"
  },
  {
    agent: "PerplexityBot",
    userAgent:
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)"
  },
  {
    agent: "Claude-SearchBot",
    userAgent:
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-SearchBot/1.0; +https://www.anthropic.com)"
  }
];

/** @param {{ agent: string, product: string, rule?: string }[]} bots */
export function describeBlocked(bots = []) {
  return bots.map((bot) => `${bot.agent} (${bot.product})${bot.rule ? ` by "${bot.rule}"` : ""}`).join("; ");
}

/** @param {{ url?: string, body: string }} robots */
function usageTokenBlocksRoot(robots) {
  if (!new RegExp(`^\\s*user-agent\\s*:\\s*${TRAINING_USAGE_TOKEN}\\b`, "im").test(robots.body)) return false;
  const robotsUrl = robots.url || "https://example.invalid/robots.txt";
  return robotsParser(robotsUrl, robots.body).isAllowed(new URL("/", robotsUrl).href, TRAINING_USAGE_TOKEN) === false;
}

/** @param {RobotsFile | null | undefined} robots
 * @param {Record<string, unknown> | null} [homeHeaders] */
export function contentUsageOf(robots, homeHeaders = {}) {
  const lines = [];
  if (robots?.ok && typeof robots.body === "string")
    for (const match of robots.body.matchAll(/^\s*content-usage\s*:\s*(.+?)\s*$/gim)) lines.push(match[1]);
  const header = Object.entries(homeHeaders || {}).find(([name]) => name.toLowerCase() === "content-usage")?.[1];
  if (header) lines.push(String(header));
  const text = lines.join(", ").toLowerCase();
  const signals = contentSignalGroups(robots?.ok ? robots.body : "");
  const usageToken =
    robots?.ok &&
    typeof robots.body === "string" &&
    usageTokenBlocksRoot(/** @type {{ url?: string, body: string }} */ (robots));
  return {
    declared: lines.length > 0 || signals.some((group) => group.signal) || usageToken,
    lines,
    usageToken,
    noTraining:
      /\btrain-ai\s*=\s*n\b/.test(text) || signals.some((group) => group.signal?.["ai-train"] === false) || usageToken,
    signals
  };
}

/** @type {Record<string, boolean>} */
const SIGNAL_VALUE = { yes: true, y: true, no: false, n: false };

/** @param {unknown} [value]
 * @returns {ContentSignal | null} */
export function parseContentSignal(value = "") {
  /** @type {Record<string, boolean>} */
  const signal = {};
  for (const part of String(value).split(",")) {
    const [rawKey, rawValue] = part.split("=").map((item) =>
      String(item || "")
        .trim()
        .toLowerCase()
    );
    if (["search", "ai-input", "ai-train"].includes(rawKey) && rawValue in SIGNAL_VALUE)
      signal[rawKey] = SIGNAL_VALUE[rawValue];
  }
  return Object.keys(signal).length ? signal : null;
}

/** @param {unknown} [body] */
export function contentSignalGroups(body = "") {
  /** @typedef {{ agents: string[], signal: ContentSignal | null, rules: number }} SignalGroup */
  /** @type {SignalGroup[]} */
  const groups = [];
  /** @type {SignalGroup | null} */
  let current = null;
  let lastWasAgent = false;
  for (const raw of String(body || "").split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const match = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!match) continue;
    const field = match[1].toLowerCase();
    if (field === "user-agent") {
      if (!lastWasAgent || !current) {
        current = { agents: [], signal: null, rules: 0 };
        groups.push(current);
      }
      current.agents.push(match[2]);
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!current) continue;
    if (field === "content-signal")
      current.signal = { ...(current.signal || {}), ...(parseContentSignal(match[2]) || {}) };
    else if (field === "allow" || field === "disallow") current.rules += 1;
  }
  return groups.map((group) => ({
    ...group,
    signal: group.signal && Object.keys(group.signal).length ? group.signal : null
  }));
}

/** @param {unknown} [body] */
export function rslLicenseOf(body = "") {
  return [...String(body || "").matchAll(/^\s*license\s*:\s*(\S+)\s*$/gim)].map((match) => match[1]).slice(0, 3);
}
