import { comparableUrl, indexabilityOf } from "./site-audit-rules.js";
import { forCount } from "./for-count.js";

const DOCS = "https://developers.google.com/search/docs/crawling-indexing/links-crawlable";
const EXAMPLE_LIMIT = 5;
const PRICING_PATH = /^\/(pricing|plans|prices)$/i;
const LOCALE_HOME = /^\/([a-z]{2}(?:[-_][a-z]{2,4})?)$/i;

const ACCOUNT_PATH =
  /^\/(log-?in|sign-?in|sign-?up|sign-?out|log-?out|register|join|account|my-account|dashboard|app|cart|basket|checkout|auth)(\/|$)/i;

const SIGN_IN_PATH = /^\/(log-?in|sign-?in|sign-?up|register|account|my-account|dashboard|app|auth|beta)(\/|$)/i;
const SIGN_IN_TITLE = /^\s*(sign|log)\s?(in|on|up)\b|^\s*create (an |your )?account\b/i;

/** @typedef {import("./audit/types").AuditPage} AuditPage */

/** @param {AuditPage} page */
export function isPrivateSignInPage(page) {
  if (!page.indexability?.reasons?.some((reason) => reason.code === "noindex")) return false;
  const path = (() => {
    try {
      return new URL(String(page.rendered?.finalUrl || page.finalUrl || page.url)).pathname;
    } catch {
      return "";
    }
  })();
  return SIGN_IN_PATH.test(path) || SIGN_IN_TITLE.test(page.rendered?.title || page.static?.title || "");
}

export const NAV_LIMITS = Object.freeze({
  minMissing: 2,
  minMissingShare: 0.2,

  minStaticWords: 50,

  minMenuLinks: 3
});

/** @param {unknown} [value] */
export function navKey(value = "") {
  const url = comparableUrl(value);
  if (!url) return "";
  const parsed = new URL(url);
  const path = parsed.pathname.length > 1 ? parsed.pathname.replace(/\/+$/, "") : parsed.pathname;
  return `${parsed.origin}${path.toLowerCase()}${parsed.search}`;
}

/** @param {string} a
 * @param {unknown} b */
function sameOrigin(a, b) {
  try {
    return new URL(a).origin === new URL(String(b)).origin;
  } catch {
    return false;
  }
}

/** @param {string} key */
function pathOf(key) {
  try {
    return new URL(key).pathname || "/";
  } catch {
    return "";
  }
}

/** @param {string[]} items */
function examples(items = [], limit = EXAMPLE_LIMIT) {
  const shown = items.slice(0, limit).join(", ");
  return items.length > limit ? `${shown} and ${items.length - limit} more` : shown;
}

/** @param {{ rel?: string }} link */
const isNofollow = (link = {}) => /\bnofollow\b/i.test(String(link.rel || ""));

/** @param {AuditPage[]} pages */
export function homePage(pages = []) {
  return pages.find((page) => pathOf(navKey(page.rendered?.finalUrl || page.url)) === "/") || pages[0] || null;
}

/** @param {AuditPage} [page] */
export function menuLinks(page = {}) {
  const self = navKey(page.rendered?.finalUrl || page.url);
  const seen = new Set();
  /** @type {string[]} */
  const keys = [];
  for (const link of page.rendered?.internalLinks || []) {
    if (!link?.nav || isNofollow(link)) continue;
    const key = navKey(link.href);
    if (!key || key === self || seen.has(key)) continue;
    seen.add(key);
    keys.push(key);
  }
  return keys;
}

/** @param {AuditPage} [page] */
export function clientOnlyMenuLinks(page = {}) {
  const raw = new Set((page.static?.links || page.static?.internalLinks || []).map((link) => navKey(link?.href)));
  return menuLinks(page).filter((key) => !raw.has(key));
}

