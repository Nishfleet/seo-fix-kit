import { brandVoice } from "../ai-page-fixes.js";
import { normalizeRobotsTxt, siteSettingsUrl } from "./ops.js";

/** @typedef {{ externalLinks?: { href: string }[], appleTouchIcon?: string, openGraph?: { image?: string }, favicon?: string, generator?: string, scripts?: { src?: string }[], stylesheets?: { href?: string }[], images?: { src?: string }[] }} PageFacts */
/** @typedef {{ url?: string, finalUrl?: string, ok?: boolean, status?: number, static?: PageFacts, rendered?: PageFacts, linkChecks?: ({ kind?: string, status?: unknown, url?: string } | null)[], indexability?: { indexable?: boolean, reasons?: { code?: string }[] } }} SitePage */
/** @typedef {{ agent: string }} BlockedBot */
/** @typedef {{ sitemaps?: string[], blockedSearch?: BlockedBot[], blockedAnswerBots?: BlockedBot[] }} CrawlerAccess */
/** @typedef {{ url?: string, origin?: string, pages?: SitePage[], crawlerAccess?: CrawlerAccess | null, sitemapUrls?: string[], findings?: { title?: string }[], platformSeoAudit?: { checks?: { wordpressCrawlCleanup?: Record<string, unknown[] | undefined> | null } } | null }} SiteReport @description the parts of an audit report these helpers read */
/** @typedef {{ pageUrl: string, key: string, value: string, issueIds: string[] }} SuggestedOp */
/** @typedef {{ page: (path: string) => string[], title: (value: unknown) => string, description: (value: unknown) => string, jsonLd: () => string, alt: (value: unknown, src: string) => string, save: string }} StepRecipe */

const SOCIAL =
  /^(?:www\.)?(facebook\.com|instagram\.com|linkedin\.com|x\.com|twitter\.com|youtube\.com|tiktok\.com|pinterest\.com|github\.com|threads\.net|bsky\.app|mastodon\.social|wikipedia\.org|wikidata\.org|crunchbase\.com|g2\.com|trustpilot\.com)$/i;

/** @param {SitePage} [page]
 * @returns {PageFacts} */
const view = (page = {}) => ({ ...(page.static || {}), ...(page.rendered || {}) });

/** @param {SiteReport} [report] */
export function buildSiteSchema(report = {}) {
  const pages = report.pages || [];
  const voice = brandVoice(report);
  let origin;
  try {
    origin = new URL(report.url || pages[0]?.url || "").origin;
  } catch {
    return "";
  }
  const home = pages.find((page) => {
    try {
      return new URL(page.finalUrl || page.url || "").pathname === "/";
    } catch {
      return false;
    }
  });
  const facts = view(home || pages[0]);
  const sameAs = [
    ...new Set(
      (facts.externalLinks || [])
        .map((link) => {
          try {
            const url = new URL(link.href);
            return SOCIAL.test(url.hostname) && url.pathname.length > 1
              ? `${url.origin}${url.pathname.replace(/\/+$/, "")}`
              : "";
          } catch {
            return "";
          }
        })
        .filter(Boolean)
    )
  ].slice(0, 10);
  const logo = facts.appleTouchIcon || facts.openGraph?.image || facts.favicon || "";
  const organization = {
    "@type": "Organization",
    "@id": `${origin}/#organization`,
    name: voice.brand || voice.host,
    url: `${origin}/`,
    ...(logo ? { logo } : {}),
    ...(sameAs.length ? { sameAs } : {})
  };
  const website = {
    "@type": "WebSite",
    "@id": `${origin}/#website`,
    name: voice.brand || voice.host,
    url: `${origin}/`,
    publisher: { "@id": `${origin}/#organization` },
    ...(voice.lang ? { inLanguage: voice.lang } : {})
  };
  return JSON.stringify({ "@context": "https://schema.org", "@graph": [organization, website] });
}

/** @param {unknown} [path] */
const tokens = (path = "") =>
  decodeURIComponent(String(path))
    .toLowerCase()
    .replace(/\.[a-z0-9]{2,5}$/, "")
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 1 && !/^\d+$/.test(token));

/** @param {string} path
 * @param {string[]} [urls]
 * @returns {string} */
export function suggestRedirect(path, urls = []) {
  const want = new Set(tokens(path));
  if (!want.size) return "";
  let best = "";
  let score = 0;
  for (const url of urls) {
    let candidate;
    try {
      candidate = new URL(url);
    } catch {
      continue;
    }
    if (candidate.pathname.replace(/\/+$/, "") === String(path).replace(/\/+$/, "")) continue;
    const have = tokens(candidate.pathname);
    const shared = have.filter((token) => want.has(token)).length;
    const value = shared / (want.size + have.length - shared || 1);
    if (value > score) {
      score = value;
      best = candidate.href;
    }
  }
  return score >= 0.34 ? best : "";
}

