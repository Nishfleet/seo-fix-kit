import { adWidth, clipAd } from "./ad-copy.js";
import { csvCell } from "./table-csv.js";
import robotsParser from "robots-parser";
import { adsAccountTeaser } from "./google-ads-audit.js";
import { openaiAccountTeaser } from "./openai-ads-audit.js";
import { brandToken, isBrandQuery } from "./search-opportunities.js";
import { shortPath as pathOf } from "./url.js";
import { forCount } from "./for-count.js";

/** @typedef {import("./audit/types").AdFacts} AdFacts */
/** @typedef {import("./audit/types").AuditFinding} AuditFinding */
/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {import("./audit/types").PageView} PageView */
/** @typedef {import("./google-ads-audit.js").AdsAccountAudit} AdsAccountAudit */
/** @typedef {import("./openai-ads-audit.js").OpenaiAdsAudit} OpenaiAdsAudit */
/** @typedef {PageView & { ads?: AdFacts, links?: { href?: string, text?: string }[] }} AdsView */
/** @typedef {{ ok?: boolean, body?: string, url?: string } | null} RobotsFile */
/** @typedef {{ url: string, finalUrl?: string, status?: number | null }} ClickIdProbe */
/** @typedef {{ query?: string, clicks?: unknown, impressions?: unknown, position?: unknown }} KeywordRow */
/** @typedef {{ status?: string, ideas: { keyword?: string, monthly?: number | null, topOfPageBid?: number | null, competition?: unknown }[] }} KeywordIdeas */
/** @typedef {ReturnType<typeof buildPaidAds>} PaidAds */

export const CLICK_ID_PARAMS = ["gclid", "msclkid", "fbclid", "utm_source", "utm_medium", "utm_campaign"];
const PROBE_VALUE = "sfk-click-test";
const ADS_BOTS = ["AdsBot-Google", "AdsBot-Google-Mobile"];
const LIST = 4;
const HEADLINE_MAX = 30;
const DESCRIPTION_MAX = 90;
const PATH_MAX = 15;

