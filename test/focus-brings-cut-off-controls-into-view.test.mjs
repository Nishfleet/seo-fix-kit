import assert from "node:assert/strict";
import { test } from "node:test";
import { focusInPlace } from "../src/lib/focus-in-place.js";

const control = (top, bottom) => {
  const scrolled = [];
  return {
    scrolled,
    focus() {},
    getBoundingClientRect: () => ({ top, bottom, left: 16, right: 200, height: bottom - top }),
    scrollIntoView: (options) => scrolled.push(options.block)
  };
};

test("a control cut off by the edge of the screen is brought fully into view when focus lands on it", (t) => {
  globalThis.window = /** @type {any} */ ({ innerHeight: 664, innerWidth: 390 });
  t.after(() => delete globalThis.window);
  const cut = control(-11, 29);
  const whole = control(200, 240);
  focusInPlace(/** @type {any} */ (cut));
  focusInPlace(/** @type {any} */ (whole));
  assert.deepEqual(cut.scrolled, ["nearest"]);
  assert.deepEqual(whole.scrolled, []);
});