/** @type {Array<[string, RegExp]>} */
const GENERATORS = [
  ["squarespace", /squarespace/i],
  ["wix", /wix\.com/i],
  ["ghost", /^ghost\b/i],
  ["hubspot", /hubspot/i],
  ["webflow", /webflow/i],
  ["framer", /framer/i],
  ["duda", /duda/i],
  ["wordpress", /wordpress/i],
  ["shopify", /shopify/i],
  ["bigcommerce", /bigcommerce/i],
  ["magento", /magento/i]
];
/** @type {Array<[string, RegExp]>} */
const ASSETS = [
  ["squarespace", /static1\.squarespace\.com|squarespace-cdn\.com/i],
  ["wix", /static\.wixstatic\.com|parastorage\.com/i],
  ["hubspot", /js\.hs-scripts\.com|hubspotusercontent/i],
  ["webflow", /website-files\.com|webflow\.com/i],
  ["shopify", /cdn\.shopify\.com/i],
  ["wordpress", /\/wp-content\//i],
  ["ghost", /\/ghost\/|ghost\.io/i],
  ["framer", /framerusercontent\.com/i],
  ["bigcommerce", /cdn\d*\.bigcommerce\.com/i],
  ["storyblok", /a\.storyblok\.com/i],
  ["duda", /irp\.cdn-website\.com|dudamobile/i],
  ["datocms", /datocms-assets\.com/i]
];

/** @param {SiteReport} [report] */
export function detectSitePlatform(report = {}) {
  const facts = view((report.pages || [])[0]);
  const generator = String(facts.generator || "");
  const byGenerator = GENERATORS.find(([, pattern]) => pattern.test(generator));
  if (byGenerator) return byGenerator[0];
  const assets = [
    ...(facts.scripts || []).map((item) => item.src),
    ...(facts.stylesheets || []).map((item) => item.href),
    ...(facts.images || []).map((item) => item.src)
  ].join(" ");
  return ASSETS.find(([, pattern]) => pattern.test(assets))?.[0] || "";
}

/** @type {Record<string, StepRecipe>} */
const STEPS = {
  squarespace: {
    page: (path) => [
      `In Squarespace, open Pages and hover over the page at ${path}.`,
      "Click the gear icon, then open the SEO tab."
    ],
    title: (value) => `Set "SEO title" to: ${value}`,
    description: (value) => `Set "SEO description" to: ${value}`,
    jsonLd: () =>
      "Open the Advanced tab of the same page settings and paste the structured data below into Page Header Code Injection (needs a Business plan or higher).",
    alt: (value, src) => `Click the image ${src} on the page, open its edit panel and set the alt text to: ${value}`,
    save: "Click Save. Squarespace publishes the change straight away."
  },
  wix: {
    page: (path) => [
      `In the Wix editor, open Pages & Menu and find the page at ${path}.`,
      "Click the three dots next to it, then SEO basics."
    ],
    title: (value) => `Set "Title tag" to: ${value}`,
    description: (value) => `Set "Meta description" to: ${value}`,
    jsonLd: () => 'Open "Advanced SEO", then "Structured data markup", and paste the structured data below.',
    alt: (value, src) => `Click the image ${src}, open Settings and set "What's in the image?" to: ${value}`,
    save: "Click Publish in the top bar."
  },
  framer: {
    page: (path) => [
      `In Framer, open the Pages panel and find the page at ${path}.`,
      "Click the gear icon next to it to open its page settings."
    ],
    title: (value) => `Under SEO, set "Title" to: ${value}`,
    description: (value) => `Under SEO, set "Description" to: ${value}`,
    jsonLd: () => 'Scroll to "Custom Code" and paste the structured data below into "Start of <head> tag".',
    alt: (value, src) => `Select the image ${src} on the canvas and, in the right panel, set "Alt Text" to: ${value}`,
    save: "Click Publish, then Update, at the top right."
  }
};

/** @typedef {{ pageUrl: string, key: string, value?: unknown }} GuidedOp */

/** @param {string} platform
 * @param {GuidedOp[]} [ops] */
export function guidedSteps(platform, ops = []) {
  const recipe = STEPS[platform];
  if (!recipe) return [];
  /** @type {Map<string, GuidedOp[]>} */
  const byPage = new Map();
  for (const op of ops) {
    if (op.value === null) continue;
    const list = byPage.get(op.pageUrl) || [];
    list.push(op);
    byPage.set(op.pageUrl, list);
  }
  return [...byPage].map(([pageUrl, pageOps]) => {
    let path;
    try {
      path = new URL(pageUrl).pathname;
    } catch {
      path = pageUrl;
    }
    const steps = [...recipe.page(path)];
    let code = "";
    for (const op of pageOps) {
      if (op.key === "title") steps.push(recipe.title(op.value));
      else if (op.key === "description") steps.push(recipe.description(op.value));
      else if (op.key === "jsonLd") {
        steps.push(recipe.jsonLd());
        code = `<script type="application/ld+json">${String(op.value).replace(/</g, "\\u003c")}</script>`;
      } else if (op.key.startsWith("alt:")) steps.push(recipe.alt(op.value, op.key.slice(4)));
    }
    steps.push(recipe.save);
    return { pageUrl, path, steps, code };
  });
}

export const SUGGESTED_REDIRECT_ID = "suggest-redirect";
export const SUGGESTED_NOINDEX_ID = "suggest-noindex";
export const SUGGESTED_ROBOTS_ID = "suggest-robots-txt";
export const SUGGESTED_CLEANUP_ID = "suggest-crawl-cleanup";
const THIN_ARCHIVE =
  /[?&](s|q|search|query|sort|orderby|order|filter|replytocom)=|\/search(\/|$)|\/(tag|author)\/[^/]+\/page\/\d+|\/page\/\d+\/?$/i;

/** @param {SiteReport} [report]
 * @returns {SuggestedOp[]} */
export function suggestedSiteOps(report = {}) {
  const pages = report.pages || [];
  const live = pages
    .filter((page) => page?.ok !== false && (!page.status || page.status < 400))
    .map((page) => page.finalUrl || page.url)
    .filter(
      /** @param {string | undefined} url
       * @returns {url is string} */
      (url) => Boolean(url)
    );
  /** @type {SuggestedOp[]} */
  const ops = [];
  const seen = new Set();
  for (const page of pages) {
    for (const check of page?.linkChecks || []) {
      if (check?.kind !== "internal" || ![404, 410].includes(Number(check.status))) continue;
      let path;
      try {
        path = new URL(check.url || "").pathname;
      } catch {
        continue;
      }
      if (seen.has(path) || path === "/") continue;
      seen.add(path);
      const target = suggestRedirect(path, live);
      if (target && check.url)
        ops.push({ pageUrl: check.url, key: "redirect", value: target, issueIds: [SUGGESTED_REDIRECT_ID] });
    }
  }
  for (const page of pages) {
    const url = page?.finalUrl || page?.url || "";
    if (!url || page.indexability?.indexable === false || !THIN_ARCHIVE.test(url)) continue;
    ops.push({ pageUrl: url, key: "robots", value: "noindex, follow", issueIds: [SUGGESTED_NOINDEX_ID] });
  }
  const cleanup = report.platformSeoAudit?.checks?.wordpressCrawlCleanup;
  const flags = ["attachments", "feeds", "replytocom"].filter((flag) => (cleanup?.[flag] || []).length);
  const origin = reportOrigin(report);
  if (flags.length && origin)
    ops.unshift({
      pageUrl: siteSettingsUrl(origin),
      key: "crawlCleanup",
      value: flags.join(", "),
      issueIds: [SUGGESTED_CLEANUP_ID]
    });
  return ops.slice(0, 200);
}

/** @param {SiteReport} [report] */
function reportOrigin(report = {}) {
  try {
    return new URL(report.origin || report.url || report.pages?.[0]?.url || "").origin;
  } catch {
    return "";
  }
}

/** @param {SiteReport} [report] */
export function robotsTxtNeedsReview(report = {}) {
  const access = report.crawlerAccess;
  if ((report.findings || []).some((finding) => /^Robots\.txt not found/i.test(finding.title || ""))) return true;
  return Boolean(access && ((access.blockedSearch || []).length || (access.blockedAnswerBots || []).length));
}

/** @param {SiteReport} [report]
 * @param {{ status?: unknown, body?: unknown }} [live] the site's robots.txt answer now
 * @returns {SuggestedOp | null} */
export function suggestedRobotsTxt(report = {}, live = {}) {
  const origin = reportOrigin(report);
  if (!origin) return null;
  const status = Number(live.status || 0);
  const sitemaps = [...new Set([...(report.crawlerAccess?.sitemaps || []), ...(report.sitemapUrls || [])])].filter(
    (url) => /^https?:\/\//.test(url)
  );
  let text;
  if (status === 404 || status === 410) {
    text = ["User-agent: *", "Disallow:", "", ...sitemaps.map((url) => `Sitemap: ${url}`)].join("\n");
  } else if (status >= 200 && status < 300 && typeof live.body === "string") {
    const body = normalizeRobotsTxt(live.body);
    const access = report.crawlerAccess || {};
    const blocked = [...(access.blockedSearch || []), ...(access.blockedAnswerBots || [])];
    const agents = [...new Set(blocked.map((bot) => bot.agent))].filter(
      (agent) =>
        !new RegExp(
          `user-agent:\\s*${agent.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\nallow:\\s*\\/\\s*$`,
          "im"
        ).test(body)
    );
    if (!agents.length) return null;
    const groups = agents.map((agent) => `User-agent: ${agent}\nAllow: /`).join("\n\n");
    text = `${body}\n# Added by SEO Fix Kit so search and AI answer crawlers can read the site.\n${groups}`;
  } else return null;
  return {
    pageUrl: siteSettingsUrl(origin),
    key: "robotsTxt",
    value: normalizeRobotsTxt(text),
    issueIds: [SUGGESTED_ROBOTS_ID]
  };
}
