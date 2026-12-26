import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import { retryOnceEmails, sendOnce, stuckEmailAlerts } from "../worker/lib/once-email.js";
import { createTestD1 } from "./support/d1.mjs";

const NOW = Date.parse("2026-03-01T00:00:00Z");
const HOUR = 3_600_000;
const noWait = async () => {};
const MESSAGE = { to: "buyer@acme.dev", subject: "Receipt", text: "Paid", html: "<p>Paid</p>" };

const refusal = (code) => Object.assign(new Error(code), { code });

function setup(script) {
  const db = createTestD1();
  const accepted = [];
  let step = 0;
  const env = {
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <hello@seofixkit.com>",
    WAITLIST_DB: db,
    EMAIL: {
      send: async (message) => {
        const next = script[step++] || "ok";
        if (next === "rate") throw refusal("E_RATE_LIMIT_EXCEEDED");
        if (next === "bad") throw refusal("E_VALIDATION_ERROR");
        if (next === "lost") throw new Error("connection lost");
        accepted.push(message);
        if (next === "accepted-then-lost") throw new Error("connection lost");
        return { messageId: `m${accepted.length}` };
      }
    }
  };
  return { db, env, accepted };
}

const send = (env, now = NOW) => sendOnce(env, { key: "k1", message: MESSAGE }, { wait: noWait, now });
const statusOf = async (db) => (await db.prepare("SELECT status, message_json FROM once_emails").first()) || {};

test("however sends fail and however often they are asked for again, one key reaches the provider once", async () => {
  const outcome = fc.constantFrom("ok", "rate", "bad", "lost", "accepted-then-lost");
  await fc.assert(
    fc.asyncProperty(
      fc.array(outcome, { maxLength: 12 }),
      fc.array(fc.constantFrom("ask", "tick"), { maxLength: 8 }),
      async (script, actions) => {
        const { env, accepted } = setup(script);
        let now = NOW;
        await send(env, now);
        for (const action of actions) {
          now += 13 * HOUR;
          if (action === "ask") await send(env, now);
          else await retryOnceEmails(env, { now });
        }
        assert.ok(accepted.length <= 1, `${accepted.length} copies`);
      }
    ),
    { numRuns: 60 }
  );
});

test("a refused send is kept and goes out on a later run, and its body is then cleared", async () => {
  const { db, env, accepted } = setup(["rate", "rate", "rate"]);
  assert.equal((await send(env)).status, "queued");
  await retryOnceEmails(env, { now: NOW + HOUR });
  assert.equal(accepted.length, 1);
  assert.deepEqual(await statusOf(db), { status: "sent", message_json: "" });
});

test("a send with no clear answer is never resent and raises an alert", async () => {
  const { db, env, accepted } = setup(["accepted-then-lost"]);
  assert.equal((await send(env)).status, "unknown");
  await retryOnceEmails(env, { now: NOW + HOUR });
  await send(env, NOW + 2 * HOUR);
  assert.equal(accepted.length, 1);
  assert.equal((await statusOf(db)).status, "unknown");
  assert.equal((await stuckEmailAlerts(env, NOW + HOUR)).length, 1);
});

test("a send cut off midway is marked unknown, not sent again", async () => {
  const { db, env, accepted } = setup(["ok"]);
  await send(env);
  await db.prepare("UPDATE once_emails SET status = 'sending'").run();
  await retryOnceEmails(env, { now: NOW + HOUR });
  assert.equal((await statusOf(db)).status, "unknown");
  assert.equal(accepted.length, 1);
});

test("a send still refused after three days is given up and raises an alert", async () => {
  const { db, env, accepted } = setup(Array(40).fill("rate"));
  await send(env);
  for (let hour = 13; hour <= 91; hour += 13) await retryOnceEmails(env, { now: NOW + hour * HOUR });
  assert.equal((await statusOf(db)).status, "failed");
  assert.equal(accepted.length, 0);
  assert.equal((await stuckEmailAlerts(env, NOW + 92 * HOUR)).length, 1);
});
