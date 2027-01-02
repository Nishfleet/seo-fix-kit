import assert from "node:assert/strict";
import test from "node:test";
import { ruleChecks } from "../server/check-catalogue.js";
import { CHECK_CATALOGUE, RAISED_CHECKS, checkName } from "../shared/check-catalogue.js";
import { PAGESPEED_OPPORTUNITY_CHECKS, pageSpeedOpportunityIds } from "../shared/audit/pagespeed.js";
import { listingStatusFindings } from "../shared/gbp-status.js";
import { ADS_ACCOUNT_TITLES } from "../shared/google-ads-audit.js";
import { ISSUE_SLUGS } from "../shared/issue-match.js";
import { ruleIndex } from "../shared/rule-ids.js";
import { FIXTURES, SITES } from "./support/accuracy-corpus.mjs";
import { corpusEngine, runFixture, startCorpus } from "./support/accuracy-harness.mjs";

const listed = ruleIndex({ rules: RAISED_CHECKS.map(({ title }) => ({ id: title, title, since: 1 })) });

test("every problem the audit reports on the sample sites is a listed check", async () => {
  const corpus = await startCorpus(SITES);
  const unlisted = new Set();
  let reported = 0;
  try {
    const engine = corpusEngine();
    for (const fixture of FIXTURES) {
      const { issues } = await runFixture(engine, fixture, corpus.origins);
      for (const { severity, title } of issues) {
        if (!["critical", "warning", "notice"].includes(severity)) continue;
        reported += 1;
        if (!listed.ruleIdFor(title)) unlisted.add(title);
      }
    }
  } finally {
    await corpus.close();
  }
  assert.ok(reported > 100, `only ${reported} problems were reported`);
  assert.deepEqual([...unlisted], []);
});

test("problems built from a table of titles are each a listed check", () => {
  const titles = new Set(RAISED_CHECKS.map((check) => check.title));
  for (const title of Object.values(ADS_ACCOUNT_TITLES)) assert.ok(titles.has(title), title);
  const states = ["suspended", "disabled", "guidelines", "unverified", "pending", "waiting", "duplicate"];
  const names = new Set(CHECK_CATALOGUE.map((check) => checkName(check.title)));
  const findings = listingStatusFindings(states.map((state) => ({ state })));
  assert.ok(findings.length === states.length, `${findings.length} listing states`);
  for (const { title } of findings)
    assert.ok(
      [...names].some((name) => name.toLowerCase() === title.toLowerCase()),
      title
    );
  const audits = new Proxy({}, { get: () => ({ scoreDisplayMode: "numeric" }) });
  for (const id of pageSpeedOpportunityIds(audits))
    assert.ok(titles.has(PAGESPEED_OPPORTUNITY_CHECKS[id]), `${id} has a check`);
});

test("every issue library entry has a check in the catalogue", () => {
  const covered = new Set(CHECK_CATALOGUE.map((check) => check.issue));
  assert.deepEqual(
    ISSUE_SLUGS.filter((slug) => !covered.has(slug)),
    []
  );
});

test("a finding with a conditional or forwarded title and severity is listed, and an unreadable one stops the build", () => {
  const read = (source) => ruleChecks(new Map([["sample.js", source]]));
  const helper = "const finding = (severity, title) => ({ severity, title });\n";
  assert.deepEqual(
    read(`${helper}const warn = (title) => finding("warning", title);
      finding(page.empty ? "critical" : "warning", "Conditional severity");
      finding(down ? "critical" : "notice", down ? "Site is down" : "Site is slow");
      warn("Forwarded title");`).map(({ name, severity }) => `${severity} ${name}`),
    [
      "critical Conditional severity",
      "warning Conditional severity",
      "critical Site is down",
      "notice Site is slow",
      "warning Forwarded title"
    ]
  );
  assert.throws(() => read(`${helper}finding("warning", page.heading);`), /cannot name.*\nsample\.js: page\.heading/);
});
