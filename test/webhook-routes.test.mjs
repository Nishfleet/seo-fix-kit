import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../worker/index.js";
import { WEBHOOK_PATHS } from "../worker/routers/webhooks.js";

const NOT_JSON = "The request body is not valid JSON. Send a JSON object.";

test("every webhook endpoint is served by the webhooks router", () => {
  const served = [
    ...new Set(
      app.routes
        .filter((entry) => entry.method === "POST" && entry.path.startsWith("/api/webhooks/"))
        .map((entry) => entry.path)
    )
  ].sort();
  assert.deepEqual(served, [...WEBHOOK_PATHS].sort());
});

test("a webhook with a body that isn't JSON reaches its handler, which checks the signature on the raw body", async () => {
  for (const path of WEBHOOK_PATHS) {
    const response = await app.fetch(
      new Request(`https://seofixkit.com${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{not json"
      }),
      {},
      { waitUntil() {}, passThroughOnException() {} }
    );
    const body = await response.text();
    assert.ok(!body.includes(NOT_JSON), `${path} was stopped by the JSON body check`);
  }
});
