import { salePageLinks } from "./backlink-audit.js";
import { anchorsIn, htmlText, pageDirectives } from "./link-check.js";
import { registrableDomain } from "./link-graph.js";

/** @typedef {{ postedAt: string, url: string, text: string }} JournalistRequest */
/** @typedef {{ title?: string, url?: string, facts?: string[], linkSentence?: string, linkedRival?: string }} ProspectPage */
/** @typedef {{ deadUrl?: string, deadTitle?: string, from?: string }} BrokenLinkPitch */

const STOP = new Set(
  "a an and are as at be best by can do for from get how i in is it my near of on or our the to top vs what when where which who why with you your".split(
    " "
  )
);
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const ONE_EMAIL = /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i;
const CONTACT_PATH =
  /contact|about|team|press|media|write-for-us|write_for_us|contribute|guest-post|advertis|editorial|submit/i;
const SOCIAL = /(?:^|\.)(?:linkedin\.com|x\.com|twitter\.com|facebook\.com|instagram\.com|bsky\.app|threads\.net)$/i;
const JUNK_EMAIL = /\.(?:png|jpe?g|gif|webp|svg)$|^(?:no-?reply|donotreply)@|@(?:example|sentry|wixpress|domain)\./i;

/** @param {unknown} value */
export function safeUrl(value) {
  try {
    const url = new URL(String(value || ""));
    return /^https?:$/.test(url.protocol) ? url : null;
  } catch {
    return null;
  }
}

/** @param {{ articles?: unknown } | null | undefined} payload GDELT doc API response */
export function parseGdeltArticles(payload) {
  return (Array.isArray(payload?.articles) ? payload.articles : [])
    .map((row) => ({
      url: String(row?.url || ""),
      title: String(row?.title || "").slice(0, 200),
      seenAt: /^\d{8}T/.test(String(row?.seendate || ""))
        ? `${row.seendate.slice(0, 4)}-${row.seendate.slice(4, 6)}-${row.seendate.slice(6, 8)}`
        : "",
      source: "news"
    }))
    .filter((row) => safeUrl(row.url));
}

/** @param {{ hits?: unknown } | null | undefined} payload Hacker News Algolia search response */
export function parseHnHits(payload) {
  return (Array.isArray(payload?.hits) ? payload.hits : [])
    .map((row) => ({
      url: String(row?.url || ""),
      title: String(row?.title || "").slice(0, 200),
      seenAt: String(row?.created_at || "").slice(0, 10),
      source: "Hacker News"
    }))
    .filter((row) => safeUrl(row.url));
}

