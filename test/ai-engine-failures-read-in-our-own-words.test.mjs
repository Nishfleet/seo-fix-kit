import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ENGINE_FAILURE_TEXT,
  aiEngineErrorAlerts,
  askEngine,
  engineFailureText,
  storedEngineFailure
} from "../worker/lib/ai-answer-engines.js";
import { sendCitationAlerts } from "../worker/lib/ai-visibility-alerts.js";
import { createTestD1 } from "./support/d1.mjs";

const failWith = async (status, body) => {
  const caught = await askEngine(
    { AI_VISIBILITY_PERPLEXITY_API_KEY: "k", WAITLIST_DB: createTestD1() },
    { key: "perplexity", model: "sonar" },
    "q",
    async () => Response.json(body, { status })
  ).catch((error) => error);
  assert.ok(caught instanceof Error, `HTTP ${status} should fail`);
  return caught;
};

test("a provider's own error words never reach the customer, only what kind of failure it was", async () => {
  const vendor = { error: { message: "Your org acct_42 has exceeded its quota; key sk-live-abc revoked" } };
  const cases = [
    [401, ENGINE_FAILURE_TEXT.paused],
    [402, ENGINE_FAILURE_TEXT.paused],
    [403, ENGINE_FAILURE_TEXT.paused],
    [429, ENGINE_FAILURE_TEXT.busy],
    [400, ENGINE_FAILURE_TEXT.refused],
    [500, ENGINE_FAILURE_TEXT.down],
    [503, ENGINE_FAILURE_TEXT.down]
  ];
  for (const [status, expected] of cases) {
    const caught = await failWith(status, vendor);
    assert.match(caught.message, /acct_42/, "the raw words stay on the error, for our logs");
    assert.equal(engineFailureText(caught), expected, `HTTP ${status}`);
  }
  const failedRun = await failWith(200, { status: "failed", error: { message: "internal acct_42 trace" }, output: [] });
  assert.equal(engineFailureText(failedRun), ENGINE_FAILURE_TEXT.down);
});

test("our own failure words pass through, and anything unknown reads as a failed call", () => {
  const timeout = Object.assign(new Error("signal timed out"), { name: "TimeoutError" });
  assert.equal(engineFailureText(timeout), ENGINE_FAILURE_TEXT.timeout);
  const budget = Object.assign(new Error("AI answers are paused until the 1st."), { name: "AiBudgetError" });
  assert.equal(engineFailureText(budget), "AI answers are paused until the 1st.");
  assert.equal(engineFailureText(new TypeError("fetch failed: ECONNRESET 10.0.0.4")), ENGINE_FAILURE_TEXT.failed);
  assert.equal(engineFailureText(undefined), ENGINE_FAILURE_TEXT.failed);
});

test("answers saved before this change show our words in place of the provider's", () => {
  assert.equal(storedEngineFailure("HTTP 429: Rate limit reached for org-xyz"), ENGINE_FAILURE_TEXT.busy);
  assert.equal(storedEngineFailure("HTTP 401: Incorrect API key provided: sk-abc"), ENGINE_FAILURE_TEXT.paused);
  assert.equal(storedEngineFailure("HTTP 502"), ENGINE_FAILURE_TEXT.down);
  assert.equal(storedEngineFailure("Answer scraper returned 40501: login abc"), ENGINE_FAILURE_TEXT.down);
  assert.equal(storedEngineFailure("The answer came back empty."), "The answer came back empty.");
});

const addSamples = async (db, provider, errors, at) => {
  for (const error of errors)
    await db
      .prepare(
        `INSERT INTO ai_visibility_samples (run_id, item_index, site_id, provider, prompt, error, created_at) VALUES
          ('r', ?, 's', ?, 'q', ?, ?)`
      )
      .bind(Math.random(), provider, error, at)
      .run();
};

test("ops hear about an engine once a quarter of its answers fail on the provider's side in a day", async () => {
  const now = Date.parse("2026-12-24T12:00:00Z");
  const recent = new Date(now - 60 * 60 * 1000).toISOString();
  const old = new Date(now - 30 * 60 * 60 * 1000).toISOString();
  const db = createTestD1();
  await addSamples(db, "openai", [...Array(6).fill(ENGINE_FAILURE_TEXT.busy), ...Array(10).fill(null)], recent);
  await addSamples(
    db,
    "gemini",
    ["HTTP 503", ...Array(4).fill(ENGINE_FAILURE_TEXT.down), ...Array(30).fill(null)],
    recent
  );
  await addSamples(db, "claude", Array(5).fill("AI answers are paused until the 1st."), recent);
  await addSamples(db, "grok", Array(9).fill(ENGINE_FAILURE_TEXT.paused), old);
  await addSamples(db, "grok", [ENGINE_FAILURE_TEXT.paused, ENGINE_FAILURE_TEXT.paused, null], recent);
  const alerts = await aiEngineErrorAlerts({ WAITLIST_DB: db }, now);
  assert.deepEqual(
    alerts.map((alert) => alert.key),
    ["ai-engine-errors:openai"],
    "gemini is under a quarter, claude's are our own spend pause, grok has too few in the last day"
  );
  assert.match(alerts[0].line, /6 of 16 answers failed/);
});

test("a citation alert whose webhook delivery throws is logged with its run", async () => {
  const db = createTestD1();
  const env = {
    WAITLIST_DB: new Proxy(db, {
      get(target, key) {
        if (key !== "prepare") return Reflect.get(target, key);
        return (sql) => {
          if (sql.includes("api_webhooks")) throw new Error("webhook table locked");
          return target.prepare(sql);
        };
      }
    })
  };
  const logged = console.error;
  console.error = () => {};
  try {
    await sendCitationAlerts(env, { id: "run-7", site_id: "s", owner_email: "a@b.co" }, { brand: { host: "a.co" } }, [
      { source: "https://x.co/a", engine: "openai", prompt: "q" }
    ]);
  } finally {
    console.error = logged;
  }
  const rows = db.rows("SELECT path, message FROM server_errors");
  assert.deepEqual(
    rows.map((row) => row.path),
    ["ai-visibility:webhook:ai_visibility.citation_lost:run-7"]
  );
  assert.match(rows[0].message, /webhook table locked/);
});
