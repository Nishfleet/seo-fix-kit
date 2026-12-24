import assert from "node:assert/strict";
import test from "node:test";
import { fitColumns, trackMin } from "../src/pages/report/fit-columns.js";

const COLUMNS = [
  { key: "page", width: "minmax(160px, 1.4fr)", always: true },
  { key: "score", width: "60px", always: true },
  { key: "problems", width: "76px", always: true },
  { key: "h1", width: "minmax(160px, 1.2fr)" },
  { key: "words", width: "64px" }
];
const keys = (list) => list.map((column) => column.key);

test("a grid track's narrowest width is its pixel minimum", () => {
  assert.equal(trackMin("64px"), 64);
  assert.equal(trackMin("minmax(160px, 1.4fr)"), 160);
  assert.equal(trackMin("1fr"), 0);
});

test("the Pages table keeps every column when they fit, or when the width is unknown", () => {
  assert.deepEqual(keys(fitColumns(COLUMNS, 1100, 24).shown), keys(COLUMNS));
  assert.deepEqual(keys(fitColumns(COLUMNS, 0, 24).shown), keys(COLUMNS));
});

test("the Pages table drops Words first, then H1, and never the page, score or problems", () => {
  const mid = fitColumns(COLUMNS, 564, 24);
  assert.deepEqual(keys(mid.shown), ["page", "score", "problems", "h1"]);
  assert.deepEqual(keys(mid.hidden), ["words"]);
  const narrow = fitColumns(COLUMNS, 400, 24);
  assert.deepEqual(keys(narrow.shown), ["page", "score", "problems"]);
  assert.deepEqual(keys(narrow.hidden), ["h1", "words"]);
  assert.deepEqual(keys(fitColumns(COLUMNS, 100, 24).shown), ["page", "score", "problems"]);
});

test("what the Pages table keeps always fits the room it measured", () => {
  for (let room = 380; room <= 1200; room += 7) {
    const { shown } = fitColumns(COLUMNS, room, 24);
    const need = shown.reduce((sum, column) => sum + trackMin(column.width), 0) + 24 * (shown.length - 1);
    assert.ok(need <= room, `${room}: ${need}`);
  }
});
