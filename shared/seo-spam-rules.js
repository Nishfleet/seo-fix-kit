import { stripRawTextBlocks } from "./html.js";

/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {import("./audit/types").AuditFinding} AuditFinding */
/** @typedef {import("./audit/types").FetchedText} FetchedText */
/** @typedef {{ label: string, terms: RegExp, topic: RegExp }} SpamCategory */
/** @typedef {{ count: number, terms: string[] }} SpamTermHit */
/** @typedef {ReturnType<typeof spamFacts>} SpamFacts */
/** @typedef {ReturnType<typeof cloakView>} CloakView */
/** @typedef {{ url?: string, browser?: CloakView | null, googlebot?: CloakView | null, fromGoogle?: CloakView | null }} CloakProbe */

const LIST = 4;
const MAX_CLOAK_PROBES = 3;
const MIN_COMPARE_WORDS = 80;
const CLOAK_OVERLAP = 0.3;
const HIDDEN_BLOCK_BYTES = 50_000;
const KANA_SHARE = 0.15;
const SPAM_POLICIES = "https://developers.google.com/search/docs/essentials/spam-policies";

/** @type {Record<string, SpamCategory>} */
export const SPAM_CATEGORIES = {
  pharma: {
    label: "pharma",
    terms:
      /\b(?:viagra|cialis|levitra|kamagra|tadalafil|sildenafil|tramadol|xanax|valium|phentermine|oxycodone|adderall|online pharmacy|no prescription needed|without (?:a )?prescription)\b/gi,
    topic: /\b(?:pharmacy|pharmacies|pharmaceutical|chemist|drugstore|medication)\b/i
  },
  gambling: {
    label: "casino and gambling",
    terms:
      /\b(?:slot gacor|situs slot|slot online|judi (?:online|bola|slot)|togel|maxwin|bandar (?:bola|togel|judi)|agen (?:slot|judi|togel)|online casino|casino bonus|no deposit bonus|free spins|sportsbook bonus|bet365 bonus)\b|\bslot\d{2,3}\b/gi,
    topic: /\b(?:casino|casinos|gambling|betting|sportsbook|slots|poker|lottery|bookmaker)\b/i
  },
  loans: {
    label: "payday loan",
    terms: /\b(?:payday loans?|cash advance loans?|instant loans? no credit check|bad credit loans? guaranteed)\b/gi,
    topic: /\b(?:loans?|lending|lender|credit union|bank|mortgage|finance)\b/i
  },
  replica: {
    label: "replica goods",
    terms:
      /\b(?:replica (?:watches|rolex|handbags|bags|designer)|fake rolex|cheap (?:jordans|uggs|nfl jerseys|ray ?bans|oakleys)|(?:louis vuitton|michael kors|coach|ugg) outlet online)\b/gi,
    topic: /\b(?:replica|replicas|outlet)\b/i
  },
  adult: {
    label: "adult",
    terms: /\b(?:porn|porno|xxx videos?|sex videos?|hentai|escort service|live sex cams?|nude cams?)\b/gi,
    topic: /\b(?:adult|porn|xxx|escort|dating)\b/i
  }
};

