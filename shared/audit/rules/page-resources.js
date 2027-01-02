import { resourceWaterfallFindings } from "../../resource-waterfall.js";
import { DOCS, PERFORMANCE_LIMITS, RESOURCE_LIMITS } from "../limits.js";
import {
  crawlKey,
  formatResourceEvidence,
  formatResourceUrl,
  isBrokenResource,
  isThrottledResource,
  performanceOpportunityEvidence
} from "../page-helpers.js";
import { forCount } from "../../for-count.js";

/** @typedef {import("../types").ResourceCheck} ResourceCheck */
/** @typedef {{ value: number, display?: string }} LabMetric */
/** @typedef {object} PerformanceResult
 * @property {string} [status]
 * @property {number | null} [performanceScore]
 * @property {string} [category]
 * @property {{ originFallback?: boolean, metrics?: Record<string, { percentile: number } | null | undefined> }} [fieldData]
 * @property {Record<string, LabMetric | null | undefined>} [labMetrics]
 * @property {(import("../types").PageSpeedOpportunity & { id?: string, savingsMs: number, savingsBytes: number })[]} [opportunities]
 */

/** @type {{ key: string, warn: number, poor: number, title: string, why: string, evidence: (metric: LabMetric) => string, fix: string }[]} */
const LAB_VITALS = [
  {
    key: "largestContentfulPaint",
    warn: PERFORMANCE_LIMITS.lcpNeedsImprovementMs,
    poor: PERFORMANCE_LIMITS.lcpPoorMs,
    title: "Slow Largest Contentful Paint",
    why: "LCP is when the biggest thing on screen, usually the hero image or headline, finishes loading. Here it takes too long.",
    evidence: (metric) => `PageSpeed lab LCP is ${metric.display || `${Math.round(metric.value)}ms`}.`,
    fix: "Compress and resize the hero image, preload it, and defer scripts and styles the first view doesn't need."
  },
  {
    key: "totalBlockingTime",
    warn: PERFORMANCE_LIMITS.tbtNeedsImprovementMs,
    poor: PERFORMANCE_LIMITS.tbtPoorMs,
    title: "High Total Blocking Time",
    why: "JavaScript keeps the page busy, so taps and clicks respond late.",
    evidence: (metric) => `PageSpeed lab TBT is ${metric.display || `${Math.round(metric.value)}ms`}.`,
    fix: "Remove scripts you don't use, defer the rest, and cut third-party widgets you can live without."
  },
  {
    key: "cumulativeLayoutShift",
    warn: PERFORMANCE_LIMITS.clsNeedsImprovement,
    poor: PERFORMANCE_LIMITS.clsPoor,
    title: "Layout shift risk",
    why: "Content jumps around while the page loads, so visitors tap the wrong thing.",
    evidence: (metric) => `PageSpeed lab CLS is ${metric.display || metric.value.toFixed(2)}.`,
    fix: "Set width and height on images, ads and embeds so the space is held before they load."
  }
];

/** @param {(finding: import("../types").AuditFinding) => void} add
 * @param {PerformanceResult | null | undefined} performance
 * @param {string} label */
