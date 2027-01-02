import assert from "node:assert/strict";
import test from "node:test";
import { scanChecks } from "../server/check-catalogue.js";
import { ROOT_PUBLIC_PATHS } from "../shared/audit-engine.js";
import { CHECK_AREAS, CHECK_CATALOGUE, RAISED_CHECKS } from "../shared/check-catalogue.js";
import { ISSUE_SLUGS } from "../shared/issue-match.js";
import { structuredDataProblems } from "../shared/site-audit-rules.js";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const ctx = { waitUntil() {}, passThroughOnException() {} };
const get = (path) => app.fetch(new Request(`https://seofixkit.com${path}`), { WAITLIST_DB: createTestD1() }, ctx);

test("the published check catalogue is exactly what the audit code can raise", async () => {
  assert.deepEqual(
    RAISED_CHECKS,
    await scanChecks(),
    "shared/check-catalogue.json is stale: run `node server/check-catalogue.js`"
  );
  assert.ok(CHECK_CATALOGUE.length >= 300, `only ${CHECK_CATALOGUE.length} checks`);
  const areas = new Set(CHECK_AREAS.map((area) => area.id));
  const titles = new Set();
  for (const check of CHECK_CATALOGUE) {
    assert.ok(areas.has(check.area), `${check.title} has a known area`);
    assert.ok(["critical", "warning", "notice"].includes(check.severity));
    assert.ok(!titles.has(check.title.toLowerCase()), `${check.title} is listed once`);
    titles.add(check.title.toLowerCase());
    if (check.issue) assert.ok(ISSUE_SLUGS.includes(check.issue));
  }
});

test("/checks shows the real count, every check, valid schema, and JSON and Markdown twins", async () => {
  assert.ok(ROOT_PUBLIC_PATHS.includes("/checks"));
  const html = await (await get("/checks")).text();
  assert.match(html, new RegExp(`${CHECK_CATALOGUE.length} checks, counted and listed`));
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.deepEqual(structuredDataProblems(blocks), []);
  const json = await (await get("/checks.json")).json();
  assert.equal(json.total, CHECK_CATALOGUE.length);
  assert.equal(json.checks.length, CHECK_CATALOGUE.length);
  assert.equal(json.severities.critical + json.severities.warning + json.severities.notice, json.total);
  const markdown = await (await get("/checks.md")).text();
  assert.equal(markdown.split("\n").filter((line) => line.startsWith("- ")).length, CHECK_CATALOGUE.length);
  assert.match(await (await get("/issues")).text(), /href="https:\/\/seofixkit\.com\/checks"/);
});
