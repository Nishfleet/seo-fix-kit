import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../worker/index.js";
import { sendTestAlert, syntheticOutcome } from "../server/smoke-production.mjs";
import { createTestD1 } from "./support/d1.mjs";

const TOKEN = "ops-test-token-0123456789";

/** @description Posts to /api/ops/test-alert on the real app with the given env, pushes answered by `pushAnswer`. */
async function testAlert(env, { token = TOKEN, pushAnswer = () => new Response("ok") } = {}) {
  const pushed = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    pushed.push({ url: String(url), body: String(init?.body || "") });
    return pushAnswer();
  };
  try {
    const response = await app.fetch(
      new Request("https://seofixkit.com/api/ops/test-alert", {
        method: "POST",
        headers: token ? { "x-ops-token": token } : {}
      }),
      { WAITLIST_DB: createTestD1(), SYNTHETIC_CHECK_TOKEN: TOKEN, ...env },
      { waitUntil() {}, passThroughOnException() {} }
    );
    return { status: response.status, body: await response.json(), pushed };
  } finally {
    globalThis.fetch = realFetch;
  }
}

test("a test alert goes out by push and email through the real alert path", async () => {
  const sent = [];
  const { status, body, pushed } = await testAlert({
    SEOFIXKIT_ADMIN_EMAIL: "founder@example.com",
    SEOFIXKIT_EMAIL_FROM: "hello@example.com",
    ALERT_NTFY_URL: "https://ntfy.sh/sfk-test-topic",
    EMAIL: { send: async (message) => sent.push(message) }
  });
  assert.equal(status, 200);
  assert.deepEqual(
    { ok: body.ok, pushed: body.pushed, emailed: body.emailed, pushTargets: body.pushTargets },
    { ok: true, pushed: 1, emailed: true, pushTargets: ["ntfy"] }
  );
  assert.match(pushed[0].body, /Test alert sent .* ops alerts reach you/);
  assert.equal(sent.length, 1);
});

test("a test alert answers 503 and says why when nothing can carry it", async () => {
  const none = await testAlert({});
  assert.equal(none.status, 503);
  assert.deepEqual(
    { ok: none.body.ok, pushed: none.body.pushed, emailed: none.body.emailed, emailSkipped: none.body.emailSkipped },
    { ok: false, pushed: 0, emailed: false, emailSkipped: "push_only" }
  );
  const refused = await testAlert(
    { ALERT_NTFY_URL: "https://ntfy.sh/sfk-test-topic" },
    { pushAnswer: () => new Response("no", { status: 500 }) }
  );
  assert.equal(refused.status, 503);
});

test("the test alert needs the ops token", async () => {
  assert.equal((await testAlert({}, { token: "" })).status, 404);
  assert.equal((await testAlert({}, { token: "wrong-token-wrong-token" })).status, 404);
});

test("the synthetic script's test-alert mode reports what carried the alert, and fails when nothing did", async () => {
  const answer = (status, body) => async (url, init) => {
    assert.equal(url, "https://seofixkit.com/api/ops/test-alert");
    assert.equal(init.headers["x-ops-token"], TOKEN);
    return Response.json(body, { status });
  };
  const ok = await sendTestAlert({
    base: "https://seofixkit.com",
    env: { OPS_TOKEN: TOKEN },
    fetcher: answer(200, { ok: true, pushed: 1, emailed: true, pushTargets: ["ntfy"], emailSkipped: "" })
  });
  assert.equal(ok, "pushed to 1 of ntfy; email sent");
  await assert.rejects(
    sendTestAlert({
      base: "https://seofixkit.com",
      env: { OPS_TOKEN: TOKEN },
      fetcher: answer(503, { ok: false, pushed: 0, emailed: false, pushTargets: [], emailSkipped: "push_only" })
    }),
    /no alert was delivered: pushed to 0 of none; email skipped \(push_only\)/
  );
  await assert.rejects(sendTestAlert({ base: "https://seofixkit.com", env: {} }), /SYNTHETIC_CHECK_TOKEN is unset/);
});

test("a synthetic run that can't record its results fails, even when every check passed", () => {
  const passing = [{ name: "home", ok: true }];
  assert.equal(syntheticOutcome({ reported: true, results: passing }).exitCode, 0);
  assert.equal(syntheticOutcome({ reported: true, results: [{ name: "home", ok: false }] }).exitCode, 0);
  const unrecorded = syntheticOutcome({ reported: false, results: passing });
  assert.equal(unrecorded.exitCode, 1);
  assert.match(unrecorded.line, /not recorded .* no alert can follow\. 0 of 1 check\(s\) failed/);
});