/** @param {string} value */
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** @param {unknown} html @param {string} brand @param {string} siteDomain */
export function mentionCheck(html, brand, siteDomain) {
  const text = htmlText(html);
  const pattern = new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegex(brand)}(?=$|[^\\p{L}\\p{N}])`, "iu");
  const match = brand ? pattern.exec(text) : null;
  const linked = anchorsIn(html).some((anchor) => {
    const url = safeUrl(anchor.href);
    return url && registrableDomain(url.hostname) === siteDomain;
  });
  return {
    mentioned: Boolean(match),
    linked,
    snippet: match
      ? text
          .slice(Math.max(0, match.index - 80), match.index + brand.length + 100)
          .replace(/\s+/g, " ")
          .trim()
      : ""
  };
}

/** @param {{ rankTracking?: { keywords?: { keyword?: string }[] } | null, keywordVolumes?: { rows?: { keyword?: string }[], keywords?: { keyword?: string }[] } | null, pages?: { title?: string, rendered?: { h1s?: string[] } | null }[] }} [report] */
export function topicTerms(report = {}) {
  const phrases = [
    ...(report.rankTracking?.keywords || []).map((row) => row.keyword),
    ...(report.keywordVolumes?.rows || report.keywordVolumes?.keywords || []).map((row) => row.keyword),
    ...(report.pages || []).slice(0, 10).flatMap((page) => [page.title, ...(page.rendered?.h1s || [])])
  ].filter(Boolean);
  const counts = new Map();
  for (const phrase of phrases) {
    for (const word of String(phrase)
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)) {
      if (word.length < 4 || STOP.has(word) || /^\d+$/.test(word)) continue;
      counts.set(word, (counts.get(word) || 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 40)
    .map(([word]) => word);
}

/** @param {unknown} payload Mastodon statuses response @param {string} [instance] */
export function parseMastodonStatuses(payload, instance = "") {
  return (Array.isArray(payload) ? payload : [])
    .map((row) => ({
      id: `${instance}:${row?.id || ""}`,
      url: String(row?.url || row?.uri || ""),
      postedAt: String(row?.created_at || ""),
      author: String(row?.account?.display_name || row?.account?.acct || "").slice(0, 80),
      authorUrl: String(row?.account?.url || ""),
      text: htmlText(row?.content || "").slice(0, 600)
    }))
    .filter((row) => safeUrl(row.url) && row.text);
}

/** @param {JournalistRequest[]} requests @param {string[]} terms @param {number} [now] @param {number} [maxAgeDays] */
export function matchJournalistRequests(requests, terms, now = Date.now(), maxAgeDays = 14) {
  const wanted = new Set(terms);
  const seen = new Set();
  return requests
    .filter((row) => {
      const age = (now - Date.parse(row.postedAt)) / 86_400_000;
      if (!(age <= maxAgeDays) || seen.has(row.url)) return false;
      seen.add(row.url);
      return true;
    })
    .map((row) => {
      const words = new Set(
        row.text
          .toLowerCase()
          .split(/[^\p{L}\p{N}]+/u)
          .filter(Boolean)
      );
      const matched = [...wanted].filter(
        (term) => words.has(term) || words.has(`${term}s`) || (term.endsWith("s") && words.has(term.slice(0, -1)))
      );
      return { ...row, matched };
    })
    .filter((row) => row.matched.length)
    .sort((a, b) => b.matched.length - a.matched.length || b.postedAt.localeCompare(a.postedAt))
    .slice(0, 15);
}

const LINK_PRICE =
  /(?:[$€£]\s?\d[\d,.]*|\d[\d,.]*\s?(?:usd|eur|gbp|dollars?|euros?))[^.\n]{0,40}\b(?:per|for an?|\/)\s*(?:sponsored\s+|guest\s+)?(?:post|article|link|backlink)s?\b|\b(?:dofollow|do-follow)\s+(?:links?|backlinks?)\b[^.\n]{0,40}(?:[$€£]\s?\d|\bprice|\bpackage)/i;

/** @param {string} html the prospect's page
 * @param {URL} page where it was read
 * @returns {{ label: string, href: string }[]} each sign that the site sells posts or links, with the URL that shows it */
export function sellsLinksSigns(html, page) {
  const links = anchorsIn(html).flatMap((anchor) => {
    try {
      return [{ href: new URL(anchor.href, page).href, anchorText: anchor.text }];
    } catch {
      return [];
    }
  });
  const signs = salePageLinks(links, page.href).filter((row) => row.label === "sponsored-post page");
  const price = htmlText(html).match(LINK_PRICE);
  if (price) signs.push({ label: `prices for posts or links ("${price[0].trim().slice(0, 80)}")`, href: page.href });
  return signs;
}

const SHOP_GENERATOR = /cdn\.shopify\.com|woocommerce|bigcommerce|prestashop|magento|wix-ecommerce/i;
const FORUM_GENERATOR =
  /<meta[^>]+name=["']generator["'][^>]+content=["'][^"']*(?:discourse|phpbb|vbulletin|xenforo|invision|mybb|smf|flarum|nodebb)/i;
const DIRECTORY_TEXT = /\b(?:submit|add|list|claim) your (?:site|website|listing|business|company|link)\b/i;

/** @param {string} html the prospect's home page
 * @param {URL} page where it was read
 * @returns {{ kind: "shop" | "forum" | "directory", proof: string, href: string }[]} what kind of site it looks
 * like, when it's one that rarely gives editorial links, with what showed it */
export function siteKindSigns(html, page) {
  const source = String(html || "");
  const text = htmlText(source);
  /** @type {{ kind: "shop" | "forum" | "directory", proof: string, href: string }[]} */
  const signs = [];
  const shop =
    (/"@type"\s*:\s*"(?:Product|OfferCatalog)"/.test(source) && "product markup") ||
    (/<meta[^>]+property=["']og:type["'][^>]+content=["']product/i.test(source) && "product page tags") ||
    (SHOP_GENERATOR.exec(source)?.[0] &&
      `built on ${SHOP_GENERATOR.exec(source)?.[0].replace(/^cdn\.|\.com$/gi, "")}`) ||
    (/\badd to (?:cart|basket|bag)\b/i.test(text) && '"Add to cart" buttons');
  if (shop) signs.push({ kind: "shop", proof: shop, href: page.href });
  const forum =
    (FORUM_GENERATOR.exec(source) && "forum software") ||
    (/"@type"\s*:\s*"DiscussionForumPosting"/.test(source) && "forum post markup") ||
    (/^\/(?:forums?|community|boards?)(?:\/|$)/i.test(page.pathname) && "a forum address");
  if (forum) signs.push({ kind: "forum", proof: forum, href: page.href });
  const directory = DIRECTORY_TEXT.exec(text)?.[0];
  if (directory) signs.push({ kind: "directory", proof: `"${directory}"`, href: page.href });
  return signs;
}

/** @param {string} html a page
 * @returns {string} the page's language, as its primary subtag ("en", "de"), or "" when it doesn't say */
export function pageLanguage(html) {
  const lang = /<html\b[^>]*\blang=["']?([a-z]{2,3})(?:[-_][a-z0-9]+)?/i.exec(String(html || ""))?.[1] || "";
  return lang.toLowerCase();
}

/** @param {string} html @param {unknown} pageUrl */
export function contactsFromHtml(html, pageUrl) {
  const page = safeUrl(pageUrl);
  if (!page)
    return {
      emails: [],
      pages: [],
      socials: [],
      writeForUs: false,
      guestPostPage: "",
      sellsLinks: [],
      siteKind: [],
      language: ""
    };
  const emails = new Set();
  const pages = new Set();
  const socials = new Set();
  let writeForUs = /write for us|guest post|contribut(?:e|or) guidelines|submit (?:a|your) (?:post|article)/i.test(
    htmlText(html)
  );
  let guestPostPage = "";
  for (const anchor of anchorsIn(html)) {
    if (/^mailto:/i.test(anchor.href)) {
      const address = decodeURIComponent(anchor.href.slice(7).split("?")[0]).trim().toLowerCase();
      if (ONE_EMAIL.test(address) && !JUNK_EMAIL.test(address)) emails.add(address);
      continue;
    }
    let url;
    try {
      url = new URL(anchor.href, page);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(url.protocol)) continue;
    url.hash = "";
    if (registrableDomain(url.hostname) === registrableDomain(page.hostname)) {
      if (CONTACT_PATH.test(`${url.pathname} ${anchor.text}`) && url.href !== page.href) pages.add(url.href);
      if (/write-for-us|guest-post|contribute/i.test(url.pathname)) {
        writeForUs = true;
        guestPostPage ||= url.href;
      }
    } else if (SOCIAL.test(url.hostname) && url.pathname.length > 1) {
      socials.add(url.href);
    }
  }
  for (const address of htmlText(html).match(EMAIL) || []) {
    const clean = address.toLowerCase();
    if (!JUNK_EMAIL.test(clean)) emails.add(clean);
  }
  const ranked = [...emails].sort((a, b) => emailRank(a, page.hostname) - emailRank(b, page.hostname));
  return {
    emails: ranked.slice(0, 6),
    pages: [...pages].slice(0, 4),
    socials: [...socials].slice(0, 4),
    writeForUs,
    guestPostPage,
    sellsLinks: sellsLinksSigns(html, page),
    siteKind: siteKindSigns(html, page),
    language: pageLanguage(html)
  };
}

/** @param {string} address @param {string} host */
function emailRank(address, host) {
  const [local, domain] = address.split("@");
  const own = registrableDomain(domain) === registrableDomain(host) ? 0 : 10;
  const role = /^(editor|editorial|news|press|media|pitch|tips|content|partnerships?|hello|contact|info)/.test(local)
    ? 0
    : 1;
  return own + role;
}

/** @param {{ status?: number, ok?: boolean, html?: string, robotsHeader?: string, url?: string } | null | undefined} result the fetched page that promised a link @param {string} siteDomain */
export function promisedLinkVerdict(result, siteDomain) {
  if (!result) return { status: "unreachable" };
  if (result.status === 404 || result.status === 410) return { status: "page-gone" };
  if (!result.ok) return { status: "unreachable" };
  const { noindex, nofollow: pageNofollow } = pageDirectives(result.html, result.robotsHeader || "");
  const links = anchorsIn(result.html).filter((anchor) => {
    const url = safeUrl(new URL(anchor.href, result.url || "https://x.invalid/").href);
    return url && registrableDomain(url.hostname) === siteDomain;
  });
  if (!links.length) return { status: "missing" };
  const followed = links.find((link) => !/\b(nofollow|sponsored|ugc)\b/i.test(link.rel));
  if (noindex) return { status: "noindex", anchor: links[0].text };
  if (!followed || pageNofollow) return { status: "nofollow", anchor: links[0].text };
  return { status: "live", anchor: followed.text };
}

export const PROMISED_LINK_LABELS = Object.freeze({
  live: "Live",
  nofollow: "Live, nofollow",
  noindex: "On a noindexed page",
  missing: "Not there yet",
  "page-gone": "Page gone",
  unreachable: "Page didn't load"
});

const FACT_MIN = 40;
const FACT_MAX = 240;
const BLOCK = /<(p|li|td|h[1-3]|blockquote|figcaption)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi;

/** @param {unknown} text */
function sentencesOf(text) {
  return String(text || "")
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"“])/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length >= FACT_MIN && sentence.length <= FACT_MAX);
}

/** @param {string} html the prospect's page
 * @param {string[]} rivals rival domains the page may link to
 * @returns {{ title: string, facts: string[], linkSentence: string, linkedRival: string }} the page's title, up to four sentences worth quoting (figures first), and the sentence that holds a link to a rival */
export function prospectPageFacts(html = "", rivals = []) {
  const body = String(html || "")
    .replace(/<(script|style|noscript|svg|nav|header|footer|aside|form)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .slice(0, 400_000);
  const title =
    htmlText(/<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] || "") ||
    htmlText(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(body)?.[1] || "");
  const wanted = new Set(rivals.map(registrableDomain).filter(Boolean));
  /** @type {string[]} */
  const sentences = [];
  let linkSentence = "";
  let linkedRival = "";
  for (const [, , inner] of body.matchAll(BLOCK)) {
    const text = htmlText(inner);
    if (!linkSentence && wanted.size) {
      const anchor = anchorsIn(inner).find((link) => wanted.has(registrableDomain(link.href)));
      if (anchor) {
        linkedRival = registrableDomain(anchor.href);
        const parts = String(text)
          .split(/(?<=[.!?])\s+/)
          .map((part) => part.trim());
        linkSentence = (parts.find((part) => anchor.text && part.includes(anchor.text)) || text).slice(0, FACT_MAX);
      }
    }
    for (const sentence of sentencesOf(text)) if (!sentences.includes(sentence)) sentences.push(sentence);
    if (sentences.length >= 40) break;
  }
  const facts = [
    ...sentences.filter((sentence) => /\d/.test(sentence)),
    ...sentences.filter((sentence) => !/\d/.test(sentence))
  ].slice(0, 4);
  return { title: title.slice(0, 160), facts, linkSentence, linkedRival };
}

export const OUTREACH_EMAIL_SCHEMA = {
  type: "object",
  properties: { subject: { type: "string" }, body: { type: "string" } },
  required: ["subject", "body"],
  additionalProperties: false
};

/** @param {{ site: string, prospect: string, reasons?: string[], pitchUrl?: string, contactName?: string, siteSummary?: string, brokenLink?: BrokenLinkPitch | null, page?: ProspectPage | null }} input */
export function outreachEmailPrompt({
  site,
  prospect,
  reasons = [],
  pitchUrl = "",
  contactName = "",
  siteSummary = "",
  brokenLink = null,
  page = null
}) {
  const broken = brokenLink?.deadUrl ? brokenLink : null;
  const facts = page?.facts?.length ? page.facts : [];
  return [
    `Write a short outreach email from the team at ${site} to the editor of ${prospect}, asking them to consider linking to ${pitchUrl || `a page on ${site}`}.`,
    facts.length && page
      ? [
          `Their page "${page.title || page.url}" (${page.url}) says, word for word:`,
          ...facts.map((fact, index) => `${index + 1}. "${fact}"`),
          page.linkSentence ? `It links to ${page.linkedRival} in this sentence: "${page.linkSentence}"` : "",
          "Open the email with one of these sentences, quoted exactly and naming the page title, so they see you read it. Quote nothing else from their site."
        ]
          .filter(Boolean)
          .join("\n")
      : "",
    "Lead with what their readers get from our page (one concrete figure, tool or step), then the ask. If something on their page is out of date or wrong, offering the correction is the best opener.",
    broken
      ? `This is a broken-link pitch: their page ${broken.from || `on ${prospect}`} links to ${broken.deadUrl}${broken.deadTitle ? ` ("${broken.deadTitle}")` : ""}, which now returns 404. Name their page and the dead link, then offer ${pitchUrl || "our page"} as a working replacement.`
      : "",
    `Why this site: ${reasons.join("; ") || "it covers the same topic"}.`,
    siteSummary ? `What ${site} does: ${siteSummary}` : "",
    contactName ? `Address it to ${contactName}.` : "Use a plain greeting without a made-up name.",
    "Rules: under 120 words; one specific reason their readers benefit; no flattery, no 'I hope this finds you well', no offer of payment or link swaps and no link back in return, no invented facts or statistics; end with a one-line ask they can answer yes or no. Subject under 60 characters, lower-key, not clickbait.",
    'Return JSON {"subject","body"}.'
  ]
    .filter(Boolean)
    .join("\n");
}
