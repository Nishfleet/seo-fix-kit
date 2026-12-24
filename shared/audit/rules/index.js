import { isPrivateSignInPage } from "../../nav-rules.js";
import { DOCS } from "../limits.js";
import { headerValue, pathLabel } from "../page-helpers.js";
import { crawlerAccessFindings } from "./crawler-access.js";
import { pageIndexingFindings } from "./page-indexing.js";
import { pageBasicsFindings } from "./page-basics.js";
import { pageSignalFindings } from "./page-signals.js";
import { pageRenderingFindings } from "./page-rendering.js";
import { pageDeliveryFindings } from "./page-delivery.js";
import { pageResourceFindings } from "./page-resources.js";
import { siteLinkFacts, siteLinkFindings } from "./site-links.js";

/** @param {any[]} pages @param {string} startUrl @returns {(url: string, title: string) => { url: string, homeTitle: string, sharedTitle: boolean }} the site facts an H1 suggestion needs to tell the page topic from the site name */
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
      if (!homeTitle && new URL(page.url).pathname === "/") homeTitle = title;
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
  const findings = [];
  let activePage = null;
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
        evidence: `Title: "${rendered.title || staticFacts.title || ""}"; ${page.indexability.reasons.map((reason) => reason.label).join("; ")}.`,
        fix: "Nothing to fix.",
        source: DOCS.noindex
      });
      continue;
    }
    const finalUrl = rendered.finalUrl || page.finalUrl || page.url;
    const finalUrlObject = new URL(finalUrl);
    const issue = (severity, title, why, evidence, fix, extra) =>
      add({ type: "issue", severity, title: `${title} on ${label}`, why, evidence, fix, ...extra });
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

    const capturedHeaderCount = Object.keys(page.headers).length;
    const headerSource = page === pages[0] ? siteHome || page : null;
    const missingSecurityHeaders =
      headerSource && Object.keys(headerSource.headers || {}).length
        ? BASIC_SECURITY_HEADERS.filter((item) => !item.present(headerSource.headers))
        : [];
    if (missingSecurityHeaders.length)
      add({
        type: "issue",
        severity: "notice",
        title: "Basic security headers missing",
        why: "These headers stop other sites from framing your pages and stop browsers from guessing file types. Google counts a safe site as part of page experience, and visitors trust it more.",
        evidence: `The HTML response did not include: ${missingSecurityHeaders.map((item) => item.label).join(", ")}.`,
        fix: "Add these headers in your host or CDN settings (for example Cloudflare Transform Rules, Netlify _headers, or Vercel headers). They apply to every page at once.",
        snippet: missingSecurityHeaders.map((item) => item.snippet).join("\n"),
        confidence: "needs-review",
        acceptance:
          "The homepage response includes X-Content-Type-Options, a frame-ancestors or X-Frame-Options rule, and a Referrer-Policy."
      });
    if (
      capturedHeaderCount > 0 &&
      finalUrlObject.protocol === "https:" &&
      !headerValue(page.headers, "strict-transport-security")
    )
      issue(
        "notice",
        "HSTS security header missing",
        "This header tells browsers to always use HTTPS for your site, even if someone types http://.",
        "The initial HTML response did not include a strict-transport-security header.",
        "First confirm every page on the domain works over HTTPS. Then add a Strict-Transport-Security header.",
        { confidence: "needs-review" }
      );
  }
  activePage = null;

  crawlerAccessFindings({ pages, startUrl, robots, sitemap, notFoundProbe, notFoundProbeUrl }, add);

  return findings;
}

const BASIC_SECURITY_HEADERS = [
  {
    label: "X-Content-Type-Options",
    present: (headers) => /nosniff/i.test(headerValue(headers, "x-content-type-options")),
    snippet: "X-Content-Type-Options: nosniff"
  },
  {
    label: "X-Frame-Options or CSP frame-ancestors",
    present: (headers) =>
      Boolean(headerValue(headers, "x-frame-options")) ||
      /frame-ancestors/i.test(headerValue(headers, "content-security-policy")),
    snippet: "Content-Security-Policy: frame-ancestors 'self'"
  },
  {
    label: "Referrer-Policy",
    present: (headers) => Boolean(headerValue(headers, "referrer-policy")),
    snippet: "Referrer-Policy: strict-origin-when-cross-origin"
  }
];
