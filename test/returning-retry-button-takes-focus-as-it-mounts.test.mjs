import assert from "node:assert/strict";
import { test } from "node:test";

const frames = [];
const body = {};
globalThis.document = { activeElement: body, body, querySelector: () => null };
globalThis.window = { requestAnimationFrame: (callback) => frames.push(callback) };

const { retryKeepingFocus, takeRetryFocus } = await import("../src/lib/focus-revealed.js");

const element = (parentElement, extra) => ({
  parentElement,
  tagName: "SECTION",
  isConnected: true,
  textContent: "Try again",
  matches: () => true,
  hasAttribute: () => true,
  contains: (node) => node.parentElement === parentElement,
  focus() {
    document.activeElement = this;
  },
  ...extra
});

test("a retry button that returns after a failed load has focus before the next frame can run", async () => {
  const heading = element(null);
  const section = element(null, { querySelector: () => heading });
  section.contains = (node) => node.parentElement === section;
  const pressed = element(section);
  let pressedOnce = () => {};
  const started = new Promise((resolve) => (pressedOnce = resolve));
  retryKeepingFocus(pressed, () => pressedOnce());
  await started;
  pressed.isConnected = false;

  const returned = element(section);
  takeRetryFocus(returned);
  while (frames.length) frames.shift()();

  assert.equal(document.activeElement, returned);
});