function addPerformanceFindings(add, performance = {}, label) {
  if (!performance || performance.status === "skipped" || performance.status === "unavailable") return;
  /** @param {{ severity: string, title: string, why: string, evidence: string, fix: string }} finding */
  const addPerformance = (finding) =>
    add({ type: "performance", ...finding, source: DOCS.coreWebVitals, confidence: "needs-review" });
  if (
    Number.isFinite(performance.performanceScore) &&
    Number(performance.performanceScore) < PERFORMANCE_LIMITS.needsImprovementScore
  ) {
    addPerformance({
      severity: Number(performance.performanceScore) < PERFORMANCE_LIMITS.poorScore ? "critical" : "warning",
      title: `Low mobile PageSpeed performance on ${label}`,
      why: "Slow pages lose visitors, and Google uses page experience as one ranking signal.",
      evidence: `Mobile PageSpeed performance score is ${performance.performanceScore}/100 (${performance.category || "unknown"}).`,
      fix: "Work through the PageSpeed items in this report, then rerun until the mobile score is 75 or higher."
    });
  }

  /** @type {string[]} */
  const failing = [];
  let poor = false;
  for (const [key, name, good, bad, unit] of /** @type {[string, string, number, number, string][]} */ ([
    ["largestContentfulPaint", "LCP", 2500, 4000, "ms"],
    ["interactionToNextPaint", "INP", 200, 500, "ms"],
    ["cumulativeLayoutShift", "CLS", 0.1, 0.25, "ratio"]
  ])) {
    const metric = performance.fieldData?.metrics?.[key];
    if (!metric || !Number.isFinite(metric.percentile) || metric.percentile <= good) continue;
    if (metric.percentile > bad) poor = true;
    const shown = unit === "ratio" ? metric.percentile.toFixed(2) : `${Math.round(metric.percentile)}ms`;
    failing.push(`${name} ${shown} (good is ${unit === "ratio" ? good : `${good}ms`} or less)`);
  }
  if (failing.length) {
    add({
      type: "performance",
      severity: poor ? "critical" : "warning",
      title: `Core Web Vitals fail for real visitors on ${label}`,
      why: "Google judges page experience on real Chrome users at the 75th percentile, not on lab tests. These numbers are what Google sees.",
      evidence: `Chrome UX Report${performance.fieldData?.originFallback ? " (whole-site data, this page has too few visits of its own)" : ""}: ${failing.join("; ")}.`,
      fix: "Fix the slowest metric first: LCP by speeding up the hero image and server response, INP by breaking up long JavaScript tasks, CLS by reserving space for images, ads and embeds.",
      acceptance:
        "PageSpeed Insights shows Core Web Vitals assessment: Passed for real users (this takes up to 28 days of new data).",
      source: DOCS.coreWebVitals,
      confidence: "verified"
    });
  }

  for (const vital of LAB_VITALS) {
    const metric = performance.labMetrics?.[vital.key];
    if (!metric || !(metric.value > vital.warn)) continue;
    addPerformance({
      severity: metric.value > vital.poor ? "critical" : "warning",
      title: `${vital.title} on ${label}`,
      why: vital.why,
      evidence: vital.evidence(metric),
      fix: vital.fix
    });
  }

  for (const opportunity of performance.opportunities || []) {
    addPerformance({
      severity: opportunity.savingsMs > 1000 || opportunity.savingsBytes > 250_000 ? "warning" : "notice",
      title: `${opportunity.title} on ${label}`,
      why: "Google PageSpeed measured this as slowing the page down.",
      evidence: performanceOpportunityEvidence(opportunity),
      fix: performanceOpportunityFix(opportunity)
    });
  }
}

