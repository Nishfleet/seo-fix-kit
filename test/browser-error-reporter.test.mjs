import assert from "node:assert/strict";
import test from "node:test";

function fakeBrowser() {
  const beacons = [];
  const listeners = {};
  globalThis.window = {
    location: { href: "https://seofixkit.com/pricing", origin: "https://seofixkit.com", pathname: "/pricing" },
    addEventListener: (type, handler) => (listeners[type] = handler),
    fetch: async () => {}
  };
  globalThis.ErrorEvent = class ErrorEvent {};
  globalThis.document = { documentElement: { dataset: { look: "new" } } };
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { sendBeacon: (url, blob) => beacons.push({ url, blob }) }
  });
  return { beacons, listeners };
}

const ownCrash = () => {
  const error = new TypeError("Cannot read properties of undefined");
  error.stack = "TypeError: Cannot read\n    at Pay (https://seofixkit.com/assets/pricing-abc.js:1:2)";
  return error;
};

test("the browser sends our own crashes once each, at most three a page, and skips other sites' errors", async () => {
  const { beacons, listeners } = fakeBrowser();
  const { listenForClientErrors, rootErrorOptions } = await import(`../src/lib/error-reports.js?${Date.now()}`);
  listenForClientErrors();

  rootErrorOptions.onUncaughtError(ownCrash());
  rootErrorOptions.onUncaughtError(ownCrash());
  assert.equal(beacons.length, 1, "the same crash is sent once");
  assert.equal(beacons[0].url, "/api/client-errors");
  const sent = JSON.parse(await beacons[0].blob.text());
  assert.deepEqual(
    { kind: sent.kind, path: sent.path, look: sent.look },
    { kind: "react-uncaught", path: "/pricing", look: "new" }
  );

  const foreign = new Error("ad blocked");
  foreign.stack = "Error: ad blocked\n    at x (https://ads.example.net/tag.js:1:1)";
  listeners.unhandledrejection({ reason: foreign });
  listeners.error(
    Object.assign(new globalThis.ErrorEvent(), {
      message: "boom",
      error: new Error("boom"),
      filename: "chrome-extension://abc/content.js",
      lineno: 1,
      colno: 1
    })
  );
  assert.equal(beacons.length, 1, "errors from other sites' scripts are not ours to report");

  listeners.unhandledrejection({ reason: new Error("first") });
  listeners.unhandledrejection({ reason: new Error("second") });
  listeners.unhandledrejection({ reason: new Error("third") });
  assert.equal(beacons.length, 3, "a page sends at most three reports");
});
