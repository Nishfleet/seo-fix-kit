import assert from "node:assert/strict";
import test from "node:test";
import { ApiError, apiFetch } from "../src/api.js";
import { loadErrorText } from "../src/lib/load-error.js";

test("a server failure shows plain words naming what didn't load, never the server's text", () => {
  const failure = new ApiError("boom", { status: 500, payload: { error: "boom" } });
  assert.equal(loadErrorText(failure, "your clients"), "We couldn’t load your clients. Try again.");
  assert.equal(loadErrorText(failure), "This didn’t load. Try again.");
  assert.equal(loadErrorText(new TypeError("x is undefined"), "your sites"), "We couldn’t load your sites. Try again.");
  assert.equal(loadErrorText(null), "This didn’t load. Try again.");
});

test("a load error keeps the request's own fallback words when no subject is named", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ ok: false, error: "boom" }), { status: 502 });
  try {
    const failure = await apiFetch("/api/reports", { fallbackError: "Your reports didn’t load. Try again." }).catch(
      (error) => error
    );
    assert.equal(failure.message, "boom");
    assert.equal(loadErrorText(failure), "Your reports didn’t load. Try again.");
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("a refusal (4xx) and our own offline line still show as written", () => {
  const refused = new ApiError("Clients come with the Agency plan.", { status: 403 });
  assert.equal(loadErrorText(refused, "your clients"), "Clients come with the Agency plan.");
  const offline = new ApiError("We couldn’t reach SEO Fix Kit. Check your connection and try again.", { status: 0 });
  assert.match(loadErrorText(offline, "your clients"), /couldn’t reach SEO Fix Kit/);
});
