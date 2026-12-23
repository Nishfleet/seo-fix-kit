import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { app } from "../worker/index.js";
import { OUTPUT, probeFor, routeTable } from "../server/generate-route-table.js";

const parse = (text) =>
  new Map(
    text
      .trim()
      .split("\n")
      .map((line) => line.split(" <- "))
  );

const recorded = parse(readFileSync(OUTPUT, "utf8"));
const { text, duplicates } = routeTable(app);
const current = parse(text);

test("every recorded endpoint is still served", () => {
  const missing = [...recorded.keys()].filter((key) => !current.has(key));
  assert.deepEqual(missing, [], "an endpoint disappeared. If that is intended, run npm run routes");
});

test("every recorded request still runs the same middleware and handlers, in the same order", () => {
  const changed = [...recorded]
    .filter(([key, chain]) => current.has(key) && current.get(key) !== chain)
    .map(([key, chain]) => `${key}\n  was: ${chain}\n  now: ${current.get(key)}`);
  assert.deepEqual(changed, [], "a request now reaches different code. If that is intended, run npm run routes");
});

test("no endpoint is registered twice", () => {
  assert.deepEqual(duplicates, []);
});

test("a sample request for each endpoint reaches that endpoint", () => {
  assert.equal(probeFor("/api/reports/:id/comments/:commentId"), "/api/reports/p1/comments/p1");
  assert.equal(probeFor("/r/:file{.+\\.pdf}"), "/r/ab12.pdf");
  assert.equal(probeFor("/portal/*"), "/portal/x");
  const unmatched = [...current.keys()].filter((key) => {
    const path = key.replace(/^[A-Z]+ /, "");
    return !current
      .get(key)
      .split(" > ")
      .some((entry) => entry === path || entry.endsWith(` ${path}`));
  });
  assert.deepEqual(unmatched, [], "these sample requests never reach their own route");
});
