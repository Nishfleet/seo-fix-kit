import { FORUM_REPLY_FORMAT, FORUM_REPLY_RULES } from "./ai-visibility-depth.js";
import { cleanSubreddit, disclosureWarning } from "./post-stack.js";
import { cleanText } from "./text.js";
import { forCount } from "./for-count.js";

/** @typedef {{ severity?: string, title: string, fix: string }} LeadFinding */
/** @typedef {{ metaRobots?: string, title?: unknown, rawWords?: unknown, jsonLd?: unknown[] | null, jsonLdProblems?: unknown[] | null, canonical?: unknown }} CheckedPage */
/** @typedef {{ status?: unknown, page?: CheckedPage | null, botWall?: unknown, aiWalled?: unknown }} ToolCheck */
/** @typedef {{ blockedAnswerBots?: { agent?: unknown }[] | null }} RobotsCheck */
/** @description A social_leads row as D1 returns it.
 * @typedef {{
 *   id?: unknown, mode?: unknown, source?: unknown, url?: unknown, title?: unknown, body?: unknown, author?: unknown,
 *   community?: unknown, posted_at?: unknown, keyword?: unknown, intent?: unknown, intent_reasons_json?: unknown,
 *   site_url?: unknown, audit_status?: unknown, findings_json?: unknown, draft_status?: unknown, draft?: unknown,
 *   checks_json?: unknown, warnings_json?: unknown, status?: unknown, found_at?: unknown, updated_at?: unknown
 * }} LeadRow
 */
/** @typedef {{ source?: string, community?: string, title?: string, body?: string, siteUrl?: string }} LeadPost */
/** @typedef {{ name?: string, host?: string, tools?: string, link?: string }} ReplyBrand */

export const LEAD_MODES = ["agency", "dogfood"];
export const LEAD_STATUSES = ["new", "replied", "dismissed"];

export const SEARCH_SOURCES = ["reddit", "x"];
export const MAX_KEYWORDS = 10;
export const MAX_SUBREDDITS = 10;
export const MIN_INTENT = 40;
export const X_REPLY_LIMIT = 280;

export const DOGFOOD_BRAND = Object.freeze({
  name: "SEO Fix Kit",
  host: "seofixkit.com",
  link: "https://seofixkit.com/check",
  tools: "https://seofixkit.com/tools"
});

export const DEFAULT_KEYWORDS = Object.freeze({
  agency: [
    "why is my website not",
    "why isn't my site",
    "my site isn't showing",
    "my traffic dropped",
    "my rankings dropped",
    "google won't index my",
    "recommend an seo",
    "looking for an seo",
    "need help with seo"
  ],
  dogfood: [
    "show up in chatgpt",
    "showing up in chatgpt",
    "get cited by chatgpt",
    "show up in ai answers",
    "why isn't my site",
    "my site isn't showing",
    "my traffic dropped",
    "google won't index my",
    "recommend an seo tool"
  ]
});

const LEGACY_DEFAULT_KEYWORDS = {
  agency: ["need seo help", "how do I rank on google", "why is my site not on google", "seo advice small business"],
  dogfood: [
    "how do I show up in ChatGPT",
    "get my site cited by ChatGPT",
    "AEO help",
    "why isn't my site showing in AI answers",
    "seo audit my site"
  ]
};

/** @param {string} mode @param {string[]} [keywords] */
export function currentKeywords(mode, keywords = []) {
  const key = /** @type {"agency" | "dogfood"} @description an unknown mode finds no legacy list */ (mode);
  const legacy = LEGACY_DEFAULT_KEYWORDS[key];
  return legacy && JSON.stringify(keywords) === JSON.stringify(legacy) ? [...DEFAULT_KEYWORDS[key]] : keywords;
}

export const DEFAULT_SUBREDDITS = Object.freeze({
  agency: ["SEO", "smallbusiness", "Entrepreneur"],
  dogfood: ["SEO", "bigseo", "TechSEO", "juststart", "SaaS"]
});

/** @param {unknown} value */
export function cleanMode(value) {
  const mode = String(value || "agency").toLowerCase();
  return LEAD_MODES.includes(mode) ? mode : "";
}

