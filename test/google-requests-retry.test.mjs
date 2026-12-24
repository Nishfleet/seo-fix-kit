import assert from "node:assert/strict";
import test from "node:test";
import {
  GoogleApiError,
  canRetryGoogleRequest,
  listSearchConsoleSites,
  publishUrlNotification,
  retryAfterMs
} from "../worker/lib/google.js";

const SITES = { siteEntry: [{ siteUrl: "sc-domain:shop.example", permissionLevel: "siteOwner" }] };
const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

async function withFetch(answers, run) {
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), method: init?.method || "GET" });
    const answer = answers[Math.min(calls.length - 1, answers.length - 1)];
    if (answer instanceof Error) throw answer;
    return typeof answer === "function" ? answer() : answer.clone();
  };
  try {
    return { result: await run(), calls };
  } catch (error) {
    return { error, calls };
  } finally {
    globalThis.fetch = realFetch;
  }
}

test("a Google read that answers 503 once is retried and succeeds", async () => {
  const { result, calls } = await withFetch([json({ error: { status: "UNAVAILABLE" } }, 503), json(SITES)], () =>
    listSearchConsoleSites("token")
  );
  assert.equal(calls.length, 2);
  assert.deepEqual(result, [{ siteUrl: "sc-domain:shop.example", permissionLevel: "siteOwner" }]);
});

test("a dropped connection on a Google read is retried before it counts as Google not answering", async () => {
  const { result, calls } = await withFetch([new TypeError("network down"), json(SITES)], () =>
    listSearchConsoleSites("token")
  );
  assert.equal(calls.length, 2);
  assert.equal(result.length, 1);
});

test("a Google read gives up after three tries and reports Google's status", async () => {
  const { error, calls } = await withFetch([json({ error: { status: "UNAVAILABLE" } }, 503)], () =>
    listSearchConsoleSites("token")
  );
  assert.equal(calls.length, 3);
  assert.ok(error instanceof GoogleApiError);
  assert.equal(error.status, 503);
});

test("a 429 asking to wait longer than a few seconds is not retried in the request", async () => {
  const { error, calls } = await withFetch(
    [json({ error: { status: "RESOURCE_EXHAUSTED" } }, 429, { "retry-after": "60" })],
    () => listSearchConsoleSites("token")
  );
  assert.equal(calls.length, 1);
  assert.equal(error.status, 429);
});

test("a refused request (400) and a write such as an indexing notice are never retried", async () => {
  const refused = await withFetch([json({ error: { status: "INVALID_ARGUMENT" } }, 400)], () =>
    listSearchConsoleSites("token")
  );
  assert.equal(refused.calls.length, 1);
  const write = await withFetch([json({ error: { status: "UNAVAILABLE" } }, 503)], () =>
    publishUrlNotification("token", "https://shop.example/")
  );
  assert.equal(write.calls.length, 1);
  assert.equal(write.calls[0].method, "POST");
});

test("only reads and Google's read-only query endpoints count as safe to retry", () => {
  assert.ok(canRetryGoogleRequest("https://searchconsole.googleapis.com/webmasters/v3/sites", "GET"));
  assert.ok(
    canRetryGoogleRequest(
      "https://searchconsole.googleapis.com/webmasters/v3/sites/sc-domain%3Ashop.example/searchAnalytics/query",
      "POST"
    )
  );
  assert.ok(canRetryGoogleRequest("https://analyticsdata.googleapis.com/v1beta/properties/123:runReport", "POST"));
  assert.ok(canRetryGoogleRequest("https://searchconsole.googleapis.com/v1/urlInspection/index:inspect", "POST"));
  assert.ok(canRetryGoogleRequest("https://oauth2.googleapis.com/token", "POST"));
  assert.ok(!canRetryGoogleRequest("https://indexing.googleapis.com/v3/urlNotifications:publish", "POST"));
  assert.ok(!canRetryGoogleRequest("https://mybusinessbusinessinformation.googleapis.com/v1/locations/1", "PATCH"));
});

test("Retry-After is read as seconds or as a date", () => {
  const at = Date.parse("2026-12-24T10:00:00Z");
  assert.equal(retryAfterMs(new Response(null, { headers: { "retry-after": "2" } }), at), 2000);
  assert.equal(
    retryAfterMs(new Response(null, { headers: { "retry-after": "Thu, 24 Dec 2026 10:00:05 GMT" } }), at),
    5000
  );
  assert.equal(retryAfterMs(new Response(null), at), null);
});

test("no more than six Google requests are in flight at once from one worker", async () => {
  let active = 0;
  let peak = 0;
  const slow = async () => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, 20));
    active -= 1;
    return json(SITES);
  };
  const { result } = await withFetch([slow], () =>
    Promise.all(Array.from({ length: 15 }, () => listSearchConsoleSites("token")))
  );
  assert.equal(result.length, 15);
  assert.equal(peak, 6);
});

test("a Google read that timed out is not tried again, so a slow Google can't triple the wait", async () => {
  const timeout = new DOMException("The operation timed out.", "TimeoutError");
  const { error, calls } = await withFetch([timeout, json(SITES)], () => listSearchConsoleSites("token"));
  assert.equal(calls.length, 1);
  assert.equal(error.code, "network");
});
