/** @typedef {{ canonical?: string, openGraph?: { url?: string }, title?: string, h1s?: string[], wordCount?: number, bodyText?: string }} PageView */
/** @typedef {{ hashRoutes?: string[], speculation?: boolean }} TechnicalFacts */
/** @typedef {PageView & { hygiene?: { technical?: TechnicalFacts } }} StaticView */
/** @typedef {{ url?: string, finalUrl?: string, isHtml?: boolean, status?: number, renderMode?: string, headers?: Record<string, string>, indexability?: { indexable?: boolean }, static?: StaticView, rendered?: PageView & { finalUrl?: string } }} FrameworkPage */
/** @typedef {{ target: string, kind: "http" | "preview" | "other" }} CrossHostHit */

const LIST = 5;
const PREVIEW_HOST =
  /(?:\.vercel\.app|\.netlify\.app|\.pages\.dev|\.workers\.dev|\.webflow\.io|\.herokuapp\.com|\.onrender\.com|\.fly\.dev|\.github\.io|\.wpengine\.com|\.wpenginepowered\.com|\.kinsta\.cloud|\.myshopify\.com|\.ngrok(?:-free)?\.app|\.ngrok\.io)$|^(?:localhost|127\.0\.0\.1|0\.0\.0\.0)$|^(?:staging|stage|dev|test|preview|uat|qa)[.-]/i;
const NOT_FOUND_TITLE =
  /(?:^|[|–—:·-]\s*)(?:(?:error\s*)?404(?:\s*(?:error|-\s*page not found|page not found|not found))?|page not found|not found|oops!?|page (?:does not|doesn['’]t) exist|this page (?:is no longer|isn['’]t) available|product (?:not found|unavailable)|seite nicht gefunden|página no encontrada|page introuvable|pagina non trovata|pagina niet gevonden)[.!]?\s*(?:[|–—:·-]|$)/i;