/** @type {[string, RegExp][]} */
const SCRIPT_PLATFORMS = [
  ["Google Ads", /googletagmanager\.com\/gtag\/js\?(?:[^#]*&)?id=AW-|googleadservices\.com\/pagead\/conversion/i],
  ["Meta Pixel", /connect\.facebook\.net\/[^/]+\/fbevents\.js/i],
  ["Microsoft Advertising UET", /bat\.bing\.com\/bat\.js/i],
  ["LinkedIn Insight Tag", /snap\.licdn\.com\/li\.lms-analytics/i],
  ["TikTok Pixel", /analytics\.tiktok\.com\/i18n\/pixel/i],
  ["Pinterest Tag", /s\.pinimg\.com\/ct\/core\.js/i],
  ["Reddit Pixel", /redditstatic\.com\/ads\/pixel\.js/i],
  ["X (Twitter) Pixel", /static\.ads-twitter\.com\/uwt\.js/i]
];
/** @type {[string, RegExp][]} */
const REQUEST_PLATFORMS = [
  ["Google Ads", /googleadservices\.com|google\.com\/pagead|doubleclick\.net\/pagead/i],
  ["Meta Pixel", /facebook\.com\/tr/i],
  ["Microsoft Advertising UET", /bat\.bing\.com\/action/i],
  ["LinkedIn Insight Tag", /px\.ads\.linkedin\.com/i],
  ["TikTok Pixel", /analytics\.tiktok\.com/i],
  ["Pinterest Tag", /ct\.pinterest\.com/i],
  ["Reddit Pixel", /alb\.reddit\.com/i],
  ["X (Twitter) Pixel", /analytics\.twitter\.com|t\.co\/i\/adsct/i]
];
/** @type {Record<string, string>} */
const GLOBAL_PLATFORMS = {
  fbq: "Meta Pixel",
  uetq: "Microsoft Advertising UET",
  ttq: "TikTok Pixel",
  lintrk: "LinkedIn Insight Tag",
  pintrk: "Pinterest Tag",
  twq: "X (Twitter) Pixel",
  rdt: "Reddit Pixel"
};
/** @type {[string, RegExp][]} */
const CONSENT_TOOLS = [
  ["Cookiebot", /cookiebot\.com/i],
  ["OneTrust", /cookielaw\.org|onetrust/i],
  ["Usercentrics", /usercentrics/i],
  ["CookieYes", /cookieyes/i],
  ["Termly", /termly\.io/i],
  ["iubenda", /iubenda/i],
  ["Didomi", /didomi/i],
  ["Quantcast Choice", /quantcast/i],
  ["Complianz", /complianz/i],
  ["Osano", /osano/i],
  ["CookieHub", /cookiehub/i],
  ["Axeptio", /axeptio/i],
  ["Klaro", /klaro/i],
  ["Shopify customer privacy", /consent-tracking-api/i]
];
export const PAID_ADS_TITLES = Object.freeze([
  "robots.txt blocks Google Ads from checking your pages",
  "A redirect drops ad click IDs and UTM tags",
  "Google Ads tag runs without consent mode",
  "Consent mode is missing the v2 ad signals",
  "Ad pixels load with no consent banner",
  "Ad conversion tags are missing on some pages",
  "Your homepage has no clear call to action",
  "No privacy policy link on pages that collect data"
]);
const PRIVACY = /privacy|datenschutz|confidentialit|privacidad|privacit|privacybeleid|integritet|rgpd|gdpr/i;

const COMMERCIAL =
  /\b(buy|price|prices|pricing|cost|costs|cheap|cheapest|best|top|vs|versus|alternative|alternatives|review|reviews|near me|hire|service|services|company|agency|software|tool|tools|app|platform|quote|deal|deals|discount|coupon|order|shop|store|for sale|rent|rental|book|booking|consultant|provider|subscription|plans?|trial)\b/i;
const INFORMATIONAL =
  /\b(how|what|why|when|who|guide|tutorial|ideas|examples?|meaning|definition|history|tips|learn|diy)\b/i;

export const NEGATIVE_KEYWORDS = Object.freeze([
  ...["jobs", "job", "careers", "career", "salary", "salaries", "hiring", "internship", "vacancy", "resume"].map(
    (keyword) => ({ keyword, reason: "Job seekers" })
  ),
  ...[
    "tutorial",
    "course",
    "courses",
    "certification",
    "definition",
    "meaning",
    "examples",
    "pdf",
    "wiki",
    "homework"
  ].map((keyword) => ({ keyword, reason: "Research and learning" })),
  ...["free", "crack", "cracked", "torrent", "nulled", "keygen", "apk"].map((keyword) => ({
    keyword,
    reason: "Looking for free or pirated copies"
  })),
  ...["diy", "do it yourself", "how to make"].map((keyword) => ({ keyword, reason: "Do-it-yourself" }))
]);

/** @param {string[]} items */
const listed = (items) =>
  items.slice(0, LIST).join(", ") + (items.length > LIST ? ` and ${items.length - LIST} more` : "");
/** @template T @param {T[]} items */
const uniq = (items) => [...new Set(items)];
/** @param {AuditPage | null | undefined} page @returns {AdsView} */
const viewOf = (page) => (page?.renderMode === "rendered" ? page.rendered : page?.rendered || page?.static) || {};
/** @param {string} value */
const hostOf = (value) => {
  try {
    return new URL(value).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};
/** @param {AuditPage[]} [pages] */
const htmlPages = (pages = []) =>
  pages.filter((page) => page && page.isHtml !== false && !(Number(page.status) >= 400));

/** @param {string} [homeUrl] */
export function clickIdProbeUrls(homeUrl = "") {
  let url;
  try {
    url = new URL(homeUrl);
  } catch {
    return [];
  }
  if (!/^https?:$/.test(url.protocol)) return [];
  /** @param {URL} target */
  const withParams = (target) => {
    for (const param of CLICK_ID_PARAMS) target.searchParams.set(param, PROBE_VALUE);
    return target.href;
  };
  const urls = [withParams(new URL(url.href))];
  const host = url.hostname;
  if (!/^[\d.]+$|:|^localhost$/.test(host) && host.split(".").length >= 2) {
    const variant = new URL(url.href);
    variant.hostname = host.startsWith("www.") ? host.slice(4) : `www.${host}`;
    urls.push(withParams(variant));
  }
  return urls;
}

/** @param {{ finalUrl?: string, status?: number | null } | null} [probe] */
export function droppedClickIds(probe = {}) {
  if (!probe?.finalUrl || !(Number(probe.status) >= 200 && Number(probe.status) < 400)) return [];
  let final;
  try {
    final = new URL(probe.finalUrl);
  } catch {
    return [];
  }
  return CLICK_ID_PARAMS.filter((param) => final.searchParams.get(param) !== PROBE_VALUE);
}

/** @param {string} [body] */
export function adsBotGroups(body = "") {
  /** @type {{ agents: string[], lines: string[] }[]} */
  const groups = [];
  /** @type {{ agents: string[], lines: string[] } | null} */
  let current = null;
  let lastWasAgent = false;
  for (const raw of String(body).split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const match = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!match) continue;
    const field = match[1].toLowerCase();
    if (field === "user-agent") {
      if (!lastWasAgent) {
        current = { agents: [], lines: [] };
        groups.push(current);
      }
      current?.agents.push(match[2].trim());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (current && (field === "allow" || field === "disallow")) current.lines.push(`${match[1]}: ${match[2].trim()}`);
  }
  return ADS_BOTS.map((agent) => ({
    agent,
    lines: groups
      .filter((group) => group.agents.some((name) => name.toLowerCase() === agent.toLowerCase()))
      .flatMap((group) => group.lines)
  }));
}

/** @param {RobotsFile} robots @param {(string | undefined)[]} [urls] */
export function adsBotAccess(robots, urls = []) {
  if (!robots?.ok || typeof robots.body !== "string") return { checked: false, blocked: [], openai: [] };
  /** @type {{ agent: string, url: string | undefined, path: string }[]} */
  const blocked = [];
  /** @type {{ agent: string, url: string | undefined, path: string }[]} */
  const openai = [];
  const named = /^\s*user-agent:\s*oai-?adsbot\s*$/im.test(robots.body);
  const base = robots.url || "https://example.com/robots.txt";
  const full = robotsParser(base, robots.body);
  for (const url of urls) {
    let probe;
    try {
      probe = `${new URL(base).origin}${new URL(String(url)).pathname}${new URL(String(url)).search}`;
    } catch {
      continue;
    }
    if (full.isAllowed(probe, "OAI-AdsBot") === false) openai.push({ agent: "OAI-AdsBot", url, path: pathOf(url) });
  }
  for (const { agent, lines } of adsBotGroups(robots.body)) {
    if (!lines.length) continue;
    const parser = robotsParser(base, `User-agent: ${agent}\n${lines.join("\n")}\n`);
    for (const url of urls) {
      let probe;
      try {
        probe = `${new URL(base).origin}${new URL(String(url)).pathname}${new URL(String(url)).search}`;
      } catch {
        continue;
      }
      if (parser.isAllowed(probe, agent) === false) blocked.push({ agent, url, path: pathOf(url) });
    }
  }
  return { checked: true, blocked, openai, openaiNamed: named };
}

/** @param {AuditPage | null | undefined} page */
export function adTagsOf(page) {
  const view = viewOf(page);
  /** @type {AdFacts} */
  const ads = view.ads || {};
  const sources = (view.scripts || []).map(
    (script) => /** @type {{ src?: string }} a bare string has no src, so it reads undefined */ (script).src || ""
  );
  /** @type {Set<string>} */
  const platforms = new Set();
  for (const [name, pattern] of SCRIPT_PLATFORMS) if (sources.some((src) => pattern.test(src))) platforms.add(name);
  for (const [name, pattern] of REQUEST_PLATFORMS)
    if ((ads.adRequests || []).some((url) => pattern.test(url))) platforms.add(name);
  for (const name of ads.globals || []) if (GLOBAL_PLATFORMS[name]) platforms.add(GLOBAL_PLATFORMS[name]);
  for (const name of ads.inlinePixels || []) platforms.add(name);
  if ((ads.googleAdsIds || []).length) platforms.add("Google Ads");
  const googleTag = sources.some((src) => /googletagmanager\.com\/(gtag\/js|gtm\.js)/i.test(src));
  const consentTool = CONSENT_TOOLS.find(([, pattern]) => sources.some((src) => pattern.test(src)))?.[0] || "";
  return {
    platforms: [...platforms].sort(),
    googleAdsIds: ads.googleAdsIds || [],
    googleTag,
    consentMode: Boolean(ads.consentDefault || Number(ads.consentCommands) > 0 || ads.consentState),
    consentV2: Boolean(ads.consentV2),
    consentTool,
    forms: Number(ads.forms || 0),
    phoneLinks: Number(ads.phoneLinks || 0),
    emailLinks: Number(ads.emailLinks || 0),
    ctaCount: Number(ads.ctaCount || 0),
    ctaSample: ads.ctaSample || [],
    rendered: Boolean(view.ads),
    privacyLink: (view.links || []).some((link) => PRIVACY.test(`${link.href || ""} ${link.text || ""}`))
  };
}

/** @param {string} severity @param {string} title @param {string} why @param {string} evidence @param {string} fix @param {Record<string, unknown>} [extra] */
const finding = (severity, title, why, evidence, fix, extra = {}) => ({
  type: "issue",
  severity,
  title,
  why,
  evidence,
  fix,
  confidence: "verified",
  workType: "technical",
  effort: "15-60 min",
  ...extra
});

/** @param {{ pages?: AuditPage[], robots?: RobotsFile, clickIdProbes?: ClickIdProbe[] }} [input] */
export function siteAdsSignals({ pages = [], robots = null, clickIdProbes = [] } = {}) {
  const live = htmlPages(pages);
  const tags = live.map((page) => ({ page, ...adTagsOf(page) }));
  const platforms = uniq(tags.flatMap((tag) => tag.platforms)).sort();
  const consentTool = tags.find((tag) => tag.consentTool)?.consentTool || "";
  const urls = live.slice(0, 20).map((page) => page.finalUrl || page.url);
  const dropped = clickIdProbes
    .map((probe) => ({ ...probe, dropped: droppedClickIds(probe) }))
    .filter((probe) => probe.dropped.length);
  return {
    tags,
    platforms,
    running: platforms.length > 0,
    googleAds: platforms.includes("Google Ads"),
    googleAdsIds: uniq(tags.flatMap((tag) => tag.googleAdsIds)),
    consentMode: tags.some((tag) => tag.consentMode),
    consentV2: tags.some((tag) => tag.consentV2),
    consentTool,
    adsBot: adsBotAccess(robots, urls),
    clickIds: {
      checked: clickIdProbes.filter((probe) => Number(probe.status) >= 200 && Number(probe.status) < 400).length,
      dropped
    }
  };
}

/** @param {{ pages?: AuditPage[], robots?: RobotsFile, clickIdProbes?: ClickIdProbe[] }} [input] */
export function paidAdsFindings(input = {}) {
  const signals = siteAdsSignals(input);
  const findings = [];
  const { running, platforms } = signals;
  const runningNote = running ? `This site loads ${listed(platforms)}, so it looks like you run ads.` : "";

  if (signals.adsBot.blocked.length) {
    const paths = uniq(signals.adsBot.blocked.map((item) => item.path));
    findings.push(
      finding(
        running ? "critical" : "notice",
        "robots.txt blocks Google Ads from checking your pages",
        'AdsBot-Google ignores the general User-agent: * group and obeys only groups that name it. Blocked, it can\'t review your landing pages, so ads that point there can be disapproved as "destination not crawlable" and their landing page experience suffers.',
        `robots.txt disallows ${uniq(signals.adsBot.blocked.map((item) => item.agent)).join(" and ")} on ${listed(paths)}. ${runningNote}`.trim(),
        "Remove the Disallow lines from the User-agent: AdsBot-Google group, or delete that group, for every page your ads link to.",
        {
          source: "https://developers.google.com/search/docs/crawling-indexing/google-special-case-crawlers",
          effort: "5 min"
        }
      )
    );
  }

  if (signals.adsBot.openai?.length && (running || signals.adsBot.openaiNamed)) {
    const paths = uniq(signals.adsBot.openai.map((item) => item.path));
    findings.push(
      finding(
        "notice",
        "robots.txt blocks OpenAI's ad checker",
        "OAI-AdsBot visits the landing pages of ChatGPT ads to check they follow OpenAI's ad policies. OpenAI asks advertisers to allow it, so a block can get ChatGPT ads that point here rejected.",
        `robots.txt disallows OAI-AdsBot on ${listed(paths)}.`,
        "If you run or plan ChatGPT ads, add a User-agent: OAI-AdsBot group with Allow: / for your landing pages.",
        {
          source: "https://help.openai.com/en/articles/20001243",
          snippet: "User-agent: OAI-AdsBot\nAllow: /",
          effort: "5 min"
        }
      )
    );
  }

  if (signals.clickIds.dropped.length) {
    const lead = signals.clickIds.dropped[0];
    findings.push(
      finding(
        signals.googleAds ? "critical" : "warning",
        "A redirect drops ad click IDs and UTM tags",
        "Google Ads adds gclid to every ad click, Microsoft Advertising adds msclkid and Meta adds fbclid. A redirect that strips them breaks conversion tracking and campaign reports in GA4, so smart bidding learns from fewer conversions and you can't tell which campaigns sell.",
        `${pathOf(lead.url).split("?")[0] || "/"} on ${new URL(lead.url).host} ends at ${lead.finalUrl?.split("?")[0]} without ${lead.dropped.join(", ")}.`,
        "Keep the query string on every redirect (Nginx: return 301 https://$host$request_uri; Cloudflare Redirect Rules: tick Preserve query string; Apache: no QSD flag), and point ads at the final URL.",
        { effort: "15-30 min" }
      )
    );
  }

  if (signals.googleAds && !signals.consentMode) {
    findings.push(
      finding(
        "warning",
        "Google Ads tag runs without consent mode",
        "Google requires consent mode v2 to measure conversions and build remarketing lists from visitors in the EEA and UK. Without it Google drops those conversions, and the tag sets ad storage before anyone agrees.",
        `Google Ads ${listed(signals.googleAdsIds) || "tag"} loads, but no gtag('consent', 'default', ...) call or consent state was found${signals.consentTool ? ` (${signals.consentTool} is installed but doesn't set it)` : ""}.`,
        "Set consent defaults to denied for ad_storage, ad_user_data, ad_personalization and analytics_storage before any Google tag, then update them from your banner. A Google-certified consent tool can do both.",
        { source: "https://developers.google.com/tag-platform/security/guides/consent", confidence: "needs-review" }
      )
    );
  } else if (signals.googleAds && !signals.consentV2) {
    findings.push(
      finding(
        "notice",
        "Consent mode is missing the v2 ad signals",
        "Since March 2024 Google needs ad_user_data and ad_personalization in consent mode to keep measuring and remarketing to EEA and UK visitors.",
        "Consent mode is set, but no ad_user_data or ad_personalization value was found.",
        "Add ad_user_data and ad_personalization to your consent default and update calls, or update your consent tool to its consent mode v2 setting.",
        {
          source: "https://developers.google.com/tag-platform/security/guides/consent",
          confidence: "needs-review",
          effort: "15 min"
        }
      )
    );
  }

  const otherPixels = platforms.filter((name) => name !== "Google Ads");
  if (otherPixels.length && !signals.consentTool && !signals.consentMode) {
    findings.push(
      finding(
        "notice",
        "Ad pixels load with no consent banner",
        "In the EU, UK and several US states, ad pixels that track visitors need consent or an opt-out first. Fines aside, ad platforms ask you to collect it in their terms.",
        `${listed(otherPixels)} ${otherPixels.length === 1 ? "loads" : "load"} on first view and no consent tool was found.`,
        "Add a consent banner that holds ad pixels until visitors agree (or offers an opt-out where that's the rule), and pass the choice to each platform.",
        { confidence: "needs-review", effort: "30-60 min" }
      )
    );
  }

  const home = signals.tags[0];
  if (running && home?.platforms.length) {
    const missing = signals.tags.slice(1).filter((tag) => tag.rendered && !tag.platforms.length);
    if (missing.length)
      findings.push(
        finding(
          "warning",
          "Ad conversion tags are missing on some pages",
          "Visitors who land on or convert from a page without the tag are invisible to your ad platforms, so conversions are undercounted and bidding optimizes on partial data.",
          `The homepage loads ${listed(home.platforms)}, but ${listed(missing.map((tag) => pathOf(tag.page.finalUrl || tag.page.url)))} load${missing.length === 1 ? "s" : ""} none.`,
          "Load your ad tags from the shared layout or Tag Manager container on every page, then fire conversion events on thank-you pages.",
          { confidence: "needs-review" }
        )
      );
  }

  if (running && home?.rendered && !home.forms && !home.phoneLinks && !home.ctaCount) {
    findings.push(
      finding(
        "warning",
        "Your homepage has no clear call to action",
        "You pay for every ad click, and visitors who see no obvious next step leave. Google's landing page experience rating, which feeds Quality Score and your cost per click, rewards pages that make the offer easy to act on.",
        "The rendered homepage has no form, no phone link and no button or link like Buy, Book, Contact, Get started or Sign up.",
        "Add one primary call to action above the fold (a button, a short form or a click-to-call link), and repeat it after the main sections.",
        { workType: "content", effort: "30-60 min" }
      )
    );
  }

  const collecting = signals.tags.filter((tag) => tag.forms || tag.platforms.length);
  if (collecting.length && !signals.tags.some((tag) => tag.privacyLink)) {
    findings.push(
      finding(
        "warning",
        "No privacy policy link on pages that collect data",
        "Google Ads and Meta both require a privacy policy when you collect visitor data or use their tags, and visitors look for one before filling in a form.",
        `${listed(collecting.map((tag) => pathOf(tag.page.finalUrl || tag.page.url)))} ${collecting.some((tag) => tag.forms) ? "have a form or ad tags" : "load ad tags"}, and no crawled page links to a privacy policy.`,
        "Publish a privacy policy that names your ad and analytics tools, and link it in the footer of every page.",
        { workType: "content", effort: "30-60 min" }
      )
    );
  }
  return findings;
}

/** @param {unknown} value */
const words = (value) =>
  String(value || "")
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) || [];
/** @param {unknown} value */
const titleCase = (value) =>
  String(value || "")
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => (word.length > 2 ? word[0].toUpperCase() + word.slice(1) : word))
    .join(" ");

/** @param {string} [keyword] */
export function intentOf(keyword = "") {
  if (COMMERCIAL.test(keyword)) return "commercial";
  if (INFORMATIONAL.test(keyword)) return "informational";
  return "unclear";
}

/** @type {Record<string, number>} */
const INTENT_RANK = { commercial: 0, unclear: 1, informational: 2 };

/** @param {{ host?: string, keywordRows?: KeywordRow[] | null, keywordIdeas?: KeywordIdeas | null, limit?: number }} [input] */
export function keywordPlan({ host = "", keywordRows = [], keywordIdeas = null, limit = 25 } = {}) {
  const brand = brandToken(host);
  /** @type {Map<string, { query: string, clicks: number, impressions: number, positionWeight: number, weight?: number }>} */
  const byQuery = new Map();
  for (const row of keywordRows || []) {
    const query = String(row?.query || "")
      .trim()
      .toLowerCase();
    if (!query) continue;
    const entry = byQuery.get(query) || { query, clicks: 0, impressions: 0, positionWeight: 0 };
    const impressions = Number(row.impressions) || 0;
    entry.clicks += Number(row.clicks) || 0;
    entry.impressions += impressions;
    entry.positionWeight += (Number(row.position) || 0) * Math.max(impressions, 1);
    entry.weight = (entry.weight || 0) + Math.max(impressions, 1);
    byQuery.set(query, entry);
  }
  const rows = [...byQuery.values()].map((entry) => ({
    query: entry.query,
    clicks: entry.clicks,
    impressions: entry.impressions,
    position: Math.round((entry.positionWeight / Number(entry.weight)) * 10) / 10,
    brand: isBrandQuery(entry.query, brand)
  }));
  const alreadyWinning = rows
    .filter((row) => !row.brand && row.position > 0 && row.position <= 3 && row.clicks > 0)
    .sort((a, b) => b.clicks - a.clicks || a.query.localeCompare(b.query))
    .slice(0, limit)
    .map((row) => ({ ...row, intent: intentOf(row.query) }));
  const gapRows = rows
    .filter(
      (row) => !row.brand && row.position > 10 && row.impressions >= 20 && intentOf(row.query) !== "informational"
    )
    .map((row) => ({
      keyword: row.query,
      source: "search-console",
      position: row.position,
      impressions: row.impressions,
      monthly: null,
      topOfPageBid: null,
      intent: intentOf(row.query)
    }));
  const known = new Set(rows.map((row) => row.query));
  const ideaRows = (keywordIdeas?.status === "ready" ? keywordIdeas.ideas : [])
    .filter((idea) => idea?.keyword && !known.has(idea.keyword) && !isBrandQuery(idea.keyword, brand))
    .filter((idea) => intentOf(idea.keyword) !== "informational")
    .map((idea) => ({
      keyword: /** @type {string} the filter above keeps ideas with a keyword */ (idea.keyword),
      source: "keyword-planner",
      position: null,
      impressions: null,
      monthly: idea.monthly,
      topOfPageBid: idea.topOfPageBid ?? null,
      competition: idea.competition,
      intent: intentOf(idea.keyword)
    }));
  /** @param {{ monthly?: number | null, impressions?: number | null }} item */
  const reach = (item) => item.monthly ?? item.impressions ?? 0;
  const bidGaps = [...gapRows, ...ideaRows]
    .sort(
      (a, b) =>
        INTENT_RANK[a.intent] - INTENT_RANK[b.intent] || reach(b) - reach(a) || a.keyword.localeCompare(b.keyword)
    )
    .slice(0, limit);
  return {
    brand,
    brandQueries: rows.filter((row) => row.brand).length,
    alreadyWinning,
    bidGaps
  };
}

/** @param {{ siteText?: string, keywordRows?: KeywordRow[] | null }} [input] */
export function negativeKeywords({ siteText = "", keywordRows = [] } = {}) {
  const own = new Set(words(siteText));
  const phrases = String(siteText || "").toLowerCase();
  for (const row of keywordRows || []) if (Number(row?.clicks) > 0) for (const word of words(row.query)) own.add(word);
  const keep = NEGATIVE_KEYWORDS.filter(({ keyword }) =>
    keyword.includes(" ") ? !phrases.includes(keyword) : !own.has(keyword)
  );
  const lines = keep.map(({ keyword }) => (keyword.includes(" ") ? `"${keyword}"` : keyword));
  return {
    keywords: keep,
    dropped: NEGATIVE_KEYWORDS.filter((item) => !keep.includes(item)).map((item) => item.keyword),
    text: lines.join("\n")
  };
}

/** @param {unknown} value @param {number} max */
const fitWords = (value, max) => {
  const text = String(value || "")
    .replace(/\s+/g, " ")
    .trim();
  if (adWidth(text) <= max) return text;
  return "";
};

/** @param {unknown} [text] */
function sentencesOf(text = "") {
  return String(text || "")
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

/** @param {{ home?: AuditPage | null, host?: string, keywords?: string[] }} [input] */
export function adCopyDraft({ home = null, host = "", keywords = [] } = {}) {
  const view = viewOf(home);
  const finalUrl = home ? home.finalUrl || home.url : host ? `https://${host}/` : "";
  const brand = brandToken(host);
  const segments = String(view.title || "")
    .split(/\s+[|\-–—:·•]\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
  const brandName =
    segments.find((part) => brand && part.toLowerCase().replace(/[^a-z0-9]/g, "") === brand) ||
    (brand ? brand[0].toUpperCase() + brand.slice(1) : "");
  const h2s = (view.headings || []).filter((heading) => heading.level === "h2").map((heading) => heading.text);
  const candidates = [
    brandName,
    ...(view.h1s || []),
    ...segments,
    ...keywords.slice(0, 6).map(titleCase),
    ...h2s,
    ...(view.ads?.ctaSample || []).map(titleCase),
    brandName ? `${brandName} Official Site` : ""
  ];
  /** @type {Set<string>} */
  const seen = new Set();
  /** @type {string[]} */
  const headlines = [];
  for (const candidate of candidates) {
    const text = fitWords(candidate, HEADLINE_MAX);
    const key = text.toLowerCase();
    if (text.length < 3 || seen.has(key)) continue;
    seen.add(key);
    headlines.push(text);
    if (headlines.length === 15) break;
  }
  /** @type {string[]} */
  const descriptions = [];
  for (const sentence of [...sentencesOf(view.description), ...sentencesOf(view.leadText)]) {
    if (sentence.length < 25 || adWidth(sentence) > DESCRIPTION_MAX || descriptions.includes(sentence)) continue;
    descriptions.push(sentence);
    if (descriptions.length === 4) break;
  }
  const pathWords = words(keywords[0] || "")
    .filter((word) => adWidth(word) <= PATH_MAX)
    .slice(0, 2);
  const paths = pathWords.map((word) => clipAd(word, PATH_MAX));
  const header = [
    "Campaign",
    "Ad group",
    "Ad type",
    "Final URL",
    ...Array.from({ length: 15 }, (_, index) => `Headline ${index + 1}`),
    ...Array.from({ length: 4 }, (_, index) => `Description ${index + 1}`),
    "Path 1",
    "Path 2"
  ];
  const row = [
    "",
    "",
    "Responsive search ad",
    finalUrl,
    ...Array.from({ length: 15 }, (_, index) => headlines[index] || ""),
    ...Array.from({ length: 4 }, (_, index) => descriptions[index] || ""),
    paths[0] || "",
    paths[1] || ""
  ];
  return {
    finalUrl,
    headlines,
    descriptions,
    paths,
    ready: headlines.length >= 3 && descriptions.length >= 2,
    csv: `${header.map(csvCell).join(",")}\n${row.map(csvCell).join(",")}\n`
  };
}

/** @param {{ url?: string, keywordIdeas?: KeywordIdeas | null, findings?: AuditFinding[] }} [report] @param {{ pages?: AuditPage[], robots?: RobotsFile, clickIdProbes?: ClickIdProbe[], keywordRows?: KeywordRow[], account?: { status?: string } | null, microsoftAccount?: { status?: string } | null, openaiAccount?: { status?: string } | null }} [inputs] */
export function buildPaidAds(
  report = {},
  {
    pages = [],
    robots = null,
    clickIdProbes = [],
    keywordRows = [],
    account = null,
    microsoftAccount = null,
    openaiAccount = null
  } = {}
) {
  const signals = siteAdsSignals({ pages, robots, clickIdProbes });
  const host = hostOf(report.url || pages[0]?.url || "");
  const plan = keywordPlan({ host, keywordRows, keywordIdeas: report.keywordIdeas });
  const home = htmlPages(pages)[0] || null;
  const view = viewOf(home);
  const siteText = [
    view.title,
    view.description,
    ...(view.h1s || []),
    view.leadText,
    ...(view.ads?.ctaSample || [])
  ].join(" ");
  const negatives = negativeKeywords({ siteText, keywordRows });
  const adCopy = adCopyDraft({
    home,
    host,
    keywords: [...plan.bidGaps.map((gap) => gap.keyword), ...plan.alreadyWinning.map((row) => row.query)]
  });
  const problems = (report.findings || [])
    .filter((item) => /** @type {readonly (string | undefined)[]} */ (PAID_ADS_TITLES).includes(item.title))
    .map(({ id, severity, title }) => ({ id, severity, title }));
  return {
    status: "ready",
    running: signals.running,
    platforms: signals.platforms,
    googleAdsIds: signals.googleAdsIds,
    consent: { mode: signals.consentMode, v2: signals.consentV2, tool: signals.consentTool },
    adsBot: signals.adsBot,
    clickIds: {
      checked: signals.clickIds.checked,
      dropped: signals.clickIds.dropped.map(({ url, finalUrl, dropped }) => ({ url, finalUrl, dropped }))
    },
    landingPages: signals.tags.slice(0, 10).map((tag) => ({
      url: tag.page.finalUrl || tag.page.url,
      platforms: tag.platforms,
      forms: tag.forms,
      phoneLinks: tag.phoneLinks,
      ctaCount: tag.ctaCount,
      privacyLink: tag.privacyLink
    })),
    problems,
    keywordPlan: plan,
    negatives,
    adCopy,
    account:
      account?.status === "ready"
        ? /** @type {AdsAccountAudit} only auditGoogleAdsAccount builds an account with status ready */ (account)
        : null,
    microsoftAccount:
      microsoftAccount?.status === "ready"
        ? /** @type {AdsAccountAudit} only auditGoogleAdsAccount builds an account with status ready */ (
            microsoftAccount
          )
        : null,
    openaiAccount:
      openaiAccount?.status === "ready"
        ? /** @type {OpenaiAdsAudit} only auditOpenaiAdsAccount builds an account with status ready */ (openaiAccount)
        : null
  };
}

/** @param {PaidAds | null | undefined} paidAds */
export function paidAdsTeaser(paidAds) {
  if (paidAds?.status !== "ready") return null;
  return {
    status: "locked",
    running: paidAds.running,
    platforms: paidAds.platforms.length,
    problems: paidAds.problems.length,
    bidGaps: paidAds.keywordPlan.bidGaps.length,
    alreadyWinning: paidAds.keywordPlan.alreadyWinning.length,
    negatives: paidAds.negatives.keywords.length,
    account: adsAccountTeaser(paidAds.account),
    microsoftAccount: adsAccountTeaser(paidAds.microsoftAccount),
    openaiAccount: openaiAccountTeaser(paidAds.openaiAccount)
  };
}

/** @param {PaidAds | null | undefined} paidAds */
export function paidAdsBriefLines(paidAds) {
  if (paidAds?.status !== "ready") return [];
  const plan = paidAds.keywordPlan || { alreadyWinning: [], bidGaps: [] };
  const lines = ["## Paid ads", ""];
  lines.push(
    paidAds.running ? `- Ad tags found: ${paidAds.platforms.join(", ")}.` : "- No ad tags found on the crawled pages."
  );
  for (const problem of paidAds.problems) lines.push(`- ${problem.severity}: ${problem.title}`);
  if (plan.alreadyWinning.length) {
    lines.push("", "Non-brand searches you already rank top 3 for (test pausing ads on these):", "");
    for (const row of plan.alreadyWinning.slice(0, 10))
      lines.push(
        forCount(
          row.clicks,
          `- ${row.query}: position ${row.position}, 1 organic click`,
          `- ${row.query}: position ${row.position}, ${row.clicks} organic clicks`
        )
      );
  }
  if (plan.bidGaps.length) {
    lines.push("", "Buyer-intent keywords worth bidding on while SEO catches up:", "");
    for (const gap of plan.bidGaps.slice(0, 15))
      lines.push(
        `- ${gap.keyword}${gap.monthly ? forCount(gap.monthly, ": ~1 search a month", `: ~${gap.monthly} searches a month`) : `: position ${gap.position}`}${gap.topOfPageBid ? `, top-of-page bid up to $${gap.topOfPageBid}` : ""}`
      );
  }
  if (paidAds.negatives?.keywords?.length) {
    lines.push("", "Negative keyword list (paste into a shared list):", "", "```text", paidAds.negatives.text, "```");
  }
  for (const [label, account] of /** @type {[string, AdsAccountAudit | null][]} */ ([
    ["Google Ads", paidAds.account],
    ["Microsoft Advertising", paidAds.microsoftAccount]
  ])) {
    if (account?.status !== "ready") continue;
    /** @param {unknown} value */
    const money = (value) => `${Number(value).toFixed(2)} ${account.currency}`;
    lines.push(
      "",
      `### ${label} account ${account.account?.name || ""} (last 30 days)`,
      "",
      `- Spend ${money(account.totals.cost)}, ${account.totals.conversions} ${forCount(account.totals.conversions, "conversion", "conversions")}${account.totals.cpa ? `, ${money(account.totals.cpa)} per conversion` : ""}.`,
      `- Spend on search terms with no conversions: ${money(account.wasted.cost)}.`
    );
    for (const item of account.problems)
      lines.push(`- ${item.severity}: ${item.title}. ${item.evidence} Fix: ${item.fix}`);
    if (account.negatives.keywords.length)
      lines.push("", "Negative keywords from your search terms:", "", "```text", account.negatives.text, "```");
  }
  const openai = paidAds.openaiAccount;
  if (openai?.status === "ready") {
    /** @param {unknown} value */
    const money = (value) => `${Number(value).toFixed(2)} ${openai.currency}`;
    lines.push(
      "",
      `### OpenAI Ads (ChatGPT) account ${openai.account?.name || ""} (last ${openai.days} ${forCount(openai.days, "day", "days")})`,
      "",
      `- Spend ${money(openai.totals.spend)}, ${openai.totals.impressions} ${forCount(openai.totals.impressions, "impression", "impressions")}, ${openai.totals.clicks} ${forCount(openai.totals.clicks, "click", "clicks")} (${openai.totals.ctr}% CTR).`
    );
    for (const item of openai.problems)
      lines.push(`- ${item.severity}: ${item.title}. ${item.evidence} Fix: ${item.fix}`);
  }
  if (paidAds.adCopy?.headlines?.length) {
    lines.push("", `Responsive search ad draft for ${paidAds.adCopy.finalUrl}:`, "");
    for (const headline of paidAds.adCopy.headlines) lines.push(`- Headline: ${headline}`);
    for (const description of paidAds.adCopy.descriptions) lines.push(`- Description: ${description}`);
  }
  lines.push("");
  return lines;
}
