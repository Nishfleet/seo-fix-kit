import { hasNoindex, mayBeGeneralNoindex } from "../robots-directives.js";
import { agentDecision, parseRobots } from "./generators.js";
import { LIVE_HEADERS } from "./live-slugs.js";

/** @typedef {import("./generators.js").ToolValues} ToolValues */
/** @typedef {import("./generators.js").TextMeasure} TextMeasure */
/** @typedef {import("./generators.js").RobotsRule} RobotsRule */
/** @typedef {{ level: "warn" | "error" | "info" | "fail", text: string, href?: string, retry?: boolean }} LiveNote */
/** @typedef {{ title?: string, canonical?: string, canonicalCount?: number, metaRobots?: string, rawWords?: number, jsonLd?: { text: string, types: string[] }[], jsonLdProblems?: string[], microdata?: boolean }} LivePage */
/** @typedef {{ off?: boolean, reason?: string, scope?: string, metrics?: Record<string, number | null | undefined> }} LiveCrux */
/** @typedef {{ error?: string, botWall?: boolean, wallText?: string, wallHref?: string, limited?: boolean, server?: boolean, invalid?: boolean, url?: string, finalUrl: string, status: number, chain?: { status: number, from: string, to: string }[], headers?: Record<string, string | undefined>, page?: LivePage, robotsTxt?: string, aiFirewall?: Record<string, string>, aiNotes?: LiveNote[], aiWalled?: string, crux?: LiveCrux | null }} LiveToolData */

/** @param {string} text @returns {LiveNote} */
const warn = (text) => ({ level: "warn", text });
/** @param {string} text @returns {LiveNote} */
const error = (text) => ({ level: "error", text });
/** @param {string} text @returns {LiveNote} */
const info = (text) => ({ level: "info", text });
/** @param {string} text @returns {LiveNote} */
const didNotRun = (text) => ({ level: "fail", text });
/** @param {string} text @returns {LiveNote} */
const limitReached = (text) => ({ level: "fail", text, retry: false });
/** @template [P=null] @param {{ notes?: LiveNote[], preview?: P, code?: string, codeLabel?: string, filename?: string, language?: string, checked?: boolean, unreached?: boolean }} input */
const result = ({
  notes = [],
  preview,
  code = "",
  filename = "",
  codeLabel,
  language = "text",
  checked = true,
  unreached = false
}) => ({
  checked,
  unreached,
  code,
  language,
  filename,
  ...(codeLabel ? { codeLabel } : {}),
  notes,
  preview: preview ?? null
});

/** @param {string} what */
const waiting = (what) =>
  result({ notes: [info(`Enter a public URL and press Check to ${what}.`)], preview: null, checked: false });

/** @type {LiveNote} */
const FREE_ACCOUNT = { level: "info", text: "Create a free account to audit your whole site.", href: "/#get-started" };

/** @param {LiveToolData} data */
const failed = (data) =>
  result({
    notes: data.botWall
      ? [{ ...warn(/** @type {string} the route sets wallText with botWall */ (data.wallText)), href: data.wallHref }]
      : data.limited
        ? [
            limitReached(/** @type {string} callers run failed only once error or botWall is set */ (data.error)),
            FREE_ACCOUNT
          ]
        : data.server
          ? [didNotRun(/** @type {string} callers run failed only once error or botWall is set */ (data.error))]
          : data.invalid
            ? [{ ...didNotRun("Fix the address above, then check again."), retry: false }]
            : [didNotRun(/** @type {string} callers run failed only once error or botWall is set */ (data.error))],
    checked: false,
    unreached: !data.botWall && !data.server && !data.limited
  });

/** @param {LiveToolData} data @param {string} name @returns {string} */
const header = (data, name) => data.headers?.[name] ?? "";

export const AI_CRAWLERS = [
  ["OAI-SearchBot", "ChatGPT search"],
  ["ChatGPT-User", "ChatGPT, when a user asks"],
  ["GPTBot", "OpenAI training"],
  ["Claude-SearchBot", "Claude search"],
  ["Claude-User", "Claude, when a user asks"],
  ["ClaudeBot", "Anthropic training"],
  ["PerplexityBot", "Perplexity search"],
  ["Google-Extended", "Gemini training"],
  ["Applebot-Extended", "Apple Intelligence training"],
  ["CCBot", "Common Crawl"],
  ["Bingbot", "Bing and Copilot"],
  ["Googlebot", "Google Search and AI Overviews"]
];

/** @param {string | null | undefined} robotsText @param {string} agent @param {string} path */
export function robotsAllows(robotsText, agent, path) {
  const { allowed, winner, usageToken } = agentDecision(parseRobots(robotsText || ""), agent, path);
  return { allowed, rule: winner, ...(usageToken ? { usageToken } : {}) };
}

