/** @description Builds the Markdown repair brief from a finished report: the fixes in priority order with their proof, what was left out and why, and each feature's brief lines. */
import { aiAnswerReadinessBriefLines } from "../ai-answer-readiness.js";
import { backlinkAuditBriefLines } from "../backlink-audit.js";
import { competitorBenchmarkBriefLines } from "../competitor-benchmark.js";
import { competitorPlaybookBriefLines } from "../competitor-playbook.js";
import { crawlIntelligenceBriefLines } from "../crawl-intelligence.js";
import { crawlInventoryBriefLines } from "../crawl-inventory.js";
import { issuePatternKey } from "../fix-patterns.js";
import { geoReadinessBriefLines } from "../geo-readiness.js";
import { growthOpportunitiesBriefLines } from "../growth-opportunities.js";
import { keywordRankAuditBriefLines } from "../keyword-rank-audit.js";
import { keywordVolumeBriefLines } from "../keyword-volume.js";
import { localSeoAuditBriefLines } from "../local-seo-audit.js";
import { paidAdsBriefLines } from "../paid-ads.js";
import { platformSeoAuditBriefLines } from "../platform-seo-audit.js";
import { renderCoverage } from "../render-sampling.js";
import { renderedCrawlScaleBriefLines } from "../rendered-crawl-scale.js";
import { resourceWaterfallBriefLines } from "../resource-waterfall.js";
import { searchPerformanceBriefLines } from "../search-data.js";
import { searchOpportunityBriefLines } from "../search-opportunities.js";
import { clipAtWord, markdownLineBreaks, plural } from "../text.js";
import { isBrokenResource, performanceOpportunityEvidence } from "./page-helpers.js";
import { forCount } from "../for-count.js";

/** @typedef {import("./types").AuditPage} AuditPage */
/** @typedef {import("./types").AuditFinding} AuditFinding */
/** @typedef {import("./types").RepairPlanItem & { severity?: string }} BriefRepair */
/** @typedef {Partial<Awaited<ReturnType<typeof import("./performance.js").collectPerformanceInsights>>> & { reason?: string }} BriefPerformance */
/** @typedef {{ competitorBenchmark?: Parameters<typeof competitorBenchmarkBriefLines>[0], competitorPlaybook?: Parameters<typeof competitorPlaybookBriefLines>[0], crawlInventory?: Parameters<typeof crawlInventoryBriefLines>[0], renderedCrawlScale?: Parameters<typeof renderedCrawlScaleBriefLines>[0], crawlIntelligence?: Parameters<typeof crawlIntelligenceBriefLines>[0], backlinkAudit?: Parameters<typeof backlinkAuditBriefLines>[0], localSeoAudit?: Parameters<typeof localSeoAuditBriefLines>[0], searchPerformance?: Parameters<typeof searchPerformanceBriefLines>[0], searchOpportunities?: Parameters<typeof searchOpportunityBriefLines>[0], keywordRankAudit?: Parameters<typeof keywordRankAuditBriefLines>[0], keywordVolumes?: Parameters<typeof keywordVolumeBriefLines>[0], paidAds?: Parameters<typeof paidAdsBriefLines>[0], platformSeoAudit?: Parameters<typeof platformSeoAuditBriefLines>[0], aiAnswerReadiness?: Parameters<typeof aiAnswerReadinessBriefLines>[0], growthOpportunities?: Parameters<typeof growthOpportunitiesBriefLines>[0], geoReadiness?: Parameters<typeof geoReadinessBriefLines>[0] }} BriefSections */
/** @typedef {BriefSections & { url?: string, score?: number, scannedAt?: string, summary: Partial<ReturnType<typeof import("./finalize-report.js").summarize>>, pages: AuditPage[], findings: AuditFinding[], repairPlan: BriefRepair[], performance?: BriefPerformance | null }} BriefReport */

/** @param {AuditPage[]} [pages] */
function renderCoverageBriefLines(pages = []) {
  const coverage = renderCoverage(pages);
  if (!coverage.raw) return [];
  const templates = coverage.rawTemplates.map((item) => `${item.template} (${item.pages})`).join(", ");
  return [
    `- Browser-rendered pages: ${coverage.rendered}; checked from raw HTML only: ${coverage.raw}, because their template's rendered samples showed no JavaScript changes: ${templates}`
  ];
}

/** @type {Record<string, string>} */
const BRIEF_SEVERITY = { critical: "Critical", warning: "Warning", notice: "Notice" };

const BRIEF_MAX_FIXES = 30;

const BRIEF_MAX_GUARDED = 20;

const BRIEF_PROOF_CHARS = 200;

/** @param {string} [value] */
function briefDate(value) {
  const date = new Date(value || "");
  return Number.isNaN(date.getTime())
    ? ""
    : new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(
        date
      );
}

