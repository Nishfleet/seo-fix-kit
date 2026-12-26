import { scoreFindings } from "../../shared/fix-patterns.js";
import { pathLabel } from "./format.js";

/** @typedef {{ pageUrl?: string, severity?: string, id?: string, title?: string }} ScoredFinding
 * @typedef {{ url: string, rendered?: { h1s?: string[], wordCount?: number, internalLinks?: unknown[], schemaTypes?: string[] }, static?: { wordCount?: number } }} ScoredPage
 * @param {ScoredPage[]} pages
 * @param {ScoredFinding[]} findings
 * @param {string} [startUrl]
 */
export function summarizePages(pages, findings, startUrl) {
  return pages.map((page) => {
    const pageFindings = findings.filter((finding) => finding.pageUrl === page.url && finding.severity !== "good");
    const facts =
      page.rendered || /** @type {NonNullable<ScoredPage["rendered"]>} @description No browser facts. */ ({});
    const staticFacts =
      page.static || /** @type {NonNullable<ScoredPage["static"]>} @description No static facts. */ ({});
    return {
      url: page.url,
      path: pathLabel(page.url, startUrl),
      score: scoreFindings(pageFindings),
      critical: pageFindings.filter((finding) => finding.severity === "critical").length,
      warnings: pageFindings.filter((finding) => finding.severity === "warning").length,
      notices: pageFindings.filter((finding) => finding.severity === "notice").length,
      h1: facts.h1s?.[0] || "",
      wordCount: facts.wordCount || 0,
      internalLinks: facts.internalLinks?.length || 0,
      schemaTypes: facts.schemaTypes || [],
      staticWordCount: staticFacts.wordCount || 0
    };
  });
}
