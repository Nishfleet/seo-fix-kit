import assert from "node:assert/strict";
import test from "node:test";
import REGISTRY from "../shared/rule-ids.json" with { type: "json" };
import { CHECK_CATALOGUE } from "../shared/check-catalogue.js";
import { scanChecks, syncRuleIds } from "../server/check-catalogue.js";
import { RULES_VERSION, ruleIdFor, ruleIndex, ruleKey, stampRuleIds } from "../shared/rule-ids.js";
import { applyIgnoredIssues, ignoreRuleFor } from "../shared/ignored-issues.js";
import { buildReportDelta, currentFingerprints, reportIssueFingerprints } from "../shared/report-delta.js";
import { SCORING_METHOD, scoreFindings } from "../shared/fix-patterns.js";
import { FIXTURES, SITES } from "./support/accuracy-corpus.mjs";
import { corpusEngine, runFixture, startCorpus } from "./support/accuracy-harness.mjs";

const finding = (title, extra = {}) => ({
  type: "content",
  severity: "warning",
  title,
  pageUrl: "https://example.com/a",
  ...extra
});
const report = (id, findings, extra = {}) => ({
  id,
  url: "https://example.com/",
  score: scoreFindings(findings),
  findings,
  ...extra
});

test("every check the audit code can raise has one rule id, and the registry matches the catalogue", async () => {
  assert.deepEqual(
    syncRuleIds(await scanChecks(), REGISTRY),
    REGISTRY,
    "shared/rule-ids.json is stale: run `node server/check-catalogue.js`"
  );
  const ids = REGISTRY.rules.map((rule) => rule.id);
  assert.equal(new Set(ids).size, ids.length, "rule ids are unique");
  for (const id of ids) assert.match(id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/, id);
  for (const check of CHECK_CATALOGUE)
    assert.ok(
      REGISTRY.rules.some((rule) => rule.title.toLowerCase() === check.title.toLowerCase()),
      `${check.title} has an id`
    );
  assert.ok(!REGISTRY.retired?.some((rule) => ids.includes(rule.id)), "a retired id is never reused");
});

test("a page-specific finding gets its check's id; an unregistered title keeps its title key", () => {
  assert.equal(ruleIdFor("Missing or weak title on /pricing"), "missing-or-weak-title");
  assert.equal(ruleIdFor("Missing or weak title on home"), "missing-or-weak-title");
  assert.equal(ruleIdFor("Cloudflare blocked the check"), "check-blocked-by-a-firewall");
  assert.equal(ruleIdFor({ ruleId: "missing-or-weak-title", title: "Anything at all" }), "missing-or-weak-title");
  assert.equal(ruleIdFor({ ruleId: "not-a-rule", title: "Missing or weak title" }), "missing-or-weak-title");
  assert.equal(ruleKey("A brand new kind of problem on /a"), "title:a brand new kind of problem");
});

test("rewording a check keeps its id: the old title becomes an alias that old reports still match", () => {
  const checks = REGISTRY.rules.filter((rule) => !rule.manual).map((rule) => ({ title: rule.title }));
  const renamed = checks.map((check) =>
    check.title === "Missing or weak title" ? { title: "Page title is missing or too short" } : check
  );
  const registry = syncRuleIds(renamed, REGISTRY, [["Missing or weak title", "Page title is missing or too short"]]);
  const rule = registry.rules.find((item) => item.id === "missing-or-weak-title");
  assert.deepEqual(rule.aliases, ["Missing or weak title"]);
  assert.equal(registry.version, REGISTRY.version, "a rename is not a new check");
  const index = ruleIndex(registry);
  assert.equal(index.ruleIdFor("Missing or weak title on /a"), "missing-or-weak-title", "an old report");
  assert.equal(index.ruleIdFor("Page title is missing or too short on /a"), "missing-or-weak-title", "a new report");

  const added = syncRuleIds([...checks, { title: "A check added today" }], REGISTRY);
  assert.equal(added.version, REGISTRY.version + 1);
  assert.equal(added.rules.find((item) => item.title === "A check added today").since, REGISTRY.version + 1);
  const dropped = syncRuleIds(checks.slice(1), REGISTRY);
  assert.ok(
    dropped.retired.some((item) => item.title === checks[0].title),
    "a dropped check's id stays reserved"
  );
});

