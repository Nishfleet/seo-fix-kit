import { createAuditEngine, extractStaticFacts } from "../shared/audit-engine.js";
import { VERSION } from "../shared/audit-basics.js";
import { findingFixPrompt, reportFixPrompt } from "../shared/ai-fix-prompt.js";
import { issuePatternKey, scoreBreakdown, scoreFindingKey, severityPenalty } from "../shared/fix-patterns.js";
import { buildReportDelta } from "../shared/report-delta.js";
import { deriveRepairQueueItems } from "../shared/repair-queue.js";
import {
  DEMO_AUDIT_AT,
  DEMO_FIXES,
  DEMO_RERUN_AT,
  DEMO_SITE_NAME,
  DEMO_SITE_ORIGIN,
  demoSiteFetch,
  renderedPage
} from "./demo-site.js";

const SEVERITIES = ["critical", "warning", "notice"];
const PAGE_LIST_LIMIT = 8;
const QUEUE_LIMIT = 12;
const PROOF_PAGES = ["/", "/pricing", "/blog/close-the-books-in-five-days", "/integrations/payment-processors"];

/** @param {"before" | "after"} state */
function demoBrowser(state) {
  const fetchSite = demoSiteFetch(state);
  return async () => ({
    newPage: async () => {
      let html = "";
      let finalUrl = "";
      return {
        async goto(/** @type {string} */ url) {
          let current = url;
          let response = await fetchSite(current);
          for (let hop = 0; hop < 5 && [301, 302, 307, 308].includes(response.status); hop += 1) {
            current = new URL(response.headers.get("location") || "/", current).href;
            response = await fetchSite(current);
          }
          finalUrl = current;
          html = renderedPage(state, new URL(current).pathname);
          return { status: () => response.status, url: () => finalUrl };
        },
        async evaluate(/** @type {unknown} */ _script, /** @type {unknown[]} */ ...args) {
          if (args.length) return true;
          return { ...extractStaticFacts(html, finalUrl), source: "rendered-dom" };
        },
        async close() {}
      };
    },
    close: async () => {}
  });
}

/** @param {"before" | "after"} state */
export async function auditDemoSite(state) {
  const at = state === "after" ? DEMO_RERUN_AT : DEMO_AUDIT_AT;
  const engine = createAuditEngine({
    launchBrowser: demoBrowser(state),
    fetchImpl: demoSiteFetch(state),
    pagespeedDisabled: true,
    allowLocalAudits: true,
    clock: { now: () => at, sleep: async () => {} }
  });
  return engine.auditUrl(`${DEMO_SITE_ORIGIN}/`, { maxPages: 60, skipCompetitors: true });
}

const pathOf = (url = "") => {
  try {
    return new URL(url).pathname;
  } catch {
    return "";
  }
};

const issuesOf = (report) => (report.findings || []).filter((finding) => SEVERITIES.includes(finding.severity));

const worst = (findings) =>
  SEVERITIES.find((severity) => findings.some((finding) => finding.severity === severity)) || "notice";

function groupByPattern(findings) {
  const groups = new Map();
  for (const finding of findings) {
    const key = scoreFindingKey(finding);
    groups.set(key, [...(groups.get(key) || []), finding]);
  }
  return groups;
}

function groupPenalty(findings) {
  return SEVERITIES.reduce(
    (sum, severity) =>
      sum +
      severityPenalty(
        findings.filter((finding) => finding.severity === severity).length,
        /** @type {"critical" | "warning" | "notice"} */ (severity)
      ),
    0
  );
}

function pageFacts(facts = {}) {
  return {
    title: facts.title || "",
    h1: facts.h1s?.[0] || "",
    description: facts.description || "",
    canonical: facts.canonical || "",
    words: facts.wordCount || 0,
    links: facts.internalLinks?.length || 0
  };
}

function rawVsRendered(report, url) {
  const page = (report.pages || []).find((entry) => entry.url === url || entry.finalUrl === url);
  if (!page?.static || !page?.rendered) return null;
  return { path: pathOf(page.url), raw: pageFacts(page.static), rendered: pageFacts(page.rendered) };
}

const httpsSource = (value) => (/^https:\/\//.test(String(value || "")) ? String(value) : "");

function issueGroups(report) {
  const planByTitle = new Map((report.repairPlan || []).map((item) => [item.title, item]));
  const groups = [...groupByPattern(issuesOf(report)).entries()].map(([key, findings]) => {
    const [first] = findings;
    const plan = planByTitle.get(first.title) || null;
    const pages = findings.filter((finding) => finding.pageUrl);
    return {
      key,
      severity: worst(findings),
      count: findings.length,
      penalty: groupPenalty(findings),
      gain: plan?.scoreGain || 0,
      why: first.why || "",
      fix: first.fix || "",
      snippet: first.snippet || "",
      acceptance: plan?.acceptance || first.acceptance || "",
      effort: plan?.estimatedEffort || first.estimatedEffort || first.effort || "",
      confidence: first.confidence || "verified",
      source: httpsSource(first.source),
      pages: pages.slice(0, PAGE_LIST_LIMIT).map((finding) => ({
        path: pathOf(finding.pageUrl) || "/",
        evidence: finding.evidence || ""
      })),
      evidence: pages.length ? "" : first.evidence || "",
      proof: first.pageUrl ? rawVsRendered(report, first.pageUrl) : null,
      prompt: findingFixPrompt(first, report, plan)
    };
  });
  return groups.sort(
    (a, b) =>
      SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) ||
      b.penalty - a.penalty ||
      b.count - a.count ||
      a.key.localeCompare(b.key)
  );
}