/** @param {string} url */
const pathOf = (url) => {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return "/";
  }
};

/** @param {ToolValues} _values @param {TextMeasure | undefined} _measure @param {LiveToolData | null | undefined} data */
export function redirectCheck(_values, _measure, data) {
  if (!data) return waiting("follow its redirects");
  if (data.error || data.botWall) return failed(data);
  const hops = data.chain || [];
  const notes = [];
  if (hops.length > 1)
    notes.push(
      warn(`${hops.length} redirects in a row. Point links and the first redirect straight at the final URL.`)
    );
  for (const hop of hops)
    if ([302, 303, 307].includes(hop.status))
      notes.push(warn(`${hop.from} uses a temporary ${hop.status} redirect. Use 301 or 308 if the move is permanent.`));
  const drops = hops.some((hop) => hop.from.startsWith("https:") && hop.to.startsWith("http:"));
  if (drops) notes.push(error("A redirect drops from HTTPS to HTTP."));
  if (data.status >= 400) notes.push(error(`The final URL returns ${data.status}.`));
  return result({
    notes,
    preview: {
      kind: "verdict",
      ok: !drops && data.status < 400,
      headline: hops.length
        ? `${hops.length} redirect${hops.length === 1 ? "" : "s"}, then ${data.status}`
        : `No redirect: ${data.status}`,
      details: [
        ...hops.map((hop, index) => ({ label: `Hop ${index + 1} (${hop.status})`, value: `${hop.from} → ${hop.to}` })),
        { label: `Final (${data.status})`, value: data.finalUrl }
      ]
    }
  });
}

/** @param {string} value */
const joinedNoindexNote = (value) =>
  `X-Robots-Tag is "${value}". If noindex is its own header line, every crawler drops this URL. Check with curl -I.`;

const HEADER_TILE_SHORT = 16;

/** @param {ToolValues} _values @param {TextMeasure | undefined} _measure @param {LiveToolData | null | undefined} data */
export function headerCheck(_values, _measure, data) {
  if (!data) return waiting("read its response headers");
  if (data.error || data.botWall) return failed(data);
  const notes = [];
  const failing = data.status >= 400;
  if (failing) notes.push(error(`The URL returns ${data.status}, so search engines won't index it.`));
  const robots = header(data, "x-robots-tag");
  if (hasNoindex(robots)) notes.push(error(`X-Robots-Tag says "${robots}", so search engines will drop this URL.`));
  else if (mayBeGeneralNoindex(robots)) notes.push(warn(joinedNoindexNote(robots)));
  if (/text\/html/i.test(header(data, "content-type")) && !header(data, "content-encoding"))
    notes.push(warn("The HTML is not compressed. Turn on Brotli or gzip."));
  if (!header(data, "cache-control"))
    notes.push(info("No Cache-Control header. Set one so browsers and CDNs can cache."));
  if (data.finalUrl.startsWith("https:") && !header(data, "strict-transport-security"))
    notes.push(info("No Strict-Transport-Security header. Add one so browsers always use HTTPS."));
  if (!header(data, "x-content-type-options")) notes.push(info("Add X-Content-Type-Options: nosniff."));
  const output = result({
    notes,
    preview: {
      kind: "stats",
      rows: [
        { label: "Status", value: String(data.status), ...(failing ? { tone: "bad" } : {}) },
        ...LIVE_HEADERS.filter((name) => header(data, name))
          .map((name) => ({ label: name, value: header(data, name).slice(0, 240) }))
          .map(
            (row) =>
              /** @type {{ label: string, value: string, wide?: boolean }} */ (
                row.value.length > HEADER_TILE_SHORT ? { ...row, wide: true } : row
              )
          )
          .sort((a, b) => Number(Boolean(a.wide)) - Number(Boolean(b.wide)))
      ]
    }
  });
  return { ...output, countsTips: true };
}

const LINK_ENTRY = /<([^>]*)>([^<]*)/g;
const LINK_REL = /;\s*rel\s*=\s*(?:"([^"]*)"|([^\s;,]*))/i;

/** @param {unknown} link @param {string} baseUrl */
export function linkHeaderCanonical(link, baseUrl) {
  for (const [, target, params] of String(link || "").matchAll(LINK_ENTRY)) {
    const rel = LINK_REL.exec(params);
    if (!(rel?.[1] ?? rel?.[2] ?? "").toLowerCase().split(/\s+/).includes("canonical")) continue;
    try {
      return new URL(target.trim(), baseUrl).href;
    } catch {
      return target.trim();
    }
  }
  return "";
}

/** @param {string} url */
const comparable = (url) => {
  try {
    const parsed = new URL(url);
    parsed.hash = "";
    return parsed.href.replace(/%[0-9a-f]{2}/gi, (escape) => escape.toUpperCase());
  } catch {
    return url;
  }
};

