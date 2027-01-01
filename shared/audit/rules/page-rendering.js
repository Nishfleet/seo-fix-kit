import { hreflangSlip } from "../../iso-codes.js";
import { DOCS } from "../limits.js";
import { canonicalKey } from "../page-helpers.js";
import { forCount } from "../../for-count.js";

/** @param {import("../types").HreflangTag[]} hreflangs
 * @param {string} pageUrl */
function validateHreflang(hreflangs = [], pageUrl = "") {
  /** @type {import("../types").AuditFinding[]} */
  const issues = [];
  if (!hreflangs.length) return issues;

  const seen = new Map();
  for (const tag of hreflangs) {
    const code = String(tag.hreflang || "").toLowerCase();
    const slip = code && code !== "x-default" ? hreflangSlip(code) : "";
    if (!code || !/^(x-default|[a-z]{2,3}(-[a-z0-9]{2,8})*)$/i.test(code) || slip) {
      issues.push({
        severity: "warning",
        title: "Invalid hreflang code",
        why: "Google ignores hreflang tags with invalid codes, so it may show the wrong language version.",
        evidence: `Invalid hreflang value "${tag.hreflang || "missing"}" points to ${tag.href || "missing href"}.${slip ? ` ${slip[0].toUpperCase()}${slip.slice(1)}.` : ""}`,
        fix: 'Use codes like "en" or "en-gb", or "x-default" for the fallback page.'
      });
    }
    if (seen.has(code)) {
      issues.push({
        severity: "warning",
        title: "Duplicate hreflang tag",
        why: "The same language code points at two URLs, so search engines can't tell which one to show.",
        evidence: `${code} appears more than once: ${seen.get(code)} and ${tag.href || "missing href"}.`,
        fix: "Keep one hreflang tag per language code and remove the duplicate."
      });
    }
    seen.set(code, tag.href || "");
  }

  const relative = hreflangs.filter((tag) => tag.rawHref != null && !/^\s*https?:\/\//i.test(tag.rawHref));
  if (relative.length) {
    issues.push({
      severity: "warning",
      title: "Hreflang uses relative URLs",
      why: "Google requires every hreflang alternate URL to be fully qualified, including https://. Relative or protocol-relative URLs can make Google ignore the annotation, so the wrong language version ranks.",
      evidence: relative
        .slice(0, 4)
        .map(
          (tag) => `${tag.hreflang}: "${String(tag.rawHref).trim().slice(0, 80)}" should be ${tag.href || "a full URL"}`
        )
        .join("; ")
        .concat(relative.length > 4 ? ` and ${relative.length - 4} more.` : "."),
      fix: "Write each hreflang href as a full URL with the scheme and host, such as https://example.com/de/. In TYPO3 and similar CMSs, set the site's base domain so it prints absolute URLs.",
      source: "https://developers.google.com/search/docs/specialty/international/localized-versions"
    });
  }

  const pageKey = canonicalKey(pageUrl);
  const hasSelfReference = hreflangs.some((tag) => canonicalKey(tag.href) === pageKey);
  if (!hasSelfReference) {
    issues.push({
      severity: "notice",
      title: "Hreflang is missing a self-reference",
      why: "Each language version should list itself in its own hreflang tags. This one doesn't.",
      evidence: `No hreflang href matches the current page ${pageUrl}.`,
      fix: "Add a hreflang tag for this page next to the tags for its alternate language versions.",
      confidence: "needs-review"
    });
  }

  if (hreflangs.length > 1 && !seen.has("x-default")) {
    issues.push({
      severity: "notice",
      title: "Hreflang cluster has no x-default",
      why: "x-default tells Google which page to show visitors whose language you don't cover.",
      evidence: `${hreflangs.length} hreflang tags were found, but none use x-default.`,
      fix: 'If you have a general fallback page, add an hreflang="x-default" tag pointing at it.',
      confidence: "needs-review"
    });
  }

  const keys = issues.map((issue) => `${issue.title}:${issue.evidence}`);
  return issues.filter((issue, index) => keys.indexOf(keys[index]) === index);
}

/** @description One page's raw-against-rendered findings: an H1, internal links, text, title, description, canonical, viewport, robots meta or structured data that only appear once JavaScript runs, structured data errors and hreflang tags. They come right after the page's delivery findings, in this order.
 * @param {any} context */
export function pageRenderingFindings({ addRenderedGuard, finalUrl, issue, rendered, staticFacts }) {
  if (staticFacts.h1s.length === 0 && rendered.h1s.length > 0)
    addRenderedGuard({
      title: "H1 exists after render",
      why: "The H1 is added by JavaScript. Tools that only read raw HTML would call it missing. The page is fine.",
      evidence: `Rendered H1: "${rendered.h1s[0]}"`,
      fix: "No change needed. Don't add a second H1."
    });

  if (staticFacts.internalLinks.length === 0 && rendered.internalLinks.length > 0)
    addRenderedGuard({
      title: "internal links exist after render",
      why: "The links are added by JavaScript. Raw HTML has none, but the loaded page does.",
      evidence: `${rendered.internalLinks.length} rendered internal ${forCount(rendered.internalLinks.length, "link", "links")} found.`,
      fix: "No change needed. Keep them as normal <a href> links."
    });

  if (staticFacts.wordCount < 50 && rendered.wordCount >= 250)
    addRenderedGuard({
      title: "rendered content is not thin",
      why: "Google runs the JavaScript, so the page is not thin for Google Search. Most AI crawlers read only the raw HTML; AI Answer Readiness covers that.",
      evidence: `${rendered.wordCount} rendered ${forCount(rendered.wordCount, "word", "words")} found.`,
      fix: "No change needed."
    });

  if (!staticFacts.title && rendered.title)
    addRenderedGuard({
      title: "title exists after render",
      evidence: `Rendered title: "${rendered.title}"`,
      fix: "No change needed. Don't add a second title.",
      source: DOCS.title
    });

  if (!staticFacts.description && rendered.description)
    addRenderedGuard({
      title: "meta description exists after render",
      evidence: `Rendered description: "${rendered.description}"`,
      fix: "No change needed. Keep the description matching what the page says."
    });

  if (!staticFacts.canonical && rendered.canonical)
    addRenderedGuard({
      title: "canonical exists after render",
      evidence: `Rendered canonical: ${rendered.canonical}`,
      fix: "No change needed. Don't add a second canonical tag."
    });

  if (!staticFacts.viewport && rendered.viewport)
    addRenderedGuard({
      title: "viewport exists after render",
      evidence: `Rendered viewport: "${rendered.viewport}"`,
      fix: "No change needed. Don't add a second viewport tag."
    });

  if (
    (!staticFacts.openGraph.image || !staticFacts.twitter.image) &&
    rendered.openGraph.image &&
    rendered.twitter.image
  )
    addRenderedGuard({
      title: "social images exist after render",
      evidence: `Rendered og:image: ${rendered.openGraph.image}; twitter:image: ${rendered.twitter.image}`,
      fix: "No change needed. Don't add a second set of social tags."
    });

  if ((staticFacts.schemaTypes || []).length === 0 && rendered.schemaTypes.length > 0)
    addRenderedGuard({
      title: "structured data exists after render",
      evidence: `Rendered schema types: ${rendered.schemaTypes.join(", ")}`,
      fix: "No change needed. Don't add a second copy of the schema.",
      source: DOCS.structuredData
    });

  if (rendered.schemaErrors?.length)
    issue(
      "warning",
      "Structured data JSON is invalid",
      "Search engines skip schema they can't parse, so this markup does nothing right now.",
      rendered.schemaErrors.slice(0, 3).join(" "),
      "Fix the JSON syntax error, and make sure each block has @context and an @type that matches what the page shows.",
      { source: DOCS.structuredData }
    );

  for (const tag of validateHreflang(rendered.hreflangs || [], finalUrl))
    issue(tag.severity, tag.title, tag.why, tag.evidence, tag.fix, {
      source: DOCS.hreflang,
      confidence: tag.confidence || "verified"
    });
}