/** @type {[RegExp, string][]} */
const PERFORMANCE_FIXES = [
  [
    /render-blocking/,
    "Inline the CSS the first view needs, and defer other CSS and JavaScript so they don't block the page from showing."
  ],
  [
    /unused-javascript/,
    "Delete scripts you don't use, split the bundle by page, and defer code the first view doesn't need."
  ],
  [/unused-css/, "Remove unused CSS and load only the styles this page needs."],
  [
    /legacy-javascript/,
    "Stop shipping polyfills and transpiled code that current browsers don't need: target modern browsers in your build."
  ],
  [
    /duplicated-javascript/,
    "Load each library once: dedupe packages in your bundle and drop second copies added by plugins."
  ],
  [
    /third-part/,
    "Remove third-party scripts you can live without, and load the rest after the page shows (async, defer or on interaction)."
  ],
  [/font-display/, "Add font-display: swap (or optional) to every @font-face so text shows while fonts load."],
  [
    /cache/,
    "Serve static files (images, CSS, JavaScript, fonts) with a long Cache-Control max-age and versioned file names."
  ],
  [
    /cls-culprits|layout-shift/,
    "Give images, embeds and ads a fixed width and height, and don't insert content above what's already on screen."
  ],
  [
    /network-dependency|critical-request|preconnect/,
    "Shorten chains of requests that wait on each other: preload what the first view needs and preconnect to key origins."
  ],
  [/dom-size/, "Cut the number of elements on the page: remove hidden duplicate menus and render long lists in pages."],
  [
    /forced-reflow/,
    "Stop scripts reading layout (offsetHeight, getBoundingClientRect) right after changing styles; batch reads before writes."
  ],
  [
    /viewport/,
    'Add <meta name="viewport" content="width=device-width, initial-scale=1"> so taps respond without delay on phones.'
  ],
  [
    /lcp-discovery|prioritize-lcp|lcp-lazy/,
    'Put the main image in the HTML with fetchpriority="high", and don\'t lazy-load it.'
  ],
  [
    /document-latency|server-response|redirects|text-compression/,
    "Speed up the first HTML response: cache pages at a CDN, remove redirects, and compress HTML with Brotli or gzip."
  ],
  [
    /image|offscreen/,
    "Resize images to their on-screen size, compress them, use WebP or AVIF, and lazy-load images below the fold."
  ],
  [
    /total-byte-weight/,
    "Compress files, remove unused code, and drop heavy third-party scripts to cut the page's total download size."
  ],
  [
    /lcp|largest-contentful-paint/,
    "Preload and compress the largest element on screen, and make sure it is in the HTML rather than added later by JavaScript."
  ]
];

/** @param {{ id?: string }} opportunity */
function performanceOpportunityFix(opportunity) {
  const id = opportunity.id || "";
  return (
    PERFORMANCE_FIXES.find(([pattern]) => pattern.test(id))?.[1] ||
    "Read the PageSpeed detail for this item and make the smallest change that removes the slowdown."
  );
}

const SESSION_PATH =
  /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:log-?out|sign-?out|log-?in|sign-?in|account|my-account|cart|checkout|wp-admin|admin|wp-login\.php|register|sign-?up)(?:\/|$|\.|\?)/i;

/** @param {string} [value] */
export function isSessionPath(value = "") {
  try {
    return SESSION_PATH.test(new URL(value).pathname);
  } catch {
    return false;
  }
}

/** @param {string} from
 * @param {string | undefined} to */
export function redirectsToHomepage(from, to) {
  try {
    const source = new URL(from);
    const target = new URL(String(to));
    if (target.pathname !== "/" || target.search || source.origin !== target.origin) return false;
    const path = source.pathname.replace(/\/+$/, "").toLowerCase();
    if (!path || /^\/[a-z]{2}(?:-[a-z]{2})?$/.test(path)) return false;
    return !/^\/(?:home|index\.(?:html?|php)|log-?out|sign-?out|log-?in|sign-?in|account|my-account|cart|checkout|wp-admin|admin)(?:\/|$)/.test(
      path
    );
  } catch {
    return false;
  }
}

/** @param {import("../types").RedirectStep[]} [chain] */
function formatRedirectChain(chain = []) {
  if (!chain.length) return "No redirect chain recorded.";
  return chain
    .slice(0, 6)
    .map((step) => `${step.status}: ${formatResourceUrl(step.from)} -> ${formatResourceUrl(step.to)}`)
    .join("; ");
}

/** @param {string} value
 * @param {string} origin */
function sameOriginUrl(value, origin) {
  try {
    return new URL(value).origin === origin;
  } catch {
    return false;
  }
}

