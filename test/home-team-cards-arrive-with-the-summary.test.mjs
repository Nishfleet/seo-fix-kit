import assert from "node:assert/strict";
import test from "node:test";
import worker from "../worker/index.js";
import { sha256Hex } from "../worker/lib/security.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.test";
const OWNER = "owner@example.com";
const MATE = "mate@example.com";
const DELAY_MS = 25;

async function world({ status, requirePasskey = false }) {
  const db = createTestD1();
  const now = new Date().toISOString();
  const token = `session-${crypto.randomUUID()}`;
  db.insert("beta_sessions", {
    token_hash: await sha256Hex(token),
    owner_email: MATE,
    access_mode: "self-serve",
    sign_in_method: "email-link",
    created_at: now,
    last_seen_at: now,
    expires_at: new Date(Date.now() + 3_600_000).toISOString()
  });
  db.insert("team_members", {
    id: "member-1",
    owner_email: OWNER,
    member_email: MATE,
    role: "editor",
    status,
    created_at: now,
    updated_at: now
  });
  if (requirePasskey)
    db.insert("workspace_security", { owner_email: OWNER, require_passkey: 1, updated_at: now, updated_by: OWNER });
  const summary = async () => {
    const response = await worker.fetch(
      new Request(`${ORIGIN}/api/account/summary`, { headers: { cookie: `__Host-sfk_session=${token}` } }),
      { WAITLIST_DB: db },
      { waitUntil() {}, passThroughOnException() {} }
    );
    assert.equal(response.status, 200);
    return response.json();
  };
  return { db, summary };
}

/** @description Holds every query until no more are being asked, then answers them together, so the count is the
 * number of queries that had to wait for one another and does not move with timer jitter.
 * @returns {Promise<number>}
 */
async function roundsOf(db, task) {
  const statement = Object.getPrototypeOf(db.prepare("SELECT 1"));
  const originals = {};
  let waiting = [];
  let rounds = 0;
  let timer;
  const answer = () => {
    rounds += 1;
    const round = waiting;
    waiting = [];
    for (const release of round) release();
  };
  for (const method of ["first", "all", "run", "raw"]) {
    originals[method] = statement[method];
    statement[method] = async function (...args) {
      await new Promise((resolve) => {
        waiting.push(resolve);
        clearTimeout(timer);
        timer = setTimeout(answer, DELAY_MS);
      });
      return originals[method].apply(this, args);
    };
  }
  try {
    await task();
  } finally {
    Object.assign(statement, originals);
  }
  return rounds;
}

test("the account summary names the team invites waiting for an answer", async () => {
  const { summary } = await world({ status: "invited" });
  assert.deepEqual((await summary()).teamAsks, { invites: [{ owner: OWNER, role: "editor" }], gate: null });
});

test("the account summary names the team workspace that waits for a passkey", async () => {
  const { summary } = await world({ status: "active", requirePasskey: true });
  assert.deepEqual((await summary()).teamAsks, { invites: [], gate: { owner: OWNER, hasPasskey: false } });
});

test("a teammate with nothing to do is asked nothing", async () => {
  const { summary } = await world({ status: "active" });
  assert.deepEqual((await summary()).teamAsks, { invites: [], gate: null });
});

for (const [name, options] of [
  ["an invite", { status: "invited" }],
  ["a passkey rule", { status: "active", requirePasskey: true }]
])
  test(`the account summary with ${name} still asks the database in a few rounds`, async () => {
    const { db, summary } = await world(options);
    await summary();
    const rounds = await roundsOf(db, summary);
    assert.ok(rounds <= 5, `the summary took ${rounds} database rounds in a row`);
  });