function guardGroups(report) {
  const guards = (report.findings || []).filter((finding) => finding.severity === "good");
  return [...groupByPattern(guards).entries()]
    .map(([key, findings]) => ({
      key: key.replace(/^False positive guarded:\s*/i, ""),
      count: findings.length,
      why: findings[0].why || "",
      example: { path: pathOf(findings[0].pageUrl) || "/", evidence: findings[0].evidence || "" }
    }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

function repairQueue(report, rerunReport) {
  const gains = new Map((report.repairPlan || []).map((item) => [item.title, item.scoreGain || 0]));
  const findingCounts = new Map([...groupByPattern(issuesOf(report))].map(([key, findings]) => [key, findings.length]));
  const stillQueued = new Set(deriveRepairQueueItems(rerunReport).map((item) => issuePatternKey(item.title)));
  const seen = new Map();
  for (const item of deriveRepairQueueItems(report)) {
    const key = issuePatternKey(item.title);
    if (seen.has(key)) continue;
    seen.set(key, {
      key,
      severity: item.severity,
      pages: findingCounts.get(key) || 1,
      gain: gains.get(item.title) || 0,
      effort: item.estimatedEffort || "",
      workType: item.workType || "",
      acceptance: item.acceptance || "",
      rerun: stillQueued.has(key) ? "still_open" : "fixed"
    });
  }
  return [...seen.values()].slice(0, QUEUE_LIMIT).map((item, index) => ({ priority: index + 1, ...item }));
}

function pageTable(report) {
  const issueCounts = new Map();
  for (const finding of issuesOf(report)) {
    const path = pathOf(finding.pageUrl);
    if (path) issueCounts.set(path, (issueCounts.get(path) || 0) + 1);
  }
  return (report.pageSummaries || []).map((page) => ({
    path: pathOf(page.url) || "/",
    score: page.score,
    rawWords: page.staticWordCount || 0,
    words: page.wordCount || 0,
    rawLinks: page.staticInternalLinks || 0,
    links: page.internalLinks || 0,
    issues: issueCounts.get(pathOf(page.url) || "/") || 0
  }));
}

function severityCounts(report) {
  const issues = issuesOf(report);
  return {
    critical: issues.filter((finding) => finding.severity === "critical").length,
    warning: issues.filter((finding) => finding.severity === "warning").length,
    notice: issues.filter((finding) => finding.severity === "notice").length,
    guarded: (report.findings || []).filter((finding) => finding.severity === "good").length
  };
}

function rerunGroups(before, after) {
  const beforeGroups = groupByPattern(issuesOf(before));
  const afterGroups = groupByPattern(issuesOf(after));
  const row = (key, was = [], now = []) => ({
    key,
    severity: worst(now.length ? now : was),
    before: was.length,
    after: now.length,
    beforeEvidence: was[0]?.evidence || "",
    afterEvidence: now[0]?.evidence || ""
  });
  const order = (a, b) =>
    SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || b.before + b.after - (a.before + a.after);
  return {
    fixed: [...beforeGroups.entries()]
      .filter(([key]) => !afterGroups.has(key))
      .map(([key, was]) => row(key, was))
      .sort(order),
    open: [...afterGroups.entries()]
      .filter(([key]) => beforeGroups.has(key))
      .map(([key, now]) => row(key, beforeGroups.get(key), now))
      .sort(order),
    new: [...afterGroups.entries()]
      .filter(([key]) => !beforeGroups.has(key))
      .map(([key, now]) => row(key, [], now))
      .sort(order)
  };
}

export async function buildDemoReport() {
  const before = await auditDemoSite("before");
  const after = await auditDemoSite("after");
  const delta = buildReportDelta(after, before);
  const rerun = rerunGroups(before, after);
  const breakdown = scoreBreakdown(before.findings);
  return {
    engineVersion: VERSION,
    site: {
      name: DEMO_SITE_NAME,
      origin: DEMO_SITE_ORIGIN,
      stack: "React + Vite single-page app, rendered in the browser",
      pages: before.summary.pagesScanned
    },
    audit: {
      scannedAt: before.scannedAt,
      score: before.score,
      penalty: breakdown.penalty,
      projected: before.projectedScore || null,
      counts: severityCounts(before),
      issues: issueGroups(before),
      guards: guardGroups(before),
      pages: pageTable(before),
      proofs: PROOF_PAGES.map((path) => rawVsRendered(before, `${DEMO_SITE_ORIGIN}${path}`)).filter(Boolean),
      queue: repairQueue(before, after),
      prompt: reportFixPrompt(before)
    },
    rerun: {
      scannedAt: after.scannedAt,
      score: after.score,
      changes: DEMO_FIXES,
      counts: severityCounts(after),
      summary: {
        issuesBefore: delta.summary.issuesBefore,
        issuesNow: delta.summary.issuesNow,
        fixed: delta.summary.fixedIssuesCount,
        stillOpen: delta.summary.persistentIssuesCount,
        new: delta.summary.newIssuesCount
      },
      ...rerun
    }
  };
}