/** @param {{ pages?: AuditPage[], rules?: import("./site-audit-rules.js").RobotsRules | null, knownUrls?: string[] }} [context] */
export function navFindings({ pages = [], rules = null, knownUrls = [] } = {}) {
  const home = homePage(pages);
  if (!home) return [];
  const menu = menuLinks(home);
  if (!menu.length) return [];
  /** @type {import("./audit/types").AuditFinding[]} */
  const findings = [];

  const staticWords = Number(home.static?.wordCount || 0);
  if (home.static && staticWords >= NAV_LIMITS.minStaticWords) {
    const missing = clientOnlyMenuLinks(home);
    if (missing.length >= NAV_LIMITS.minMissing && missing.length / menu.length >= NAV_LIMITS.minMissingShare) {
      findings.push({
        type: "issue",
        severity: "warning",
        title: "Menu links need JavaScript",
        why: "Most AI crawlers and Google's first pass read the server HTML only. Menu links that appear after JavaScript runs (hover menus, mega menus, mobile menus mounted on click) don't pass authority to the pages that matter most.",
        evidence: `${missing.length} of ${menu.length} menu ${forCount(menu.length, "link", "links")} on ${pathOf(navKey(home.url)) || "the homepage"} ${forCount(missing.length, "is", "are")} missing from the server HTML: ${examples(missing.map(pathOf))}.`,
        fix: "Render every menu item as a real <a href> in the server HTML, including dropdown and mega-menu items. Hide closed menus with CSS, not by unmounting them, and don't swap the desktop menu out on mobile with JavaScript.",
        snippet: `curl -s ${home.rendered?.finalUrl || home.url} | grep -o 'href="${missing[0] ? pathOf(missing[0]) : "/"}"'`,
        source: DOCS,
        acceptance: "Every menu link the browser shows is also in the HTML that curl returns.",
        effort: "30-90 min",
        workType: "technical"
      });
    }
  }

  /** @type {Map<string, AuditPage>} */
  const crawled = new Map();
  for (const page of pages) {
    for (const value of [page.url, page.finalUrl, page.rendered?.finalUrl]) {
      const key = navKey(value);
      if (key && !crawled.has(key)) crawled.set(key, page);
    }
  }

  const noindexed = menu.filter((key) => {
    const target = crawled.get(key);
    if (!target || ACCOUNT_PATH.test(pathOf(key)) || isPrivateSignInPage(target)) return false;
    return indexabilityOf(target, rules).reasons.some((reason) => reason.code === "noindex");
  });
  if (noindexed.length) {
    findings.push({
      type: "issue",
      severity: "notice",
      title: "Menu links to pages kept out of search",
      why: "Search engines read the main menu as a summary of what the site is about. Menu slots spent on noindex pages dilute that and pass authority to pages that can't rank.",
      evidence: `${noindexed.length} menu link${noindexed.length === 1 ? "" : "s"} point${noindexed.length === 1 ? "s" : ""} to noindex pages: ${examples(noindexed.map(pathOf))}.`,
      fix: "Replace these menu items with pages you want to rank (product, features, pricing, key tools), or move them to the footer. If a page should rank, remove its noindex.",
      source: DOCS,
      confidence: "needs-review",
      acceptance: "The main menu links only to pages that can be indexed, apart from sign-in and cart links.",
      effort: "15-30 min",
      workType: "technical"
    });
  }

  const landedPath = pathOf(navKey(home.rendered?.finalUrl || home.finalUrl || home.url));
  const homeIsRoot = pathOf(navKey(home.url)) === "/" || landedPath === "/";
  const locale = homeIsRoot ? LOCALE_HOME.exec(landedPath)?.[1]?.toLowerCase() || "" : "";
  const isPricingPath = (path = "") =>
    PRICING_PATH.test(path) ||
    (locale && path.startsWith(`/${locale}/`) && PRICING_PATH.test(path.slice(locale.length + 1)));
  if (homeIsRoot && menu.length >= NAV_LIMITS.minMenuLinks) {
    const menuSet = new Set(menu);
    const crawledPricing = [...new Set(crawled.values())].find((page) => {
      const key = navKey(page.rendered?.finalUrl || page.url);
      return isPricingPath(pathOf(key)) && !menuSet.has(key) && indexabilityOf(page, rules).indexable;
    });
    const listedPricing = knownUrls
      .map(navKey)
      .find(
        (key) =>
          key &&
          sameOrigin(key, home.rendered?.finalUrl || home.url) &&
          isPricingPath(pathOf(key)) &&
          !menuSet.has(key) &&
          rules?.isAllowed?.(key, "Googlebot") !== false
      );
    const pricingKey = crawledPricing ? navKey(crawledPricing.rendered?.finalUrl || crawledPricing.url) : listedPricing;
    if (pricingKey) {
      const path = pathOf(pricingKey);
      findings.push({
        type: "issue",
        severity: "notice",
        title: "Pricing page is missing from the main menu",
        why: "Pages linked from the main menu are one click from every page, so they collect the most internal authority. Buyers and AI answers look for the price first, and a pricing page buried in the footer ranks below it.",
        evidence: `${path} exists and can be indexed, but none of the ${menu.length} main menu ${forCount(menu.length, "link", "links")} on the homepage ${forCount(menu.length, "points", "point")} to it.`,
        fix: `Add ${path} to the main menu with plain link text such as "Pricing".`,
        source: DOCS,
        confidence: "needs-review",
        acceptance: `The homepage's main menu links to ${path} in the server HTML.`,
        effort: "5-15 min",
        workType: "technical"
      });
    }
  }
  return findings;
}
