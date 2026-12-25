import { isPrivateSignInPage } from "../../nav-rules.js";
import { DOCS } from "../limits.js";
import { pathLabel } from "../page-helpers.js";
import { crawlerAccessFindings } from "./crawler-access.js";
import { pageSecurityFindings } from "./page-security.js";
import { pageIndexingFindings } from "./page-indexing.js";
import { pageBasicsFindings } from "./page-basics.js";
import { pageSignalFindings } from "./page-signals.js";
import { pageRenderingFindings } from "./page-rendering.js";
import { pageDeliveryFindings } from "./page-delivery.js";
import { pageResourceFindings } from "./page-resources.js";
import { siteLinkFacts, siteLinkFindings } from "./site-links.js";

/** @typedef {Parameters<typeof crawlerAccessFindings>[0]} CrawlerAccessContext */

/** @param {import("../types").AuditPage[]} pages @param {string} startUrl @returns {(url: string, title: string) => { url: string, homeTitle: string, sharedTitle: boolean }} the site facts an H1 suggestion needs to tell the page topic from the site name */
export function siteHeadingContext(pages = [], startUrl = "") {
  const counts = new Map();
  let homeTitle = "";
  for (const page of pages) {
    const title = String(page?.rendered?.title || page?.title || "")
      .replace(/\s+/g, " ")
      .trim();
    if (!title) continue;
    counts.set(title, (counts.get(title) || 0) + 1);
    try {
      if (!homeTitle && new URL(String(page.url)).pathname === "/") homeTitle = title;
    } catch {
      continue;
    }
  }
  if (!homeTitle && startUrl) {
    const start = pages.find((page) => page?.url === startUrl);
    homeTitle = String(start?.rendered?.title || start?.title || "").trim();
  }
  return (url, title) => {
    const key = String(title || "")
      .replace(/\s+/g, " ")
      .trim();
    return { url, homeTitle, sharedTitle: Boolean(key) && (counts.get(key) || 0) > 1 };
  };
}

/** @description Every finding for a crawled site: the site-wide link checks, then each page's checks in a fixed order, then crawler access.
 * @param {object} input
 * @param {import("../types").CrawledPage[]} input.pages
 * @param {string} input.startUrl
 * @param {CrawlerAccessContext["robots"]} input.robots
 * @param {CrawlerAccessContext["sitemap"]} input.sitemap
 * @param {import("./page-resources.js").PerformanceResult | null | undefined} input.performance
 * @param {import("../types").ResourceCheck[]} input.declaredImages
 * @param {Map<string, import("./page-resources.js").PerformanceResult>} input.pagePerformance
 * @param {CrawlerAccessContext["notFoundProbe"]} input.notFoundProbe
 * @param {string} input.notFoundProbeUrl
 * @param {number} [input.currentYear]
 * @param {number} [input.now]
 * @param {unknown} [input.siteHome] */
export function buildFindings({
  pages,
  startUrl,
  robots,
  sitemap,
  performance,
  declaredImages,
  pagePerformance,
  notFoundProbe,
  notFoundProbeUrl,
  currentYear,
  now = Date.now(),
  siteHome = null
}) {
  /** @type {import("../types").AuditFinding[]} */
  const findings = [];
  /** @type {import("../types").CrawledPage | null} */
  let activePage = null;
  /** @param {import("../types").AuditFinding} finding */
  const add = (finding) => {
    const pageFields = activePage
      ? {
          pageUrl: activePage.url,
          finalUrl: activePage.finalUrl || activePage.rendered?.finalUrl || activePage.url,
          pageLabel: pathLabel(activePage.url, startUrl)
        }
      : {};
    findings.push({
      id: `${finding.type}-${findings.length + 1}`,
      confidence: finding.confidence || "verified",
      ...pageFields,
      ...finding
    });
  };

  const linkFacts = siteLinkFacts(pages);
  const { refusedByBotWall, externalChecks, externalNoAnswer, externalUnreachable, isBrokenInternal } = linkFacts;
  const sitewideBrokenUrls = siteLinkFindings({ pages, startUrl }, linkFacts, add);
  const headingContext = siteHeadingContext(pages, startUrl);
  for (const page of pages) {
    activePage = page;
    const rendered = page.rendered;
    const staticFacts = page.static;
    const label = pathLabel(page.url, startUrl);
    if (isPrivateSignInPage(page)) {
      add({
        type: "guard",
        severity: "good",
        title: `False positive guarded on ${label}: noindex on a sign-in page is intentional`,
        why: "Sign-in and account pages should stay out of search results, so their noindex is correct and their content is not judged for search.",
        evidence: `Title: "${rendered.title || staticFacts.title || ""}"; ${page.indexability?.reasons.map((reason) => reason.label).join("; ")}.`,
        fix: "Nothing to fix.",
        source: DOCS.noindex
      });
      continue;
    }
    const finalUrl = rendered.finalUrl || page.finalUrl || page.url;
    const finalUrlObject = new URL(finalUrl);
    /** @type {import("../types").AddIssue} */
    const issue = (severity, title, why, evidence, fix, extra) =>
      add({ type: "issue", severity, title: `${title} on ${label}`, why, evidence, fix, ...extra });
    /** @param {{ title: string, why?: string, evidence: string, fix: string, source?: string }} guard */
    const addRenderedGuard = ({
      title,
      why = "The raw HTML lacks this, but the page has it once the browser runs its JavaScript. Nothing to fix.",
      evidence,
      fix,
      source
    }) =>
      add({
        type: "guard",
        severity: "good",
        title: `False positive guarded on ${label}: ${title}`,
        why,
        evidence,
        fix,
        source: source || DOCS.javascript
      });
    pageResourceFindings({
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
    });

    pageDeliveryFindings({ issue, page, rendered });

    pageRenderingFindings({ addRenderedGuard, finalUrl, issue, rendered, staticFacts });

    pageSignalFindings({ issue, now, page, refusedByBotWall, rendered });

    pageBasicsFindings({ add, finalUrl, headingContext, issue, label, page, rendered });

    pageIndexingFindings({ add, currentYear, declaredImages, finalUrlObject, issue, label, page, rendered });

    pageSecurityFindings({ add, finalUrlObject, issue, page, pages, siteHome });
  }
  activePage = null;

  crawlerAccessFindings({ pages, startUrl, robots, sitemap, notFoundProbe, notFoundProbeUrl }, add);

  return findings;
}
