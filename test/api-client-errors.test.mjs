import assert from "node:assert/strict";
import test from "node:test";
import { apiRequest } from "../src/api.js";

test("a network failure comes back as an error the panel can show, not a stuck button", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new TypeError("Failed to fetch");
  };
  try {
    const result = await apiRequest("/api/anything");
    assert.equal(result.ok, false);
    assert.equal(result.status, 0);
    assert.match(result.payload.error, /couldn’t reach SEO Fix Kit/);
    globalThis.fetch = async () => {
      throw new DOMException("stopped", "AbortError");
    };
    await assert.rejects(apiRequest("/api/anything"), { name: "AbortError" });
  } finally {
    globalThis.fetch = realFetch;
  }
});