test("when a check is reworded, an ignore rule saved on the old wording still hides it and the delta calls it still open", () => {
  const before = finding("Missing or weak title on /a", { id: "f1" });
  const after = finding("Page title is missing or too short on /a", { id: "f1", ruleId: "missing-or-weak-title" });
  const rule = ignoreRuleFor(stampRuleIds([{ ...before }])[0], {});
  assert.equal(rule.ruleId, "missing-or-weak-title");
  const hidden = applyIgnoredIssues(report("new", [after, finding("Missing H1 on /a")]), [rule]);
  assert.deepEqual(
    hidden.ignoredFindings.map((item) => item.title),
    ["Page title is missing or too short on /a"]
  );

  const legacyRule = { pattern: "Missing or weak title", pageUrl: "", note: "" };
  assert.equal(applyIgnoredIssues(report("new", [after]), [legacyRule]).findings.length, 0, "a rule saved before ids");

  const delta = buildReportDelta(report("new", [after]), report("old", [before]));
  assert.equal(delta.summary.fixedIssuesCount, 0);
  assert.equal(delta.summary.newIssuesCount, 0);
  assert.equal(delta.summary.persistentIssuesCount, 1);
  assert.deepEqual(reportIssueFingerprints(report("new", [after])), reportIssueFingerprints(report("old", [before])));
  assert.ok(currentFingerprints(reportIssueFingerprints(report("new", [after]))));
  assert.equal(currentFingerprints(["0a1b2c3d"]), null, "fingerprints taken from titles are recomputed, not compared");
});

test("a problem only a newer check can find is labelled a new check, not a regression", () => {
  const known = finding("Missing or weak title on /a");
  const fresh = finding("Missing H1 on /a");
  assert.ok(ruleIdFor(fresh), "fixture uses a registered check");
  const older = report("old", [known], { rulesVersion: RULES_VERSION });
  const same = buildReportDelta(report("new", [known, fresh], { rulesVersion: RULES_VERSION }), older);
  assert.equal(same.summary.newIssuesCount, 1, "a check that existed last time: a real new problem");
  assert.equal(same.summary.newCheckIssuesCount, 0);

  const sinceToday = (id) => (id === ruleIdFor(fresh) ? RULES_VERSION + 1 : 1);
  const delta = buildReportDelta(report("new", [known, fresh]), older, { ruleSince: sinceToday });
  assert.equal(delta.summary.newIssuesCount, 0, "not counted as new on the site");
  assert.equal(delta.summary.newCheckIssuesCount, 1);
  assert.equal(delta.newCheckIssues[0].newCheck, true);
  assert.equal(delta.newCheckIssues[0].ruleId, ruleIdFor(fresh));
  const caughtUp = buildReportDelta(
    report("newer", [known, fresh]),
    report("new", [known, fresh], { rulesVersion: RULES_VERSION + 1 }),
    { ruleSince: sinceToday }
  );
  assert.equal(caughtUp.summary.persistentIssuesCount, 2, "next time it is just still open");
});

test("reports are stamped with the rule set and scoring method, and findings with their rule ids", async () => {
  const corpus = await startCorpus(SITES);
  try {
    const fixture = FIXTURES.find((item) => !item.outcome);
    const { report: audited } = await runFixture(corpusEngine(), fixture, corpus.origins);
    assert.equal(audited.rulesVersion, RULES_VERSION);
    assert.equal(audited.scoringMethod, SCORING_METHOD);
    const scored = audited.findings.filter((item) => item.severity !== "good");
    assert.ok(scored.length > 0);
    for (const item of scored) assert.equal(item.ruleId, ruleIdFor({ title: item.title }), item.title);
    const unstamped = audited.findings.map((item) => ({ ...item, ruleId: undefined }));
    assert.equal(scoreFindings(unstamped), audited.score, "a report saved before rule ids keeps its score");
  } finally {
    corpus.close();
  }
});

test("a finding that counts what it found has the same rule id for one and for several", () => {
  for (const [one, several] of [
    ["A service page has no matching category", "3 service pages have no matching category"],
    ["A category", "2 categories"],
    ["A service page asks only", "4 service pages ask only"],
    ["A service-in-town page is", "5 service-in-town pages are"],
    ["A rival is", "2 rivals are"]
  ]) {
    const rule = REGISTRY.rules.find((item) => item.title.startsWith(`${one} `));
    const rest = rule.aliases[0].slice(rule.aliases[0].indexOf(several.slice(2)) + several.length - 2);
    assert.equal(ruleIdFor(rule.title), rule.id, rule.title);
    assert.equal(ruleIdFor(`${several}${rest}`), rule.id, several);
  }
});