/** @param {unknown} list */
export function cleanKeywords(list) {
  /** @type {string[]} */
  const out = [];
  for (const item of Array.isArray(list) ? list : []) {
    const keyword = cleanText(item, 80).replace(/["]/g, "");
    if (keyword.length >= 3 && !out.some((seen) => seen.toLowerCase() === keyword.toLowerCase())) out.push(keyword);
  }
  return out.slice(0, MAX_KEYWORDS);
}

/** @param {unknown} list */
export function cleanSubreddits(list) {
  /** @type {string[]} */
  const out = [];
  for (const item of Array.isArray(list) ? list : []) {
    const name = cleanSubreddit(item);
    if (name && !out.some((seen) => seen.toLowerCase() === name.toLowerCase())) out.push(name);
  }
  return out.slice(0, MAX_SUBREDDITS);
}

/** @param {unknown} list */
export function cleanSources(list) {
  const wanted = Array.isArray(list) ? list.map(String) : SEARCH_SOURCES;
  return SEARCH_SOURCES.filter((source) => wanted.includes(source));
}

const ASKING =
  /\b(how (do|can|should|would) (i|we|you)|any ?(one|body) (know|recommend|help|tried)|need (some )?help|help me|(any|need|want|looking for|some) (advice|tips|recommendations?)|advice\?|tips\?|what am i doing wrong|why (isn'?t|is not|doesn'?t|does not|won'?t|can'?t)|struggling|can'?t (get|seem)|is it worth|where do i start)\b/i;
const HEADLINE_QUESTION = /^[^?.!\n]{8,140}\?/;
const FIRST_PERSON = /\b(i|i'm|i've|im|my|me)\b/i;
/** @param {string} text */
const afterQuestion = (text) => text.slice(text.indexOf("?") + 1);
const OWN_QUESTION = /\b(i|i'm|i've|im|my|we|we're|our)\b[^.!?\n]{0,160}\?/i;
const PROMO =
  /(#\w+[\s\S]*#\w+|\bhere'?s (how|why|what)\b|\bhere are\b|\bread (more|the full)\b|\blearn (how|more|why)\b|\bnew (blog|post|article|video|guide|episode|course)\b|🧵|👇|\b(free|our|my) (guide|checklist|template|e-?book|course|webinar|newsletter)\b|\bsign up\b|\bsubscribe\b|\b(we|i) help\b|\bcase study\b|\b\d+ (tips|ways|steps|mistakes|reasons|tools)\b|\bways to\b)/i;
const SEO_TOPIC =
  /\b(seo|search engine optimi[sz]ation|rank(ing|s)?|google search|(on|in|from) google|sitemaps?|indexed|indexing|search console|backlinks?|organic (traffic|search)|serps?)\b/i;
const AI_TOPIC =
  /\b(aeo|geo|chat ?gpt|perplexity|claude|gemini|copilot|ai overviews?|ai answers?|ai mode|llms?|answer engines?|ai search|generative engine|llms\.txt)\b/i;
const OFFERING =
  /(\[for hire\]|\bfor hire\b|\bi (offer|provide|will do)\b|\bmy agency\b|\bdm me\b|\bwe (offer|provide)\b|\bhiring\b|\bgiveaway\b|\bpromo code\b|\bcheck out my\b|\blaunched\b)/i;

/** @param {{ title?: string, body?: string, site?: string }} [post] */
export function intentScore({ title = "", body = "", site = "" } = {}) {
  const text = `${title}\n${body}`;
  const reasons = [];
  let score = 0;
  if (/\?/.test(text)) {
    score += 15;
    reasons.push("Asks a question");
  }
  if (ASKING.test(text)) {
    score += 25;
    reasons.push("Asks for help");
  }
  if (OWN_QUESTION.test(text)) {
    score += 15;
    reasons.push("Asks about their own site or business");
  }
  if (SEO_TOPIC.test(text)) {
    score += 20;
    reasons.push("About search rankings");
  }
  if (AI_TOPIC.test(text)) {
    score += 20;
    reasons.push("About AI answers");
  }
  if (site) {
    score += 20;
    reasons.push("Shared their site");
  }
  if (OFFERING.test(text)) {
    score -= 45;
    reasons.push("Reads like an offer, not a question");
  }
  if (PROMO.test(text)) {
    score -= 35;
    reasons.push("Reads like a promo post");
  }
  if (HEADLINE_QUESTION.test(text.trim()) && /https?:\/\//i.test(text) && !FIRST_PERSON.test(afterQuestion(text))) {
    score -= 30;
    reasons.push("The question is a headline for a link");
  }
  if (!ASKING.test(text) && !OWN_QUESTION.test(text)) {
    score = Math.min(score, MIN_INTENT - 1);
    reasons.push("Doesn't ask for help");
  }
  if (!SEO_TOPIC.test(text) && !AI_TOPIC.test(text)) {
    score = Math.min(score, MIN_INTENT - 1);
    reasons.push("Not about search or AI answers");
  }
  return { score: Math.max(0, Math.min(100, score)), reasons };
}

/** @param {number} score */
export function intentLabel(score) {
  return score >= 70 ? "high" : score >= MIN_INTENT ? "medium" : "low";
}

const NOT_THEIR_SITE = [
  "reddit.com",
  "redd.it",
  "x.com",
  "twitter.com",
  "t.co",
  "imgur.com",
  "youtube.com",
  "youtu.be",
  "google.com",
  "goo.gl",
  "bit.ly",
  "bitly.com",
  "buff.ly",
  "ow.ly",
  "lnkd.in",
  "dlvr.it",
  "tinyurl.com",
  "rebrand.ly",
  "is.gd",
  "cutt.ly",
  "rb.gy",
  "t.ly",
  "shorturl.at",
  "tiny.cc",
  "bl.ink",
  "trib.al",
  "hubs.ly",
  "hubs.la",
  "zpr.io",
  "ift.tt",
  "fb.me",
  "amzn.to",
  "linktr.ee",
  "beacons.ai",
  "substack.com",
  "chatgpt.com",
  "openai.com",
  "perplexity.ai",
  "claude.ai",
  "anthropic.com",
  "gemini.google.com",
  "facebook.com",
  "instagram.com",
  "linkedin.com",
  "tiktok.com",
  "github.com",
  "medium.com",
  "wikipedia.org",
  "ahrefs.com",
  "semrush.com",
  "moz.com",
  "seofixkit.com"
];

const BARE_DOMAIN =
  /(?<![@\w.-])((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:com|net|org|io|co|ai|app|dev|shop|store|site|online|xyz|me|biz|info|us|uk|ca|au|de|fr|es|nl|in|tech|agency|studio|design|blog))(\/[^\s)\]>"']*)?(?![\w-])/gi;

/** @param {string} href */
function theirSite(href) {
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(href) ? href : `https://${href}`);
  } catch {
    return "";
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return "";
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (!host.includes(".") || /^\d+(\.\d+){3}$/.test(host)) return "";
  if (NOT_THEIR_SITE.some((item) => host === item || host.endsWith(`.${item}`))) return "";
  url.hash = "";
  url.search = "";
  return url.href.replace(/[.,;:!?]+$/, "");
}

/** @param {unknown} [text] @param {unknown[]} [links] */
export function siteFromText(text = "", links = []) {
  for (const link of links) {
    const site = theirSite(String(link || ""));
    if (site) return site;
  }
  const raw = String(text || "");
  for (const match of raw.matchAll(/https?:\/\/[^\s)\]>"']+/gi)) {
    const site = theirSite(match[0]);
    if (site) return site;
  }
  for (const match of raw.replace(/https?:\/\/[^\s)\]>"']+/gi, " ").matchAll(BARE_DOMAIN)) {
    const site = theirSite(`${match[1]}${match[2] || ""}`);
    if (site) return site;
  }
  return "";
}

/** @param {unknown} [value] */
export function threadFromUrl(value = "") {
  let url;
  try {
    url = new URL(String(value || "").trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  const host = url.hostname.toLowerCase();
  const reddit =
    /(^|\.)reddit\.com$/.test(host) && url.pathname.match(/^\/r\/([A-Za-z0-9_]{2,21})\/comments\/([a-z0-9]{3,12})/i);
  if (reddit)
    return {
      source: "reddit",
      postId: reddit[2].toLowerCase(),
      community: reddit[1],
      url: `https://www.reddit.com${url.pathname.replace(/\/+$/, "")}/`
    };
  const x =
    /^(www\.|mobile\.)?(x|twitter)\.com$/.test(host) &&
    url.pathname.match(/^\/([A-Za-z0-9_]{1,15})\/status\/(\d{5,25})/);
  if (x) return { source: "x", postId: x[2], community: "", author: x[1], url: `https://x.com/${x[1]}/status/${x[2]}` };
  return null;
}

const SEVERITY_ORDER = { critical: 0, warning: 1, notice: 2 };

/** @param {unknown} severity */
const severityOrder = (severity) =>
  /** @type {Record<string, number>} @description unlisted severities sort last */ (SEVERITY_ORDER)[String(severity)] ??
  3;

/** @param {{ severity?: unknown }} a @param {{ severity?: unknown }} b */
const bySeverity = (a, b) => severityOrder(a.severity) - severityOrder(b.severity);

/** @param {{ findings?: unknown } | null | undefined} check */
export function leadFindings(check) {
  return /** @type {({ severity?: unknown, title?: unknown, fix?: unknown, why?: unknown, locked?: unknown } | null)[]} @description report findings */ (
    Array.isArray(check?.findings) ? check.findings : []
  )
    .filter((finding) => finding !== null && finding !== undefined)
    .filter((finding) => !finding.locked && finding.title)
    .slice(0, 3)
    .map((finding) => ({
      severity: String(finding.severity || "notice"),
      title: cleanText(finding.title, 160),
      fix: cleanText(finding.fix || finding.why || "", 260)
    }));
}

/** @param {ToolCheck | null | undefined} data free-tool check payload @param {RobotsCheck | null} [robots] robots.txt check payload */
export function toolFindings(data, robots = null) {
  /** @type {{ severity: string, title: string, fix: string }[]} */
  const out = [];
  const page = data?.page || {};
  if (Number(data?.status) >= 400)
    out.push({
      severity: "critical",
      title: `The page answers HTTP ${data?.status}`,
      fix: "Make the page load for visitors and crawlers."
    });
  if (data?.botWall)
    out.push({
      severity: "critical",
      title: "A bot check answers instead of the page",
      fix: "Let verified search and AI crawlers through the CDN or firewall."
    });
  if (data?.aiWalled && !data?.botWall)
    out.push({
      severity: "critical",
      title: cleanText(data.aiWalled, 160),
      fix: "Allow verified AI search crawlers in the CDN's bot settings."
    });
  const blocked = (robots?.blockedAnswerBots || []).map((bot) => bot.agent);
  if (blocked.length)
    out.push({
      severity: "critical",
      title: `robots.txt blocks ${blocked.slice(0, 3).join(", ")}`,
      fix: "Allow the AI search crawlers (OAI-SearchBot, PerplexityBot, Claude-SearchBot) so answers can cite the site."
    });
  if (/noindex/i.test(page.metaRobots || ""))
    out.push({
      severity: "critical",
      title: "The page is set to noindex",
      fix: "Remove noindex from the robots meta tag."
    });
  if (data?.page && !page.title)
    out.push({
      severity: "warning",
      title: "The page has no title",
      fix: "Add a title that says what the page offers."
    });
  if (data?.page && Number(page.rawWords) < 150)
    out.push({
      severity: "warning",
      title: `Only ${Number(page.rawWords) || 0} ${forCount(page.rawWords, "word", "words")} in the HTML before JavaScript runs`,
      fix: "Render the main text on the server: most AI crawlers don't run JavaScript."
    });
  if (data?.page && !(page.jsonLd || []).length)
    out.push({
      severity: "notice",
      title: "No structured data (JSON-LD)",
      fix: "Add Organization and WebSite JSON-LD so engines know who is behind the site."
    });
  if ((page.jsonLdProblems || []).length)
    out.push({ severity: "warning", title: cleanText(page.jsonLdProblems?.[0], 160), fix: "Fix the structured data." });
  if (data?.page && !page.canonical)
    out.push({
      severity: "notice",
      title: "No canonical tag",
      fix: "Add a canonical link so duplicates point at one URL."
    });
  return out.sort(bySeverity).slice(0, 3);
}

/** @param {string} mode @param {{ siteUrl?: string, brand?: string }} [settings] */
export function leadBrand(mode, settings = {}) {
  if (mode === "dogfood") return { ...DOGFOOD_BRAND };
  const site = cleanText(settings.siteUrl || "", 300);
  const host = URL.canParse(site) ? new URL(site).hostname.replace(/^www\./, "") : "";
  return { name: cleanText(settings.brand || host || "", 80), host, link: site, tools: "" };
}

/** @param {string | undefined} mode @param {ReplyBrand | null | undefined} brand */
export function disclosureLine(mode, brand) {
  if (mode === "dogfood") return `Disclosure: I work on ${DOGFOOD_BRAND.name}.`;
  return brand?.name ? `Disclosure: I run ${brand.name}.` : "Disclosure: I do SEO work for clients.";
}

/** @param {unknown} [rules] */
export function selfPromoBanned(rules = []) {
  return /** @type {({ short_name?: unknown, title?: unknown, description?: unknown } | null)[]} @description community rules as Reddit sends them */ (
    Array.isArray(rules) ? rules : []
  ).some((rule) =>
    /self[- ]?promo|no (links|promotion|advertis|spam|plugs?)|advertis|no soliciting/i.test(
      `${rule?.short_name || rule?.title || ""} ${rule?.description || ""}`
    )
  );
}

/** @param {{ mode?: string, brand: ReplyBrand, lead: LeadPost, findings?: LeadFinding[], rules?: { short_name?: string, title?: string }[], noLinks?: boolean }} input */
export function leadReplyPrompt({ mode, brand, lead, findings = [], rules = [], noLinks = false }) {
  const x = lead.source === "x";
  const where = x ? "an X post" : lead.community ? `a post in r/${lead.community}` : "a Reddit post";
  const free = brand.tools || brand.link || "";
  const linkRule = noLinks
    ? "Add no links at all: the community bans self-promotion. "
    : mode === "dogfood" && free
      ? `If it fits, mention once that ${free} has free checks, as an option and never as a pitch. `
      : "Add no link to your own site. ";
  const system =
    `You draft a reply to ${where} where someone asks for help with SEO or with showing up in AI answers like ChatGPT. ` +
    "A person reads, edits and posts it themselves. " +
    `${FORUM_REPLY_FORMAT} reply is ${x ? "at most 220 characters" : "70 to 170 words"}: answer their question first, ` +
    "then give the findings from the quick check of their site in plain words with how to fix each, so the reply " +
    "helps even if they never answer. " +
    linkRule +
    "Write no disclosure line: one is added after your reply. " +
    FORUM_REPLY_RULES;
  const lines = [
    `You write as: ${brand.name || "an SEO consultant"}${brand.host ? ` (${brand.host})` : ""}`,
    `Post: ${lead.title ? `${cleanText(lead.title, 300)}\n` : ""}${cleanText(lead.body, 1500)}`,
    lead.siteUrl ? `Their site: ${lead.siteUrl}` : "They did not share a site.",
    findings.length
      ? `Quick check of their site:\n${findings.map((item) => `- ${item.title}: ${item.fix}`).join("\n")}`
      : "No quick check results.",
    rules.length
      ? `Community rules:\n${rules
          .slice(0, 8)
          .map((rule) => `- ${cleanText(rule.short_name || rule.title || "", 120)}`)
          .join("\n")}`
      : ""
  ].filter(Boolean);
  return { system, user: lines.join("\n\n") };
}

/** @param {unknown} reply @param {string} line */
export function withDisclosure(reply, line) {
  const text = String(reply || "").trim();
  if (!line || text.toLowerCase().includes(line.toLowerCase())) return text;
  return `${text}\n\n${line}`;
}

/** @param {unknown} reply @param {{ mode?: string, brand: ReplyBrand, noLinks?: boolean }} options */
export function finishReply(reply, { mode, brand, noLinks = false }) {
  let text = String(reply || "").trim();
  if (mode === "dogfood" && !noLinks && !new RegExp(DOGFOOD_BRAND.host.replace(".", "\\."), "i").test(text))
    text = `${text}\n\nFree checks if you want to re-test: ${DOGFOOD_BRAND.tools}`;
  return withDisclosure(text, disclosureLine(mode, brand));
}

/** @param {{ mode?: string, brand: ReplyBrand, lead: LeadPost, findings?: LeadFinding[], noLinks?: boolean }} input */
export function templateReply({ mode, brand, lead, findings = [], noLinks = false }) {
  const host = lead.siteUrl ? new URL(lead.siteUrl).hostname.replace(/^www\./, "") : "";
  const x = lead.source === "x";
  const parts = [];
  if (host && findings.length) {
    parts.push(`Had a quick look at ${host}. ${x ? "Top fix" : "A few things stand out"}:`);
    for (const item of findings.slice(0, x ? 1 : 3)) parts.push(`- ${item.title}. ${item.fix}`);
  } else if (host) {
    parts.push(`Had a quick look at ${host} and the basics load fine.`);
    parts.push("Next I'd check that AI crawlers aren't blocked in robots.txt and that the main text is in the HTML.");
  } else {
    parts.push("Usual suspects first: robots.txt blocking AI crawlers, main text only rendered by JavaScript,");
    parts.push("and no clear page that answers the exact question people ask. Happy to look if you share the URL.");
  }
  return finishReply(parts.join("\n"), { mode, brand, noLinks });
}

/** @param {unknown} reply @param {{ source?: string, brand?: ReplyBrand, noLinks?: boolean }} [options] */
export function replyWarnings(reply, { source, brand, noLinks = false } = {}) {
  const text = String(reply || "");
  const warnings = [];
  if (!text.trim()) return ["The draft is empty."];
  const disclosure = disclosureWarning(text, brand?.name || "");
  if (disclosure) warnings.push(disclosure.replace("Reddit asks", "communities ask"));
  if (!brand?.name) {
    if (!/\bdisclosure\b/i.test(text))
      warnings.push("End with a line saying you do SEO work for clients: communities ask for it.");
    warnings.push("Add your name or agency under Keywords so the disclosure says who you are.");
  }
  const links = text.match(/https?:\/\/\S+/g) || [];
  if (noLinks && links.length) warnings.push("This community bans self-promotion: take the link out.");
  if (links.length > 1) warnings.push("More than one link reads as spam. Keep one at most.");
  if (source === "x" && text.length > X_REPLY_LIMIT) warnings.push(`Longer than X's ${X_REPLY_LIMIT} characters.`);
  if (/\b(dm me|check (out )?my profile|link in bio|limited time|discount|book a call)\b/i.test(text))
    warnings.push("Drop the sales line and answer the question instead.");
  return warnings;
}

/** @param {unknown} value @param {unknown} fallback */
const parse = (value, fallback) => {
  try {
    return JSON.parse(/** @type {string} @description JSON.parse stringifies its input */ (value));
  } catch {
    return fallback;
  }
};

/** @param {LeadRow} row */
export function leadView(row) {
  const intent = Number(row.intent) || 0;
  return {
    id: row.id,
    mode: row.mode,
    source: row.source,
    url: row.url,
    title: row.title,
    body: row.body,
    author: row.author,
    community: row.community,
    postedAt: row.posted_at || null,
    keyword: row.keyword,
    intent,
    intentLabel: intentLabel(intent),
    intentReasons: parse(row.intent_reasons_json, []),
    siteUrl: row.site_url,
    auditStatus: row.audit_status,
    findings: parse(row.findings_json, []),
    draftStatus: row.draft_status,
    draft: row.draft,
    checks: parse(row.checks_json, []),
    warnings: parse(row.warnings_json, []),
    status: row.status,
    foundAt: row.found_at,
    updatedAt: row.updated_at
  };
}

const X_TOPIC =
  '(seo OR google OR chatgpt OR ranking OR rankings OR indexed OR "search console" OR perplexity OR "ai search")';
const X_TAIL =
  " -is:retweet -is:reply -is:quote -is:nullcast lang:en -giveaway -hiring -dm -audit -webinar -#seo -#digitalmarketing";

/** @param {string[]} [keywords] */
export function xSearchQuery(keywords = []) {
  /** @type {string[]} */
  const picked = [];
  /** @param {string[]} list */
  const build = (list) => `(${list.join(" OR ")}) ${X_TOPIC}${X_TAIL}`;
  for (const keyword of keywords) {
    const next = [...picked, `"${keyword}"`];
    if (build(next).length > 512) break;
    picked.push(`"${keyword}"`);
  }
  return picked.length ? build(picked) : "";
}