/** @param {AuditFinding[]} [findings] @param {BriefRepair[]} [repairPlan] @returns {string[]} a line that counts the open problems the fix order leaves out and says where they are, or none */
function briefLeftOutLines(findings = [], repairPlan = []) {
  const planned = new Set(repairPlan.map((item) => `${item.title}\n${item.pageUrl || ""}`));
  const left = findings.filter(
    (finding) =>
      Object.hasOwn(BRIEF_SEVERITY, String(finding?.severity)) &&
      !planned.has(`${finding.title}\n${finding.pageUrl || ""}`)
  );
  if (!left.length) return [];
  const counts = [
    ["critical", "critical", "critical"],
    ["warning", "warning", "warnings"],
    ["notice", "notice", "notices"]
  ]
    .map(([severity, one, many]) => [left.filter((finding) => finding.severity === severity).length, one, many])
    .filter(([count]) => count)
    .map(([count, one, many]) => plural(Number(count), String(one), String(many)));
  const phrase = counts.length > 1 ? `${counts.slice(0, -1).join(", ")} and ${counts.at(-1)}` : counts[0];
  const names = [...new Set(left.map((finding) => issuePatternKey(finding.title)))];
  const named = `${names.slice(0, 5).join("; ")}${names.length > 5 ? `; and ${names.length - 5} more` : ""}`;
  return [
    `Not in the fix order: ${phrase} (${named}). ${left.length === 1 ? "It is" : "They are"} on the report's To fix list and in its Excel download.`,
    ""
  ];
}

