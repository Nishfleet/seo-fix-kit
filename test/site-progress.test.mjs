import assert from "node:assert/strict";
import test from "node:test";
import { buildSiteProgress, homeSiteFields, weeklyScores } from "../shared/site-progress.js";

const row = (url, score, createdAt, pagesScanned) => ({ url, score, totalFindings: 3, createdAt, pagesScanned });

test("the latest whole-site audit sets the score, not an older page that was checked more often", () => {
  const [site] = buildSiteProgress([
    row("https://acme.example/test-page", 97, "2026-05-02T10:00:00Z", 1),
    row("https://acme.example/test-page", 95, "2026-05-01T10:00:00Z", 1),
    row("https://acme.example/test-page", 90, "2026-04-30T10:00:00Z", 1),
    row("https://acme.example/", 75, "2026-12-21T10:00:00Z", 40)
  ]);
  assert.equal(site.scoreNow, 75);
  assert.equal(site.url, "https://acme.example/");
  assert.equal(site.latestAt, "2026-12-21T10:00:00Z");
});

test("a newer one-page check doesn't replace the whole-site score or join its trend", () => {
  const [site] = buildSiteProgress([
    row("https://acme.example/", 70, "2026-12-01T10:00:00Z", 40),
    row("https://acme.example/", 75, "2026-12-21T10:00:00Z", 42),
    row("https://acme.example/", 99, "2026-12-22T10:00:00Z", 1),
    row("https://acme.example/pricing", 50, "2026-12-22T11:00:00Z", 1)
  ]);
  assert.equal(site.scoreNow, 75);
  assert.equal(site.checks, 2);
  assert.equal(site.scoreChange, 5);
  assert.equal(site.latestAt, "2026-12-22T11:00:00Z");
});

test("a site with only one-page checks still shows its newest one", () => {
  const [site] = buildSiteProgress([
    row("https://solo.example/a", 60, "2026-12-01T10:00:00Z", 1),
    row("https://solo.example/a", 61, "2026-12-02T10:00:00Z", 1),
    row("https://solo.example/b", 80, "2026-12-10T10:00:00Z", 1)
  ]);
  assert.equal(site.scoreNow, 80);
});

test("rows with an unknown page count from before counts were stored count as whole-site", () => {
  const [site] = buildSiteProgress([
    row("https://old.example/", 64, "2026-03-01T10:00:00Z", null),
    row("https://old.example/", 68, "2026-04-01T10:00:00Z", undefined),
    row("https://old.example/x", 99, "2026-02-01T10:00:00Z", 1)
  ]);
  assert.equal(site.scoreNow, 68);
  assert.equal(site.checks, 2);
});

test("Home's weekly line keeps the last score of each week and leaves weeks with no check empty", () => {
  const now = Date.parse("2026-12-22T12:00:00Z");
  const { weeklyFrom, weekly } = weeklyScores(
    [
      { score: 60, createdAt: "2026-12-07T09:00:00Z" },
      { score: 64, createdAt: "2026-12-10T09:00:00Z" },
      { score: 71, createdAt: "2026-12-21T09:00:00Z" },
      { score: 75, createdAt: "2026-12-22T09:00:00Z" },
      { score: 10, createdAt: "2025-01-01T09:00:00Z" }
    ],
    now
  );
  assert.equal(weekly.length, 52);
  assert.equal(weeklyFrom, "2025-12-29");
  assert.deepEqual(weekly.slice(-3), [64, null, 75]);
  assert.equal(weekly.filter((score) => score !== null).length, 2);
});

test("Home's site fields come from the latest report's summary, and are null when it has none", () => {
  const site = { host: "shop.example", points: [{ score: 70 }, { score: 75 }] };
  const filled = homeSiteFields(site, {
    pagesScanned: 412,
    critical: 3,
    warnings: 9,
    notices: 0,
    home: { pageStates: { critical: 2, warning: 5, fixed: 4 }, changes: null, topLosers: [] }
  });
  assert.equal(filled.scorePrev, 70);
  assert.equal(filled.pagesNow, 412);
  assert.equal(filled.notices, 0);
  assert.deepEqual(filled.pageStates, { critical: 2, warning: 5, fixed: 4 });
  const empty = homeSiteFields({ host: "shop.example", points: [{ score: 75 }] }, {});
  for (const key of ["scorePrev", "pagesNow", "critical", "pageStates", "changes", "topLosers"])
    assert.equal(empty[key], null, key);
});