const HIDDEN_STYLE =
  /(?:^|;|\s)(?:display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0(?:px|pt|em|rem)?\s*(?:;|$|!)|opacity\s*:\s*0(?:\.0+)?\s*(?:;|$|!)|(?:left|top|text-indent)\s*:\s*-\d{3,}(?:px|em)|(?:height|width)\s*:\s*[01]px\s*;[^"']*overflow\s*:\s*hidden)/i;

const COMMON_HOSTS =
  /(?:^|\.)(?:facebook\.com|instagram\.com|twitter\.com|x\.com|linkedin\.com|youtube\.com|youtu\.be|tiktok\.com|pinterest\.com|threads\.net|bsky\.app|mastodon\.social|github\.com|medium\.com|wa\.me|whatsapp\.com|t\.me|telegram\.me|apple\.com|google\.com|goo\.gl|maps\.app\.goo\.gl|microsoft\.com|yelp\.com|tripadvisor\.[a-z.]+|trustpilot\.com|discord\.gg|discord\.com|reddit\.com|spotify\.com|vimeo\.com|shopify\.com|wordpress\.org|w3\.org|schema\.org)$/i;

/** @param {string | undefined} value */
const hostOf = (value) => {
  try {
    return new URL(String(value)).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
};

/** @param {string | undefined} value */
const pathOf = (value) => {
  try {
    const url = new URL(String(value));
    return `${url.pathname}${url.search}`;
  } catch {
    return String(value || "");
  }
};

/** @param {string[]} items
 * @param {number} [limit] */
const listed = (items, limit = LIST) =>
  items.length > limit ? `${items.slice(0, limit).join("; ")} and ${items.length - limit} more` : items.join("; ");

/** @param {string} tag
 * @param {string} name */
const quotedAttr = (tag, name) =>
  tag
    .match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"))
    ?.slice(1)
    .find((v) => v !== undefined) ?? "";

/** @param {string} html */
const textOf = (html) =>
  stripRawTextBlocks(html, ["script", "style", "noscript", "template", "svg"])
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();

export function spamTerms(text = "") {
  /** @type {Record<string, SpamTermHit>} */
  const found = {};
  for (const [key, category] of Object.entries(SPAM_CATEGORIES)) {
    const hits = String(text).match(category.terms) || [];
    if (hits.length)
      found[key] = { count: hits.length, terms: [...new Set(hits.map((hit) => hit.toLowerCase()))].slice(0, 5) };
  }
  return found;
}

/** @param {string} html
 * @param {string} tag
 * @param {number} from */
function closingIndex(html, tag, from) {
  const pattern = new RegExp(`<(/?)${tag}\\b[^>]*>`, "gi");
  pattern.lastIndex = from;
  let depth = 1;
  const limit = from + HIDDEN_BLOCK_BYTES;
  for (let match = pattern.exec(html); match && match.index < limit; match = pattern.exec(html)) {
    if (/\/\s*>$/.test(match[0])) continue;
    depth += match[1] ? -1 : 1;
    if (depth === 0) return match.index;
  }
  return Math.min(html.length, limit);
}

/** @param {string} html */
function hiddenBlocks(html) {
  const blocks = [];
  const opening = /<([a-z][a-z0-9]*)\b([^>]*)>/gi;
  for (let match = opening.exec(html); match; match = opening.exec(html)) {
    const [tag, name] = match;
    if (/^(?:script|style|template|noscript|head|meta|link|input|option|dialog|svg)$/i.test(name)) continue;
    const style = quotedAttr(tag, "style");
    const hidden = Boolean(style) && HIDDEN_STYLE.test(style);
    if (!hidden) continue;
    const start = match.index + tag.length;
    if (/^a$/i.test(name)) {
      const end = closingIndex(html, "a", start);
      blocks.push(html.slice(match.index, end + 4));
      opening.lastIndex = end;
      continue;
    }
    const end = closingIndex(html, name, start);
    blocks.push(html.slice(match.index, end));
    opening.lastIndex = end;
  }
  return blocks;
}

export function spamFacts(html = "", base = "") {
  const source = String(html);
  const ownHost = hostOf(base);
  const hiddenLinks = [];
  for (const block of hiddenBlocks(source)) {
    for (const anchor of block.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)) {
      const href = quotedAttr(anchor[0], "href");
      let url;
      try {
        url = new URL(href, base || undefined);
      } catch {
        continue;
      }
      if (!/^https?:$/.test(url.protocol)) continue;
      const host = url.hostname.toLowerCase().replace(/^www\./, "");
      if (!host || host === ownHost || host.endsWith(`.${ownHost}`) || ownHost.endsWith(`.${host}`)) continue;
      if (COMMON_HOSTS.test(host)) continue;
      hiddenLinks.push({ href: url.href, text: textOf(anchor[1]).slice(0, 80) });
    }
  }
  const visibleText = textOf(source);
  const head = source.match(/<head[\s\S]*?<\/head>/i)?.[0] || "";
  const title = textOf(head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "");
  const lang = quotedAttr(source.match(/<html\b[^>]*>/i)?.[0] || "", "lang").toLowerCase();
  const letters = visibleText.match(/\p{L}/gu)?.length || 0;
  const kana = visibleText.match(/[぀-ヿ]/g)?.length || 0;
  const hiddenText = hiddenLinks.map((link) => `${link.text} ${link.href}`).join(" ");
  return {
    hiddenLinks: hiddenLinks.slice(0, 10),
    hiddenLinkCount: hiddenLinks.length,
    hiddenSpam: spamTerms(hiddenText.replace(/[-_/.]+/g, " ")),
    terms: spamTerms(`${title} ${visibleText}`),
    japanese: !/^(?:ja|zh|ko)/.test(lang) && letters >= 200 && kana / letters >= KANA_SHARE,
    title: title.slice(0, 120),
    words: visibleText.split(/\s+/).filter(Boolean).length
  };
}

/** @param {import("./audit/types").AddressedPage[]} [pages] */
export function cloakProbeTargets(pages = []) {
  return pages
    .filter((page) => (page.status ?? page.rendered?.status) === 200)
    .slice(0, MAX_CLOAK_PROBES)
    .map((page) => page.finalUrl || page.url);
}

const tokens = (text = "") =>
  new Set(
    String(text)
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((word) => word.length > 2)
  );

/** @param {Set<string>} left
 * @param {Set<string>} right */
function overlap(left, right) {
  if (!left.size || !right.size) return 1;
  let shared = 0;
  for (const token of left) if (right.has(token)) shared += 1;
  return shared / Math.min(left.size, right.size);
}

/** @param {FetchedText} [result] the page as fetched with one user agent */
export function cloakView(result = {}) {
  const html = /html/i.test(result.contentType || "") ? String(result.body || "") : "";
  const text = textOf(html);
  const title = textOf(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "");
  return {
    status: result.status ?? null,
    finalUrl: result.url || "",
    title: title.slice(0, 120),
    words: text ? text.split(/\s+/).length : 0,
    text: text.slice(0, 20_000),
    terms: spamTerms(`${title} ${text}`)
  };
}

/** @param {AuditPage[]} pages */
function siteTopic(pages) {
  const home = /** @type {AuditPage} */ (pages[0] || {});
  return [
    home.rendered?.title,
    home.static?.title,
    home.rendered?.description,
    home.rendered?.h1s?.[0],
    home.static?.hygiene?.spam?.title
  ]
    .filter(Boolean)
    .join(" ");
}

/** @param {string} severity
 * @param {string} title
 * @param {string} why
 * @param {string} evidence
 * @param {string} fix
 * @param {Record<string, unknown>} [extra] */
function finding(severity, title, why, evidence, fix, extra = {}) {
  return {
    type: "issue",
    severity,
    title,
    why,
    evidence,
    fix,
    confidence: "verified",
    effort: "1-3 hours",
    source: `${SPAM_POLICIES}#hacked-content`,
    ...extra
  };
}

/** @param {Record<string, SpamTermHit>} found
 * @param {string} topic */
const offTopic = (found, topic) =>
  Object.entries(found).filter(
    ([key]) => !SPAM_CATEGORIES[key].topic.test(topic) && !String(topic).match(SPAM_CATEGORIES[key].terms)
  );

/** @param {[string, SpamTermHit][]} entries */
const describe = (entries) =>
  entries.map(([key, value]) => `${SPAM_CATEGORIES[key].label} (${value.terms.slice(0, 3).join(", ")})`).join(", ");

/** @param {{ pages?: AuditPage[], inventoryUrls?: (string | { url?: string } | null)[], probes?: { cloak?: CloakProbe[] } }} [input] */
export function seoSpamFindings({ pages = [], inventoryUrls = [], probes = {} } = {}) {
  /** @type {AuditFinding[]} */
  const findings = [];
  const topic = siteTopic(pages);
  const facts = /** @type {{ page: AuditPage, spam: SpamFacts }[]} */ (
    pages.map((page) => ({ page, spam: page.static?.hygiene?.spam })).filter((entry) => entry.spam)
  );

  const hiddenSpam = facts.filter(({ spam }) => offTopic(spam.hiddenSpam || {}, topic).length);
  const hiddenOther = facts.filter(
    ({ spam }) => !offTopic(spam.hiddenSpam || {}, topic).length && spam.hiddenLinkCount >= 3
  );
  if (hiddenSpam.length)
    findings.push(
      finding(
        "critical",
        "Hidden links to spam sites, a sign the site was hacked",
        "These pages carry outbound links that visitors can't see, with pharma, casino, loan or similar anchors. Attackers inject them to pass your site's authority to their own. Google treats hidden links as spam and can demote the pages or flag the site as hacked.",
        `${listed(
          hiddenSpam.map(
            ({ page, spam }) =>
              `${pathOf(page.url)}: ${describe(offTopic(spam.hiddenSpam, topic))}, e.g. ${spam.hiddenLinks[0]?.href || ""}`
          )
        )}.`,
        "Treat it as a hack. Find where the links are injected (theme files, a plugin, the database or a compromised account), remove them, update everything, change passwords, then request a review in Search Console under Security issues if Google flagged it.",
        { source: `${SPAM_POLICIES}#hidden-text-and-links` }
      )
    );
  if (hiddenOther.length)
    findings.push(
      finding(
        "warning",
        "Pages carry outbound links hidden from visitors",
        "Links styled so people can't see them, but crawlers can, break Google's hidden links policy. Often they are left over from an old theme or plugin, and sometimes they are injected by an attacker.",
        `${listed(
          hiddenOther.map(
            ({ page, spam }) =>
              `${pathOf(page.url)}: ${spam.hiddenLinkCount} hidden links, e.g. ${spam.hiddenLinks
                .slice(0, 2)
                .map((link) => hostOf(link.href))
                .join(", ")}`
          )
        )}.`,
        "Check each link. Remove links you didn't add, and make links you want to keep visible.",
        { source: `${SPAM_POLICIES}#hidden-text-and-links`, effort: "15-45 min" }
      )
    );

  const textSpam = facts.filter(({ spam }) =>
    offTopic(spam.terms || {}, topic).some(([, value]) => value.terms.length >= 2 || value.count >= 3)
  );
  if (textSpam.length)
    findings.push(
      finding(
        "critical",
        "Pages carry injected pharma, casino or loan spam",
        "Spam words that have nothing to do with the rest of the site are the most common sign of an SEO spam hack. Attackers use your pages to rank their offers, and Google can drop the pages or warn searchers that the site may be hacked.",
        `${listed(textSpam.map(({ page, spam }) => `${pathOf(page.url)}: ${describe(offTopic(spam.terms, topic))}`))}.`,
        "Search the site's files and database for the terms, remove the injected content, close the hole (outdated plugins and themes are the usual way in), change passwords, and request a review in Search Console if Google shows a security issue."
      )
    );

  const japanese = facts.filter(({ spam }) => spam.japanese);
  if (japanese.length)
    findings.push(
      finding(
        "critical",
        "Japanese text injected into pages in another language",
        "Pages whose declared language isn't Japanese but whose text is mostly Japanese are the signature of the Japanese keyword hack. Attackers generate pages selling counterfeit goods and often verify themselves in Search Console as owners.",
        `${listed(japanese.map(({ page, spam }) => `${pathOf(page.url)}${spam.title ? ` (“${spam.title}”)` : ""}`))}.`,
        "Remove the generated pages and any Search Console owners you don't recognise, check .htaccess and server config for cloaking rules, clean the site, then ask Google to recrawl.",
        { source: "https://web.dev/articles/fix-the-japanese-keyword-hack" }
      )
    );

  const sitemapSpam = inventoryUrls
    .map((url) => (typeof url === "string" ? url : url?.url))
    .filter(Boolean)
    .filter((url) => offTopic(spamTerms(decodeURIComponentSafe(pathOf(url)).replace(/[-_/.+]+/g, " ")), topic).length);
  if (sitemapSpam.length)
    findings.push(
      finding(
        "critical",
        "The sitemap lists spam pages",
        "Hacks that create pages often add them to the sitemap so Google finds them fast. Spam addresses in your sitemap mean pages you didn't write are live on your domain.",
        `${sitemapSpam.length} ${sitemapSpam.length === 1 ? "address" : "addresses"}: ${listed(sitemapSpam.map(pathOf))}.`,
        "Delete the generated pages and let them return 404 or 410, remove them from the sitemap (or regenerate it), and find how they were created before they come back."
      )
    );

  const cloaked = [];
  const sneaky = [];
  for (const probe of probes.cloak || []) {
    const { browser, googlebot, fromGoogle } = probe;
    const own = hostOf(probe.url);
    /** @param {CloakView | null | undefined} view */
    const offSite = (view) => view?.finalUrl && hostOf(view.finalUrl) && hostOf(view.finalUrl) !== own;
    if (browser?.status === 200 && !offSite(browser)) {
      if (offSite(fromGoogle))
        sneaky.push(`${pathOf(probe.url)}: visitors from Google go to ${hostOf(fromGoogle?.finalUrl)}`);
      if (offSite(googlebot)) sneaky.push(`${pathOf(probe.url)}: Googlebot is sent to ${hostOf(googlebot?.finalUrl)}`);
    }
    if (browser?.status !== 200 || googlebot?.status !== 200 || offSite(googlebot)) continue;
    const botOnly = offTopic(googlebot.terms || {}, topic).filter(([key]) => !browser.terms?.[key]);
    if (botOnly.length) {
      cloaked.push({ severity: "critical", line: `${pathOf(probe.url)}: Googlebot sees ${describe(botOnly)}` });
      continue;
    }
    if (googlebot.words < MIN_COMPARE_WORDS || browser.words < MIN_COMPARE_WORDS) continue;
    const share = overlap(tokens(googlebot.text), tokens(browser.text));
    if (share < CLOAK_OVERLAP && googlebot.title !== browser.title)
      cloaked.push({
        severity: "warning",
        line: `${pathOf(probe.url)}: Googlebot gets “${googlebot.title || "no title"}”, people get “${browser.title || "no title"}”, ${Math.round(share * 100)}% of words shared`
      });
  }
  if (sneaky.length)
    findings.push(
      finding(
        "critical",
        "Visitors from Google are redirected to another site",
        "The page loads normally when opened directly, but sends people who arrive from Google, or Googlebot itself, somewhere else. That is a sneaky redirect, usually planted by a hack so the owner never notices it. Google treats it as spam.",
        `${listed(sneaky)}.`,
        "Look for conditional redirect rules that check the Referer or User-Agent in .htaccess, server config, theme files, plugins and injected JavaScript. Remove them, clean the site and change passwords.",
        { source: `${SPAM_POLICIES}#sneaky-redirects` }
      )
    );
  const cloakSeverity = cloaked.some((item) => item.severity === "critical") ? "critical" : "warning";
  if (cloaked.length)
    findings.push(
      finding(
        cloakSeverity,
        cloakSeverity === "critical"
          ? "Googlebot is shown spam that visitors never see"
          : "Googlebot gets a different page from visitors",
        "We fetched the same pages as Googlebot and as Chrome. Showing search engines different content from people is cloaking, a spam policy violation. Hacks use it to hide injected spam from the owner, and it can also come from a misconfigured bot rule.",
        `${listed(cloaked.map((item) => item.line))}.`,
        "Compare the two versions with Search Console's URL Inspection live test. Remove any rule that serves crawlers different content (often in .htaccess, a CDN worker or an injected plugin), then clean the site if spam shows up.",
        { source: `${SPAM_POLICIES}#cloaking` }
      )
    );
  return findings;
}

/** @param {string} value */
function decodeURIComponentSafe(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
