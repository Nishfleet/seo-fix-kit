import { pageContentFindings } from "../../page-content-rules.js";
import { hasNoindex, mayBeGeneralNoindex } from "../../robots-directives.js";
import { buildSchemaSnippet } from "../../snippet-builders.js";
import { DOCS } from "../limits.js";
import { buildSocialSnippet, headerValue, isLocalhost } from "../page-helpers.js";

/** @param {import("../types").ResourceCheck} check */
function loadFailure(check) {
  if (check.error) return check.error;
  const status = `returned ${check.status || "no status"}`;
  return check.contentType ? `${status} with content-type ${check.contentType}` : status;
}

/** @param {string} url
 * @param {import("../types").ResourceCheck[]} declaredImages */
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

/** @description One page's indexing and sharing findings: noindex, social preview image, Apple touch icon, image alt text, the page content rules, missing structured data and plain HTTP. They come right after the page's on-page basics, in this order.
 * @param {{ add: (finding: import("../types").AuditFinding) => void, currentYear?: number, declaredImages: import("../types").ResourceCheck[], finalUrlObject: URL, issue: (severity: string, title: string, why: string, evidence: string, fix: string, extra?: Record<string, unknown>) => void, label: string, page: import("../types").CrawledPage, rendered: import("../types").RenderedPageFacts & Required<Pick<import("../types").RenderedPageFacts, "openGraph" | "twitter" | "images" | "imagesMissingAlt" | "schemaTypes">> }} context */
export function pageIndexingFindings({
  add,
  currentYear,
  declaredImages,
  finalUrlObject,
  issue,
  label,
  page,
  rendered
}) {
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
          .map((check) => `${check.key === "og" ? "og:image" : "twitter:image"} (${check.url}): ${loadFailure(check)}`)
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
}