const EMPTY_LISTING =
  /\b(?:no (?:results|products|posts|items|jobs|listings) (?:were )?found|0 results|we couldn['’]t find (?:anything|any results)|this (?:product|item|page) is no longer available|sorry, (?:this|the) page)\b/i;
const PRIVATE_PATH =
  /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:cart|basket|bag|checkout|checkouts|my-account|wp-login\.php|order-received|order-confirmation|thank-you|thankyou|thanks)(?:\/|$|\.)/i;

/** @param {string[]} items */
const listed = (items) => {
  const unique = [...new Set(items)];
  const shown = unique.slice(0, LIST).join(", ");
  return unique.length > LIST ? `${shown} and ${unique.length - LIST} more` : shown;
};

/** @param {string} url */
const pathOf = (url) => {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}` || "/";
  } catch {
    return String(url || "");
  }
};

/** @param {string} url */
const hostOf = (url) => {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
};

/** @param {string} host */
const bareHost = (host) => host.replace(/^www\./, "");

/** @param {"critical" | "warning" | "notice"} severity
 * @param {string} title
 * @param {string} why
 * @param {string} evidence
 * @param {string} fix
 * @param {Record<string, unknown>} [extra]
 */
function finding(severity, title, why, evidence, fix, extra = {}) {
  return { type: "issue", severity, title, why, evidence, fix, confidence: "verified", effort: "15-45 min", ...extra };
}

/** @param {unknown[]} [anchors]
 * @param {string} [base]
 * @returns {string[]}
 */
export function hashRoutesIn(anchors = [], base = "") {
  let origin;
  try {
    origin = new URL(base).origin;
  } catch {
    return [];
  }
  const routes = new Set();
  for (const href of anchors) {
    if (routes.size >= 10) break;
    const value = String(href || "").trim();
    if (!value.includes("#")) continue;
    let url;
    try {
      url = new URL(value, base);
    } catch {
      continue;
    }
    if (url.origin !== origin) continue;
    if (/^#!?\/[^/]/.test(url.hash) || /^#!./.test(url.hash)) routes.add(url.hash);
  }
  return [...routes];
}

export const hasSpeculationRules = (html = "") =>
  /<script\b[^>]*type\s*=\s*["']?speculationrules/i.test(html) ||
  /instant\.page|quicklink(?:\.umd)?(?:\.min)?\.js|data-instant-intensity|Speculation-Rules:|__NEXT_DATA__|\/_next\/static\/|__NUXT__|window\.__NUXT|___gatsby|data-sveltekit-preload|data-astro-prefetch/i.test(
    html
  );

/** @param {string} pageUrl
 * @param {string} target
 * @returns {CrossHostHit | null}
 */
function crossHostTarget(pageUrl, target) {
  const pageHost = hostOf(pageUrl);
  const targetHost = hostOf(target);
  if (!pageHost || !targetHost) return null;
  if (targetHost === pageHost) {
    if (/^http:/i.test(target) && /^https:/i.test(pageUrl)) return { target, kind: "http" };
    return null;
  }
  if (bareHost(targetHost) === bareHost(pageHost)) return null;
  return { target, kind: PREVIEW_HOST.test(targetHost) ? "preview" : "other" };
}

/** @param {{ pages?: FrameworkPage[] }} [input] */
export function frameworkFindings({ pages = [] } = {}) {
  const findings = [];
  const html = pages.filter((page) => page.isHtml !== false && page.static);
  /** @param {FrameworkPage} page */
  const urlOf = (page) => page.rendered?.finalUrl || page.finalUrl || page.url || "";
  /** @param {FrameworkPage} page */
  const label = (page) => pathOf(urlOf(page));
  /** @param {FrameworkPage} page
   * @returns {TechnicalFacts}
   */
  const facts = (page) => page.static?.hygiene?.technical || {};
  /** @param {FrameworkPage} page
   * @returns {PageView}
   */
  const view = (page) => (page.rendered && page.renderMode !== "raw" ? page.rendered : page.static) || {};
  /** @param {FrameworkPage} page */
  const indexable = (page) => page.indexability?.indexable !== false;

  const hashRoutes = [...new Set(html.flatMap((page) => facts(page).hashRoutes || []))];
  if (hashRoutes.length >= 3)
    findings.push(
      finding(
        "warning",
        "Pages use #/ URLs that Google can't index",
        "Google ignores everything after # in a URL, so every #/ or #! route counts as the homepage. Those views can't rank, be linked to from results or show in AI answers.",
        `${hashRoutes.length} hash routes linked, such as ${listed(hashRoutes)}.`,
        "Switch the router to history mode (real paths like /pricing instead of /#/pricing), have the server return the app for those paths, and redirect the old #/ links in the app.",
        {
          effort: "1-3 hours",
          source: "https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics"
        }
      )
    );

  const crossHost = [];
  for (const page of html) {
    if (!indexable(page)) continue;
    const facts = view(page);
    for (const [field, value] of [
      ["canonical", facts.canonical],
      ["og:url", facts.openGraph?.url]
    ]) {
      if (!value) continue;
      const hit = crossHostTarget(urlOf(page), value);
      if (hit) crossHost.push({ page, field, ...hit });
    }
  }
  const risky = crossHost.filter((item) => item.kind !== "other");
  if (risky.length)
    findings.push(
      finding(
        "critical",
        "Canonical points at a preview, staging or http address",
        "Google follows canonicals across hosts. A canonical on a preview, staging, localhost or http address tells Google to index that copy instead of your live page, so the live page can drop out of results.",
        `${listed(risky.map((item) => `${label(item.page)} ${item.field} → ${item.target}`))}.`,
        "Build canonical and og:url from your live https domain. In Next.js set metadataBase (or NEXT_PUBLIC_SITE_URL) in production; in other frameworks set the site URL setting the SEO plugin or head template reads.",
        {
          effort: "15-45 min",
          source: "https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls"
        }
      )
    );
  const other = crossHost.filter((item) => item.kind === "other" && item.field === "canonical");
  if (other.length)
    findings.push(
      finding(
        "notice",
        "Canonical points at a different domain",
        "A canonical on another domain hands this page's ranking to that domain. That is right for syndicated copies, and wrong when it is an old domain or a copied template.",
        `${listed(other.map((item) => `${label(item.page)} → ${item.target}`))}.`,
        "If this domain should rank, point the canonical at this page's own URL. Keep the cross-domain canonical only when the other site has the original.",
        {
          effort: "5-15 min",
          source: "https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls"
        }
      )
    );

  const soft = html.filter((page) => {
    if (!indexable(page) || (page.status && (page.status < 200 || page.status >= 300))) return false;
    if (pathOf(urlOf(page)) === "/") return false;
    const facts = view(page);
    if ([facts.title, (facts.h1s || [])[0]].some((text) => text && NOT_FOUND_TITLE.test(String(text).trim())))
      return true;
    return (facts.wordCount || 0) < 250 && EMPTY_LISTING.test(String(facts.bodyText || "").slice(0, 3000));
  });
  if (soft.length)
    findings.push(
      finding(
        "warning",
        'Pages say "not found" or "no results" but return 200',
        "These pages tell visitors there is nothing here, but answer HTTP 200. Google treats them as soft 404s: it keeps crawling them and can count the site as thin.",
        `${listed(soft.map(label))}.`,
        "Return 404 or 410 for pages that no longer exist, redirect them to a real replacement, or add noindex to empty search and filter results. If a listing is only empty for now, show related items instead.",
        { source: "https://developers.google.com/search/docs/crawling-indexing/http-network-errors#soft-404-errors" }
      )
    );

  const privatePages = html.filter((page) => indexable(page) && PRIVATE_PATH.test(pathOf(urlOf(page))));
  if (privatePages.length)
    findings.push(
      finding(
        "warning",
        "Cart, checkout, account or thank-you pages can be indexed",
        "These pages hold nothing a searcher wants and can't rank, but they use crawl budget. Indexed thank-you pages also get visits from search that count as false conversions.",
        `${listed(privatePages.map(label))}.`,
        'Add <meta name="robots" content="noindex"> to these templates and leave them out of the sitemap. WooCommerce SEO plugins and Shopify do this by default; custom and headless stores need it set.',
        { effort: "5-15 min", source: "https://developers.google.com/search/docs/crawling-indexing/block-indexing" }
      )
    );

  const home = html.find((page) => pathOf(urlOf(page)) === "/") || html[0];
  const headerRules = Object.keys(home?.headers || {}).some((name) => name.toLowerCase() === "speculation-rules");
  if (home && html.length >= 3 && facts(home).speculation === false && !headerRules)
    findings.push(
      finding(
        "notice",
        "Pages don't preload on hover",
        "Speculation rules let Chrome start loading the next page when a visitor hovers or taps a link, so most clicks open instantly. WordPress 6.8 and Shopify add them by default; other stacks need one script tag.",
        `${label(home)} has no speculationrules script or instant-page library.`,
        'Add <script type="speculationrules">{"prefetch":[{"where":{"href_matches":"/*"},"eagerness":"moderate"}]}</script> to your layout, and exclude cart, logout and other links that change state.',
        {
          effort: "5-15 min",
          source: "https://developer.chrome.com/docs/web-platform/prerender-pages"
        }
      )
    );

  return findings;
}
