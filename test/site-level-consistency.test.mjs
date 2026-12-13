import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { SITES } from "./support/accuracy-corpus.mjs";
import { corpusEngine, startCorpus } from "./support/accuracy-harness.mjs";

const PAGE_LABEL = / on (?:home|\/\S*)$/;

const PAGE_SCOPED = new Set([
  "Analytics tag is missing on some pages",
  "AI Answer Readiness: helpful structured data was not proven"
]);

const siteLevel = (report) =>
  report.findings
    .filter((finding) => !PAGE_LABEL.test(finding.title) && !PAGE_SCOPED.has(finding.title))
    .map((finding) => `[${finding.severity}] ${finding.title} :: ${finding.evidence || ""}`)
    .sort();

let corpus;
const engine = corpusEngine();
before(async () => {
  corpus = await startCorpus(SITES);
});
after(() => corpus?.close());

const audit = (site, path) => engine.auditUrl(`${corpus.origins[site]}${path}`, { maxPages: 1, skipCompetitors: true });

for (const site of ["site-consistency", "clean", "shopify-like", "wordpress-like"]) {
  test(`${site}: checking /pricing gives the same site-level findings as checking /`, async () => {
    const [home, pricing] = await Promise.all([audit(site, "/"), audit(site, "/pricing")]);
    const fromHome = siteLevel(home);
    assert.ok(fromHome.length >= 3, "the site has site-level findings to compare");
    assert.deepEqual(siteLevel(pricing), fromHome);
    assert.deepEqual(pricing.crawlerAccess.sitemaps, home.crawlerAccess.sitemaps, "the same sitemaps are found");
    for (const finding of pricing.findings) {
      assert.doesNotMatch(finding.title, / on home$/, "a finding about /pricing never calls it the homepage");
    }
  });
}

test("site-level findings that depend on the homepage are read from the homepage", async () => {
  const pricing = await audit("site-consistency", "/pricing");
  const titles = pricing.findings.map((finding) => finding.title);

  for (const wrong of [/^No favicon/, /^No analytics tag found/, /llms\.txt isn't linked/]) {
    assert.ok(!titles.some((title) => wrong.test(title)), `${wrong} must not come from /pricing alone`);
  }

  const fromHome = await audit("site-consistency", "/");
  const menu = (report) => report.findings.filter((finding) => /menu/i.test(finding.title)).map((f) => f.title);
  assert.deepEqual(menu(pricing), menu(fromHome));
  assert.ok(menu(pricing).length, "the missing pricing link in the menu is reported");
});