/** @description One page's resource findings: performance and the resource waterfall, then broken and redirected links, broken and oversized images, mixed content and redirect chains. They come right after the page's sign-in check, in this order.
 * @param {object} context the page, its rendered facts and label, the site-wide link facts, the performance results, and the page's add() and issue()
 * @param {(finding: import("../types").AuditFinding) => void} context.add
 * @param {ResourceCheck[]} context.externalChecks
 * @param {number} context.externalNoAnswer
 * @param {boolean} context.externalUnreachable
 * @param {URL} context.finalUrlObject
 * @param {(check: ResourceCheck) => boolean} context.isBrokenInternal
 * @param {import("../types").AddIssue} context.issue
 * @param {string} context.label
 * @param {import("../types").CrawledPage} context.page
 * @param {Map<string, PerformanceResult>} context.pagePerformance
 * @param {import("../types").AuditPage[]} context.pages
 * @param {PerformanceResult | null | undefined} context.performance
 * @param {(check: ResourceCheck) => boolean} context.refusedByBotWall
 * @param {import("../types").RenderedPageFacts} context.rendered
 * @param {Set<string>} context.sitewideBrokenUrls */
export function pageResourceFindings({
  add,
  externalChecks,
  externalNoAnswer,
  externalUnreachable,
  finalUrlObject,
  isBrokenInternal,
  issue,
  label,
  page,
  pagePerformance,
  pages,
  performance,
  refusedByBotWall,
  rendered,
  sitewideBrokenUrls
}) {
  const { linkChecks, imageChecks } = page;
  const brokenInternalLinks = linkChecks.filter(
    (check) => isBrokenInternal(check) && !sitewideBrokenUrls.has(check.url)
  );
  const brokenExternalLinks = linkChecks.filter(
    (check) => check.kind === "external" && isBrokenResource(check) && !(externalUnreachable && !check.status)
  );
  if (externalUnreachable && page === pages[0])
    add({
      type: "guard",
      severity: "good",
      title: "False positive guarded: external links could not be reached from the audit's network",
      why: "Nearly every link to another site failed before any answer came back, which points at the network the audit ran from rather than at the linked sites. Reporting them as broken would be a false alarm.",
      evidence: `${externalNoAnswer} of ${externalChecks.length} external ${forCount(externalChecks.length, "link", "links")} returned no HTTP status at all.`,
      fix: "Nothing to fix on the site. Rerun the audit to check external links again.",
      source: DOCS.linkBestPractices
    });
  const redirectedInternalLinks = linkChecks.filter(
    (check) =>
      check.kind === "internal" &&
      !isBrokenResource(check) &&
      !isThrottledResource(check) &&
      check.redirected &&
      !isSessionPath(check.url)
  );
  const shownInBrowser = new Set(
    (rendered.images || []).filter((image) => Number(image.naturalWidth) > 0).map((image) => image.src)
  );
  const brokenImages = imageChecks.filter(
    (check) =>
      isBrokenResource(check) &&
      !(refusedByBotWall(check) && sameOriginUrl(check.url, finalUrlObject.origin)) &&
      !(!check.status && shownInBrowser.has(check.url))
  );
  const oversizedImages = imageChecks.filter(
    (check) => !isBrokenResource(check) && Number(check.contentLength) > RESOURCE_LIMITS.largeImageBytes
  );
  const nonHttpsResources = /** @type {{ href?: string, src?: string }[]} */ ([
    ...(rendered.links || []).filter((link) =>
      sameOriginUrl(String(link.href || "").replace(/^http:/, "https:"), finalUrlObject.origin)
    ),
    ...(rendered.images || [])
  ]).filter(
    (resource) => finalUrlObject.protocol === "https:" && (resource.href || resource.src || "").startsWith("http:")
  );
  if (page === pages[0]) {
    addPerformanceFindings(add, performance, label);
  } else if (pagePerformance.has(page.url)) {
    addPerformanceFindings(add, pagePerformance.get(page.url), label);
  }

  for (const finding of resourceWaterfallFindings(page.resourceWaterfall, label, DOCS.coreWebVitals)) add(finding);

  if (brokenInternalLinks.length)
    issue(
      "critical",
      "Broken internal links",
      "Visitors who click these links land on an error page, and search engines hit a dead end.",
      formatResourceEvidence(brokenInternalLinks),
      "Point each link at a page that loads, bring the missing page back, or delete the link.",
      { source: DOCS.linkBestPractices }
    );

  if (brokenExternalLinks.length)
    issue(
      "warning",
      "Broken external links",
      "Links to other sites that error out make the page look neglected.",
      formatResourceEvidence(brokenExternalLinks),
      "Swap each broken link for a working source, or remove it.",
      { source: DOCS.linkBestPractices, confidence: "needs-review" }
    );

  if (redirectedInternalLinks.length)
    issue(
      "notice",
      "Redirecting internal links",
      "Each of these links goes through a redirect before reaching the page. Linking to the final canonical URL saves a hop for visitors and crawlers.",
      formatResourceEvidence(redirectedInternalLinks),
      "Change each link to the URL it ends up at."
    );

  const homeRedirects = redirectedInternalLinks.filter((check) => redirectsToHomepage(check.url, check.finalUrl));
  if (homeRedirects.length)
    issue(
      "warning",
      "Links go to old pages that redirect to the homepage",
      "Google treats a removed page that redirects to the homepage as a soft 404: the old page's links and rankings are dropped instead of passed on, and visitors land somewhere they didn't ask for.",
      formatResourceEvidence(homeRedirects),
      "Redirect each old URL to the closest matching page, or let it return 404 or 410 if nothing replaces it. Then update these links to point at the right page.",
      { source: "https://developers.google.com/search/docs/crawling-indexing/http-network-errors#soft-404-errors" }
    );

  const temporaryRedirects = redirectedInternalLinks.filter((check) =>
    (check.redirectChain || []).some((step) => [302, 307].includes(Number(step.status)))
  );
  if (temporaryRedirects.length)
    issue(
      "notice",
      "Internal links go through temporary redirects",
      "A 302 or 307 tells search engines the move is temporary, so they may keep the old URL in results and hold back its link value from the new one.",
      formatResourceEvidence(temporaryRedirects),
      "If the move is permanent, change the redirect to a 301 or 308, and link straight to the final URL."
    );

  if (brokenImages.length)
    issue(
      "warning",
      "Broken images",
      "Visitors see an empty box, and the image can't show up in image search or share previews.",
      formatResourceEvidence(brokenImages),
      "Upload the missing files again, point the tags at images that exist, or remove the tags."
    );

  if (oversizedImages.length)
    issue(
      "notice",
      "Large image files",
      "Big image files make the page load slower, most of all on phones.",
      formatResourceEvidence(oversizedImages),
      "Resize each image to the size it shows on screen, compress it, and save it as WebP or AVIF.",
      { source: DOCS.coreWebVitals, confidence: "needs-review" }
    );

  if (nonHttpsResources.length)
    issue(
      "warning",
      "Non-HTTPS resources",
      "Browsers block or warn about http:// files on an https:// page, so parts of the page may break.",
      `${nonHttpsResources.length} rendered ${forCount(nonHttpsResources.length, "resource uses", "resources use")} http://, including ${formatResourceUrl(nonHttpsResources[0].href || nonHttpsResources[0].src)}.`,
      "Change every http:// link, script, image and canonical URL on the page to https://."
    );

  if (
    !page.clientRedirect &&
    (page.redirected || crawlKey(rendered.finalUrl || page.finalUrl || page.url) !== crawlKey(page.url))
  )
    issue(
      "notice",
      "URL redirects before rendering",
      "This URL redirects. That is fine, but your links, canonical and sitemap should use the final URL.",
      `Requested ${page.url}; final URL ${rendered.finalUrl || page.finalUrl}.`,
      "Use the final URL in the canonical tag, internal links and sitemap.",
      { confidence: "needs-review" }
    );

  if (Number(page.redirectChain?.length) > 1)
    issue(
      "warning",
      "Long redirect chain before rendering",
      "Each extra redirect adds a round trip before the page starts loading.",
      formatRedirectChain(page.redirectChain),
      "Make the first URL redirect straight to the final canonical URL in one step."
    );
}