/** @param {BriefReport} report */
export function buildRepairBrief(report) {
  const { url: startUrl, score, summary, pages, findings, repairPlan, performance } = report;
  const lines = [
    "# SEO Fix Kit repair brief",
    "",
    `- Site: ${startUrl}`,
    ...(briefDate(report.scannedAt) ? [`- Checked: ${briefDate(report.scannedAt)}`] : []),
    `- Scanned pages: ${summary.pagesScanned}`,
    ...renderCoverageBriefLines(pages),
    `- Score: ${score}/100`,
    `- Issues: ${summary.critical} critical, ${summary.warnings} ${summary.warnings === 1 ? "warning" : "warnings"}, ${summary.notices} ${summary.notices === 1 ? "notice" : "notices"}`,
    ""
  ];

  if (!repairPlan.length) {
    lines.push("## Fix order", "", "No critical repairs found in this scan.", "");
  } else {
    lines.push("## Fix order", "");
    const problems = new Set(repairPlan.map((item) => issuePatternKey(item.title))).size;
    const across = problems < repairPlan.length ? ` across ${plural(problems, "problem")}` : "";
    const same = problems === 1 ? "the same problem" : `the same ${problems} problems once each`;
    lines.push(
      repairPlan.length > BRIEF_MAX_FIXES
        ? `The top ${BRIEF_MAX_FIXES} of ${repairPlan.length} ${forCount(repairPlan.length, "fix", "fixes")}${across}, most important first. The other ${repairPlan.length - BRIEF_MAX_FIXES} ${forCount(repairPlan.length - BRIEF_MAX_FIXES, "is", "are")} in fixes.csv in the fix kit and on the report's To fix list.`
        : `${repairPlan.length === 1 ? "1 fix" : `${repairPlan.length} fixes${across}, most important first`}. FIXES.md in the fix kit lists ${same}.`,
      ""
    );
    const shown = repairPlan.slice(0, BRIEF_MAX_FIXES);
    shown.forEach((item, index) => {
      const number = index + 1;
      const indent = " ".repeat(`${number}. `.length);
      lines.push(
        `${number}. [${BRIEF_SEVERITY[String(item.severity)] || item.severity}] ${item.title}`,
        `${indent}- Proof: ${item.proof}`,
        `${indent}- Fix: ${item.fix}`,
        ...(item.acceptance ? [`${indent}- Done when: ${item.acceptance}`] : [])
      );
      if (item.snippet) {
        const snippet = String(item.snippet || "").replaceAll("```", "` ` `");
        const language = /^\s*</.test(snippet) ? "html" : /^\s*[{["]/.test(snippet) ? "json" : "text";
        lines.push(
          "",
          `${indent}\`\`\`${language}`,
          ...snippet.split("\n").map((line) => (line ? `${indent}${line}` : "")),
          `${indent}\`\`\``,
          ""
        );
      } else {
        const key = issuePatternKey(item.title);
        const pattern = shown.findIndex(
          (other, at) => at < index && other.snippet && issuePatternKey(other.title) === key
        );
        if (pattern >= 0) {
          lines.push(
            `${indent}- Code: none is ready for this page. Use the code in item ${pattern + 1} as the pattern and write this page's own text; don't paste the same text on every page.`
          );
        }
      }
    });
    if (lines.at(-1)) lines.push("");
  }
  lines.push(...briefLeftOutLines(findings, repairPlan));

  if (pages[0]?.rendered) {
    const facts = pages[0].rendered;
    lines.push(
      "## Rendered proof snapshot",
      "",
      `- Rendered title: ${facts.title || "missing"}`,
      `- Rendered description: ${facts.description || "missing"}`,
      `- Rendered H1s: ${facts.h1s?.join(" | ") || "none"}`,
      `- Rendered word count: ${facts.wordCount ?? "unknown"}`,
      `- Rendered internal links: ${facts.internalLinks?.length ?? 0}`,
      `- Broken rendered links: ${pages[0].linkChecks?.filter(isBrokenResource).length ?? 0}`,
      `- Broken rendered images: ${pages[0].imageChecks?.filter(isBrokenResource).length ?? 0}`,
      `- Rendered load time: ${facts.loadDurationMs ?? "unknown"}ms${facts.loadSettled === false ? " (network never went almost idle; snapshot taken at the audit's 10s ceiling)" : ""}`,
      `- Rendered schema types: ${facts.schemaTypes?.join(", ") || "none"}`,
      ""
    );
  }

  if (performance && performance.status !== "skipped") {
    lines.push("## Performance proof snapshot", "");
    lines.push(`- Source: ${performance.source || "rendered-lab"}`);
    if (Number.isFinite(performance.performanceScore)) {
      lines.push(`- Mobile PageSpeed score: ${performance.performanceScore}/100`);
    }
    /** @type {Record<string, { display?: string } | null | undefined>} */
    const metrics = performance.labMetrics || {};
    if (metrics.largestContentfulPaint?.display) lines.push(`- LCP: ${metrics.largestContentfulPaint.display}`);
    if (metrics.totalBlockingTime?.display) lines.push(`- TBT: ${metrics.totalBlockingTime.display}`);
    if (metrics.cumulativeLayoutShift?.display) lines.push(`- CLS: ${metrics.cumulativeLayoutShift.display}`);
    if (metrics.speedIndex?.display) lines.push(`- Speed Index: ${metrics.speedIndex.display}`);
    if (performance.fieldData?.overallCategory) {
      lines.push(`- Field data category: ${performance.fieldData.overallCategory}`);
    }
    if (performance.opportunities?.length) {
      lines.push(
        `- Top opportunity: ${performance.opportunities[0].title} (${performanceOpportunityEvidence(performance.opportunities[0])})`
      );
    }
    if (performance.reason) lines.push(`- Note: ${performance.reason}`);
    lines.push("");
  }

  lines.push(...resourceWaterfallBriefLines(pages[0]?.resourceWaterfall));
  lines.push(
    ...competitorBenchmarkBriefLines(report.competitorBenchmark),
    ...competitorPlaybookBriefLines(report.competitorPlaybook),
    ...crawlInventoryBriefLines(report.crawlInventory),
    ...renderedCrawlScaleBriefLines(report.renderedCrawlScale),
    ...crawlIntelligenceBriefLines(report.crawlIntelligence),
    ...backlinkAuditBriefLines(report.backlinkAudit),
    ...localSeoAuditBriefLines(report.localSeoAudit),
    ...searchPerformanceBriefLines(report.searchPerformance),
    ...searchOpportunityBriefLines(report.searchOpportunities),
    ...keywordRankAuditBriefLines(report.keywordRankAudit),
    ...keywordVolumeBriefLines(report.keywordVolumes),
    ...paidAdsBriefLines(report.paidAds),
    ...platformSeoAuditBriefLines(report.platformSeoAudit),
    ...aiAnswerReadinessBriefLines(report.aiAnswerReadiness),
    ...growthOpportunitiesBriefLines(report.growthOpportunities),
    ...geoReadinessBriefLines(report.geoReadiness)
  );

  const guarded = findings.filter((finding) => finding.severity === "good");
  if (guarded.length) {
    lines.push(
      "## Appendix: do not fix these",
      "",
      "These looked like problems but are not, so leave them as they are.",
      ""
    );
    for (const finding of guarded.slice(0, BRIEF_MAX_GUARDED)) {
      lines.push(`- ${finding.title}${finding.evidence ? `: ${clipAtWord(finding.evidence, BRIEF_PROOF_CHARS)}` : ""}`);
    }
    if (guarded.length > BRIEF_MAX_GUARDED)
      lines.push(`- and ${guarded.length - BRIEF_MAX_GUARDED} more in the report`);
    lines.push("");
  }

  lines.push("Re-run SEO Fix Kit after shipping changes and keep only fixes that match visible page content.");
  return `${literalTags(markdownLineBreaks(lines).join("\n"))}\n`;
}

/** @param {string} markdown */
function literalTags(markdown) {
  let fenced = false;
  return markdown
    .split("\n")
    .map((line) => {
      if (/^\s*```/.test(line)) fenced = !fenced;
      else if (!fenced) return line.replace(/(`[^`]*`)|<(?=[a-z!/?])/gi, (match, code) => code || "\\<");
      return line;
    })
    .join("\n");
}
