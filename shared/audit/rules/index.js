import { isPrivateSignInPage } from "../../nav-rules.js";
import { pageContentFindings } from "../../page-content-rules.js";
import { hasNoindex, mayBeGeneralNoindex } from "../../robots-directives.js";
import { buildSchemaSnippet } from "../../snippet-builders.js";
import { DOCS } from "../limits.js";
import { buildSocialSnippet, headerValue, isLocalhost, pathLabel } from "../page-helpers.js";
import { crawlerAccessFindings } from "./crawler-access.js";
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

    const robotsHeader = headerValue(page.headers, "x-robots-tag");
    const metaNoindex = hasNoindex(rendered.robots);
    if (metaNoindex || hasNoindex(robotsHeader))
      issue(
        "critical",
        "Noindex found",
        metaNoindex
          ? "This tag tells search engines to keep the page out of results."
          : "Your server sends a header that tells search engines to keep the page out of results. It's invisible in the page source, so it's easy to miss.",
        metaNoindex ? `Robots meta: "${rendered.robots}"` : `X-Robots-Tag response header: "${robotsHeader}"`,
        "If this page should show up in search, remove the noindex tag or header."
      );
    else if (mayBeGeneralNoindex(robotsHeader))
      issue(
        "warning",
        "Noindex header may apply to every crawler",
        "Your server sends more than one X-Robots-Tag value, and they arrive joined into one line. A noindex that follows another crawler's name could be its own header line meant for every search engine, or part of that crawler's rule. We can't tell which.",
        `X-Robots-Tag response header: "${robotsHeader}"`,
        "Check the raw response headers (curl -I). If a separate X-Robots-Tag: noindex line is there and the page should be indexed, remove it. If noindex is only for the named crawler, put the crawler's name before each of its rules.",
        {
          confidence: "needs-review",
          source: "https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag"
        }
      );

    if (!rendered.openGraph.image) {
      issue(
        "warning",
        "Social share image incomplete",
        "Links to this page shared on social apps or in chats show no image. This doesn't affect rankings.",
        `og:image: ${rendered.openGraph.image || "missing"}; twitter:image: ${rendered.twitter.image || "missing"}`,
        "Add og:image and twitter:image tags pointing at a 1200x630 image.",
        { snippet: buildSocialSnippet(page.url, rendered, declaredImages) }
      );
    } else {
      const brokenSocialImages = declaredImages.filter(
        (check) => check.pageUrl === page.url && (check.key === "og" || check.key === "twitter") && !check.ok
      );
      if (brokenSocialImages.length) {
        issue(
          "warning",
          "Social share image is not loadable",
          "The share image tag points at a file that doesn't load as an image, so share previews show no picture. This doesn't affect rankings.",
          brokenSocialImages
            .map(
              (check) => `${check.key === "og" ? "og:image" : "twitter:image"} (${check.url}): ${loadFailure(check)}`
            )
            .join("; "),
          "Point each share image tag at a 1200x630 image that loads, or remove the tag.",
          { snippet: buildSocialSnippet(page.url, rendered, declaredImages), confidence: "needs-review" }
        );
      }
    }

    const declaredAppleIcon = rendered.appleTouchIcon
      ? declaredImages.find((check) => check.key === "apple-touch-icon" && check.url === rendered.appleTouchIcon)
      : null;
    if (!rendered.appleTouchIcon) {
      issue(
        "notice",
        "Apple touch icon missing",
        "When someone saves the page to a mobile home screen, it shows a blank tile. This doesn't affect rankings.",
        "No apple-touch-icon link found.",
        'Add a 180x180 PNG icon and link it with <link rel="apple-touch-icon">.',
        { snippet: buildAppleTouchIconSnippet(page.url, declaredImages) }
      );
    } else if (declaredAppleIcon && !declaredAppleIcon.ok) {
      issue(
        "notice",
        "Apple touch icon is not loadable",
        "The icon tag points at a file that doesn't load as an image, so the home-screen tile is blank. This doesn't affect rankings.",
        `apple-touch-icon (${declaredAppleIcon.url}): ${loadFailure(declaredAppleIcon)}`,
        "Point the apple-touch-icon link at a square PNG that loads, or remove the tag.",
        { snippet: buildAppleTouchIconSnippet(page.url, declaredImages), confidence: "needs-review" }
      );
    }

    if (rendered.images.length > 0 && rendered.imagesMissingAlt.length > 0)
      issue(
        "warning",
        "Images missing alt attributes",
        "Screen readers read alt text aloud, and search engines use it to understand the image.",
        `${rendered.imagesMissingAlt.length}/${rendered.images.length} images have no alt attribute. Intentionally empty alt="" images are treated as decorative, not scored.`,
        'Describe each meaningful image in a few words. Give purely decorative images alt="".',
        { confidence: "needs-review" }
      );

    for (const finding of pageContentFindings(page, { label, currentYear })) add(finding);

    if (!rendered.schemaTypes.length || rendered.schemaTypes.every((type) => type === "invalid-json"))
      add({
        type: "enhancement",
        severity: "notice",
        title: `Structured data opportunity on ${label}`,
        why: "Schema markup can make the page eligible for extra details in search results, such as ratings or prices.",
        evidence: "No JSON-LD structured data found.",
        fix: "Add JSON-LD schema that describes only what the page shows.",
        source: DOCS.structuredData,
        snippet: buildSchemaSnippet(page.url, rendered)
      });

    if (finalUrlObject.protocol === "http:" && !isLocalhost(finalUrlObject.hostname))
      issue(
        "warning",
        "Page is not served over HTTPS",
        'Browsers mark http:// pages as "Not secure", which puts visitors off.',
        `Final rendered URL uses ${finalUrlObject.protocol}//.`,
        "Turn on HTTPS, redirect every http:// URL to https://, and use https:// in the canonical tag and sitemap."
      );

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

function loadFailure(check) {
  if (check.error) return check.error;
  const status = `returned ${check.status || "no status"}`;
  return check.contentType ? `${status} with content-type ${check.contentType}` : status;
}

function buildAppleTouchIconSnippet(url, declaredImages = []) {
  const origin = new URL(url).origin;
  const verified = declaredImages.find(
    (check) =>
      (check.key === "apple-touch-icon" || check.key === "apple-touch-icon-probe") &&
      check.ok &&
      check.url.startsWith(`${origin}/`)
  );
  const href = verified ? verified.url : `${origin}/apple-touch-icon.png`;
  const note = verified
    ? `<!-- ${verified.url} was verified to load as an image during this audit. Apple expects a square PNG, ideally 180x180. -->\n`
    : `<!-- No icon file loaded at ${origin}/apple-touch-icon.png during this audit. Create a square 180x180 PNG there, or point href at your real icon file, before shipping this tag. -->\n`;
  return `${note}<link rel="apple-touch-icon" href="${href}" />`;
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
