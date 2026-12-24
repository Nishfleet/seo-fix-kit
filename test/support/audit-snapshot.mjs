import { projectedScore, withScoreGains } from "../../shared/audit-engine.js";
import { scoreBreakdown, scoreFindings } from "../../shared/fix-patterns.js";
import { FIXTURES, SITES } from "./accuracy-corpus.mjs";
import { corpusEngine, runFixture, startCorpus } from "./accuracy-harness.mjs";

export const SNAPSHOT_FILE = new URL("../fixtures/audit-results.json", import.meta.url);

const issues = (findings) => findings.filter((finding) => finding && finding.severity !== "good");

export function placeholders(origins) {
  const byPort = new Map(Object.entries(origins).map(([name, origin]) => [new URL(origin).port, name]));
  return (value) =>
    JSON.parse(
      JSON.stringify(value).replace(/(?:https?:\/\/)?127\.0\.0\.1:(\d+)(?!\d)/g, (match, port) =>
        byPort.has(port) ? `{${byPort.get(port)}}` : match
      )
    );
}

function findingUrls(finding) {
  const urls = [finding.pageUrl, ...(finding.affectedPages || []).map((page) => page?.url)];
  return [...new Set(urls.filter(Boolean))].sort();
}

function findingGroups(findings) {
  const groups = new Map();
  for (const finding of findings) {
    const key = `${finding.severity}\u0000${finding.title}`;
    const group = groups.get(key) || { title: finding.title, severity: finding.severity, count: 0, urls: new Set() };
    group.count += 1;
    for (const url of findingUrls(finding)) group.urls.add(url);
    groups.set(key, group);
  }
  return [...groups.values()]
    .map((group) => ({ ...group, urls: [...group.urls].sort() }))
    .sort((a, b) => a.title.localeCompare(b.title) || a.severity.localeCompare(b.severity));
}

export function auditSnapshot(result) {
  const { report, outcome } = result;
  if (outcome.kind !== "report" && !report?.servedError) return { outcome: outcome.kind };
  return {
    outcome: outcome.kind,
    score: report.score,
    projectedScore: report.projectedScore,
    summary: {
      critical: report.summary.critical,
      warnings: report.summary.warnings,
      notices: report.summary.notices,
      guardedFalsePositives: report.summary.guardedFalsePositives,
      totalFindings: report.summary.totalFindings,
      scoring: report.summary.scoring
    },
    pageScores: report.pageSummaries.map((page) => ({ url: page.url, score: page.score })),
    planGains: report.repairPlan
      .filter((item) => item.scoreGain !== undefined)
      .map((item) => ({ title: item.title, scoreGain: item.scoreGain, sameIssueCount: item.sameIssueCount })),
    findings: findingGroups(report.findings)
  };
}

export function scoreDisagreements(report) {
  if (!report) return [];
  const problems = [];
  const differ = (label, shown, derived) => {
    if (JSON.stringify(shown) !== JSON.stringify(derived))
      problems.push(`${label}: report has ${JSON.stringify(shown)}, final findings give ${JSON.stringify(derived)}`);
  };
  const findings = report.findings;
  const scored = scoreFindings(findings);
  if (report.servedError) {
    differ("score of an error page", report.score, 0);
    differ("projectedScore of an error page", report.projectedScore, null);
  } else {
    differ("score", report.score, scored);
    differ("projectedScore", report.projectedScore, projectedScore(report.repairPlan, findings, report.score));
  }
  differ("summary.scoring", report.summary.scoring, scoreBreakdown(findings));
  for (const severity of ["critical", "warning", "notice"]) {
    const key = severity === "critical" ? "critical" : `${severity}s`;
    differ(`summary.${key}`, report.summary[key], issues(findings).filter((f) => f.severity === severity).length);
  }
  differ("summary.totalFindings", report.summary.totalFindings, findings.length);
  for (const page of report.pageSummaries)
    differ(
      `pageSummaries score for ${page.url}`,
      page.score,
      scoreFindings(issues(findings).filter((finding) => finding.pageUrl === page.url))
    );
  if (report.servedError) return problems;
  const bare = report.repairPlan.map((item) => ({ ...item, scoreGain: undefined, sameIssueCount: undefined }));
  const regained = withScoreGains(bare, findings, report.score);
  report.repairPlan.forEach((item, index) =>
    differ(
      `repairPlan gain for "${item.title}"`,
      [item.scoreGain, item.sameIssueCount],
      [regained[index].scoreGain, regained[index].sameIssueCount]
    )
  );
  return problems;
}

export function stopWallClockTimeouts() {
  const real = AbortSignal.timeout;
  AbortSignal.timeout = () => new AbortController().signal;
  return () => {
    AbortSignal.timeout = real;
  };
}

export async function withCorpus(run) {
  const corpus = await startCorpus(SITES);
  try {
    return await run({ engine: corpusEngine(), origins: corpus.origins, normalise: placeholders(corpus.origins) });
  } finally {
    await corpus.close();
  }
}

export async function auditCorpus({ engine, origins, normalise }, fixture) {
  const result = await runFixture(engine, fixture, origins);
  return {
    snapshot: normalise(auditSnapshot(result)),
    disagreements: normalise(scoreDisagreements(result.report))
  };
}

export async function recordSnapshots() {
  const restore = stopWallClockTimeouts();
  return withCorpus(async (corpus) => {
    const snapshots = {};
    const disagreements = {};
    for (const fixture of FIXTURES) {
      const audited = await auditCorpus(corpus, fixture);
      snapshots[fixture.name] = audited.snapshot;
      if (audited.disagreements.length) disagreements[fixture.name] = audited.disagreements;
    }
    return { snapshots, disagreements };
  }).finally(restore);
}
