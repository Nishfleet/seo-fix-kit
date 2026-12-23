import assert from "node:assert/strict";
import test from "node:test";
import { nextTabIndex } from "../src/lib/tablist-keys.js";

test("arrow keys move along a tab row and wrap at the ends", () => {
  assert.equal(nextTabIndex({ key: "ArrowRight", index: 0, count: 3 }), 1);
  assert.equal(nextTabIndex({ key: "ArrowRight", index: 2, count: 3 }), 0);
  assert.equal(nextTabIndex({ key: "ArrowLeft", index: 0, count: 3 }), 2);
  assert.equal(nextTabIndex({ key: "Home", index: 2, count: 3 }), 0);
  assert.equal(nextTabIndex({ key: "End", index: 0, count: 3 }), 2);
});

test("right-to-left rows flip the arrows, vertical rows use up and down", () => {
  assert.equal(nextTabIndex({ key: "ArrowRight", index: 1, count: 3, rtl: true }), 0);
  assert.equal(nextTabIndex({ key: "ArrowDown", index: 0, count: 3, vertical: true }), 1);
  assert.equal(nextTabIndex({ key: "ArrowRight", index: 0, count: 3, vertical: true }), -1);
});

test("other keys and single tabs do nothing", () => {
  assert.equal(nextTabIndex({ key: "Enter", index: 0, count: 3 }), -1);
  assert.equal(nextTabIndex({ key: "ArrowRight", index: 0, count: 1 }), -1);
  assert.equal(nextTabIndex({ key: "ArrowRight", index: -1, count: 3 }), -1);
});
