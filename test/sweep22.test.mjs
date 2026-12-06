import assert from "node:assert/strict";
import test from "node:test";
import { apiRequest } from "../src/api.js";
import { uptimeDetail } from "../src/lib/labels.js";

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

test("downtime alerts are offered with Pro or Agency, not a one-time Fix Pack", () => {
  assert.match(uptimeDetail({}, false), /Pro or Agency Workspace/);
  assert.doesNotMatch(uptimeDetail({}, false), /Fix Pack/);
});