/** @param {string} a @param {string} b */
const samePage = (a, b) => comparable(a) === comparable(b);

/** @param {ToolValues} _values @param {TextMeasure | undefined} _measure @param {LiveToolData | null | undefined} data */
export function indexabilityCheck(_values, _measure, data) {
  if (!data) return waiting("check whether it can be indexed");
  if (data.error || data.botWall) return failed(data);
  const page = data.page || {};
  const fileType = header(data, "content-type").split(";")[0].trim().toLowerCase();
  const isFile = !fileType.includes("html");
  const blockers = [];
  if (data.status !== 200) blockers.push(error(`The URL returns ${data.status}, not 200.`));
  const metaRobots = page.metaRobots || "";
  if (hasNoindex(metaRobots)) blockers.push(error(`The robots meta tag says "${metaRobots}".`));
  if (hasNoindex(header(data, "x-robots-tag")))
    blockers.push(error(`The X-Robots-Tag header says "${header(data, "x-robots-tag")}".`));
  const headerMaybe = mayBeGeneralNoindex(header(data, "x-robots-tag"));
  const googlebot = robotsAllows(data.robotsTxt || "", "Googlebot", pathOf(data.finalUrl));
  if (!googlebot.allowed)
    blockers.push(
      error(
        `robots.txt blocks Googlebot with "Disallow: ${/** @type {RobotsRule} a blocked path always has a deciding rule */ (googlebot.rule).path}".`
      )
    );
  const notes = [...blockers];
  if (!blockers.length && headerMaybe) notes.push(warn(joinedNoindexNote(header(data, "x-robots-tag"))));
  const canonical = page.canonical || linkHeaderCanonical(header(data, "link"), data.finalUrl);
  if (canonical && !samePage(canonical, data.finalUrl))
    notes.push(
      warn(`The canonical points at ${canonical}, so search engines will usually index that URL instead of this one.`)
    );
  if (!canonical && !isFile) notes.push(warn("No canonical tag. Add one that points at this URL."));
  if (Number(page.canonicalCount) > 1) notes.push(error(`${page.canonicalCount} canonical tags. Keep exactly one.`));
  if (!fileType) notes.push(warn("The server sends no Content-Type header, so crawlers have to guess the file type."));
  if (data.chain?.length) notes.push(info(`These results are for ${data.finalUrl}, where the URL redirects.`));
  if (!page.title && !isFile) notes.push(warn("The page has no title."));
  return result({
    notes,
    preview: {
      kind: "verdict",
      ok: !blockers.length,
      headline: blockers.length
        ? "Not indexable"
        : headerMaybe
          ? "Probably indexable, check the header"
          : isFile
            ? `Indexable file (${fileType || "no content type"})`
            : "Indexable",
      details: [
        { label: "Status", value: String(data.status) },
        { label: "Canonical", value: canonical || "None" },
        { label: "Robots meta", value: metaRobots || "None" },
        { label: "X-Robots-Tag", value: header(data, "x-robots-tag") || "None" },
        {
          label: "robots.txt (Googlebot)",
          value: googlebot.allowed
            ? "Allowed"
            : `Disallow: ${/** @type {RobotsRule} a blocked path always has a deciding rule */ (googlebot.rule).path}`
        }
      ]
    }
  });
}

/** @param {ToolValues} _values @param {TextMeasure | undefined} _measure @param {LiveToolData | null | undefined} data */
export function aiCrawlerCheck(_values, _measure, data) {
  if (!data) return waiting("see which AI crawlers may read it");
  if (data.error || (data.botWall && !data.aiFirewall)) return failed(data);
  const path = pathOf(data.finalUrl);
  const rows = AI_CRAWLERS.map(([agent, label]) => ({
    agent,
    label,
    ...robotsAllows(data.robotsTxt || "", agent, path)
  }));
  const fw = data.aiFirewall || {};
  const blocked = rows.filter((row) => !row.allowed);
  const notes = data.botWall ? failed(data).notes : [];
  const failing = !data.botWall && data.status >= 400;
  if (failing) notes.push(error(`The URL returns ${data.status}, so there is no page here for crawlers to read.`));
  const search = blocked.filter((row) => /search|asks|Bing|Google Search/.test(row.label));
  if (search.length)
    notes.push(
      error(`robots.txt blocks ${search.map((row) => row.agent).join(", ")}, so they cannot find or cite this page.`)
    );
  const training = blocked.filter((row) => !search.includes(row));
  if (training.length)
    notes.push(
      info(
        `Training crawlers blocked: ${training.map((row) => row.agent).join(", ")}. Your choice; it does not stop search or answer bots.`
      )
    );
  if (rows.some((row) => row.usageToken))
    notes.push(
      info(
        "ClaudeBot follows your __usage_ai-training group. Only Anthropic honours it so far; other training crawlers need their own Disallow groups."
      )
    );
  const words = data.page?.rawWords ?? 0;
  if (words < 120 && !data.botWall && !failing)
    notes.push(
      warn(
        `${words ? `The raw HTML has only ${words} word${words === 1 ? "" : "s"}.` : "The raw HTML has no words."} Most AI crawlers skip JavaScript, so content added by scripts is invisible to them.`
      )
    );
  if (!data.robotsTxt) notes.push(info("No robots.txt found, so every crawler is allowed by default."));
  notes.push(...(data.aiNotes || []));
  return result({
    notes,
    preview: {
      kind: "verdict",
      ok: !search.length && !data.aiWalled && !failing,
      headline: search.length
        ? `${search.length} search or answer crawler${search.length === 1 ? "" : "s"} blocked`
        : data.aiWalled || (failing ? `The URL returns ${data.status}` : "AI search crawlers may read this page"),
      details: rows.map((row) => ({
        label: `${row.agent} (${row.label})`,
        value:
          (row.allowed
            ? "Allowed"
            : `Blocked by Disallow: ${/** @type {RobotsRule} a blocked path always has a deciding rule */ (row.rule).path}`) +
          (fw[row.agent] || "")
      }))
    }
  });
}

