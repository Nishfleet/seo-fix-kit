import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { forCount } from "../shared/for-count.js";
import { unwordedCounts } from "./support/unworded-counts.mjs";

const SERVER_WRITTEN_PANEL_TEXT = [
  "consent-gap",
  "google-ads-audit",
  "growth-opportunities",
  "keyword-rank-audit",
  "paid-ads",
  "search-data",
  "search-opportunities",
  "traffic-alerts"
].map((name) => `shared/${name}.js`);

const NOT_A_COUNTED_NOUN = {};

const inApp = (dir) =>
  readdirSync(new URL(`../${dir}`, import.meta.url), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return /^src\/pages\/(admin|home)$/.test(path) ? [] : inApp(path);
    return /\.jsx?$/.test(entry.name) ? [path] : [];
  });

test("a count of exactly one takes the singular wording, as a number or a numeric string", () => {
  assert.equal(forCount(1, "click", "clicks"), "click");
  assert.equal(forCount("1", "click", "clicks"), "click");
  for (const other of [0, 2, -1, 1.5, "1,000", undefined]) assert.equal(forCount(other, "click", "clicks"), "clicks");
});

test("no app or report panel text writes a plural noun after a count that can be one", () => {
  const unworded = [...inApp("src"), ...SERVER_WRITTEN_PANEL_TEXT].flatMap((path) =>
    unwordedCounts(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"))
      .filter((pair) => !NOT_A_COUNTED_NOUN[path]?.includes(pair))
      .map((pair) => `${path}: ${pair}`)
  );
  assert.deepEqual(unworded, [], "word each of these with forCount from shared/for-count.js");
});

test("the scan reads counts written in templates, page text and string joins", () => {
  assert.deepEqual(unwordedCounts("const a = `${row.clicks} organic clicks`;"), ["row.clicks clicks"]);
  assert.deepEqual(unwordedCounts("const a = <p>{formatCount(total)} <b>x</b> {rows.length} pages</p>;"), [
    "rows.length pages"
  ]);
  assert.deepEqual(unwordedCounts("const a = <p><strong>{total}</strong> searches a month</p>;"), ["total searches"]);
  assert.deepEqual(unwordedCounts('const a = days + " days";'), ["days days"]);
  assert.deepEqual(unwordedCounts('const a = forCount(n, "1 page", `${n} pages`);'), []);
  assert.deepEqual(unwordedCounts("const a = n === 1 ? \"1 page\" : `${n} pages`;"), []);
});