/** @param {ToolValues} _values @param {TextMeasure | undefined} _measure @param {LiveToolData | null | undefined} data */
export function structuredDataCheck(_values, _measure, data) {
  if (!data) return waiting("validate its structured data");
  if (data.error || data.botWall) return failed(data);
  const blocks = data.page?.jsonLd || [];
  const notes = (data.page?.jsonLdProblems || []).map((text) => error(text));
  if (data.status >= 400)
    notes.push(error(`The URL returns ${data.status}, so this checks the error page, not the page you meant.`));
  else if (!blocks.length)
    notes.push(warn("No JSON-LD found in the raw HTML. Add schema.org markup that matches the page."));
  if (data.page?.microdata) notes.push(info("The page also uses microdata. JSON-LD is easier to keep correct."));
  return result({
    notes,
    code: blocks.map((block) => block.text).join("\n\n"),
    codeLabel: "JSON-LD found",
    language: "json",
    preview: {
      kind: "stats",
      rows: [
        { label: "JSON-LD blocks", value: String(blocks.length) },
        { label: "Types found", value: [...new Set(blocks.flatMap((block) => block.types))].join(", ") || "None" }
      ]
    }
  });
}

/** @type {Record<string, [string, number, number, (v: number) => string]>} */
const VITAL = {
  largest_contentful_paint: ["LCP", 2500, 4000, (v) => `${(v / 1000).toFixed(1)} s`],
  interaction_to_next_paint: ["INP", 200, 500, (v) => `${Math.round(v)} ms`],
  cumulative_layout_shift: ["CLS", 0.1, 0.25, (v) => Number(v).toFixed(2)],
  first_contentful_paint: ["FCP", 1800, 3000, (v) => `${(v / 1000).toFixed(1)} s`],
  experimental_time_to_first_byte: ["TTFB", 800, 1800, (v) => `${(v / 1000).toFixed(1)} s`]
};

/** @param {ToolValues} _values @param {TextMeasure | undefined} _measure @param {LiveToolData | null | undefined} data */
export function vitalsCheck(_values, _measure, data) {
  if (!data) return waiting("look up its real-user Core Web Vitals");
  if (data.error || data.botWall) return failed(data);
  const crux = data.crux;
  if (crux?.off)
    return result({
      notes: [limitReached(/** @type {string} the route sends a reason with off */ (crux.reason))],
      checked: false
    });
  if (!crux?.metrics)
    return result({
      notes: [
        info(
          crux?.reason ||
            "Chrome has no real-user data for this page or its origin yet. Pages need enough Chrome visitors to appear."
        )
      ]
    });
  const notes = [];
  const rows = [];
  for (const [key, [label, good, poor, format]] of Object.entries(VITAL)) {
    const value = crux.metrics[key];
    if (value === undefined || value === null) continue;
    const rating = value <= good ? "good" : value <= poor ? "needs improvement" : "poor";
    rows.push({ label, value: `${format(value)} (${rating})` });
    if (rating !== "good" && ["LCP", "INP", "CLS"].includes(label))
      notes.push((rating === "poor" ? error : warn)(`${label} is ${format(value)} at the 75th percentile: ${rating}.`));
  }
  if (crux.scope === "origin")
    notes.push(info("Not enough data for this page, so these numbers are for the whole site."));
  return result({
    notes,
    preview: {
      kind: "stats",
      rows: [{ label: "Data for", value: crux.scope === "origin" ? "Whole site" : "This page" }, ...rows]
    }
  });
}
