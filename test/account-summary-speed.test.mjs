import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "owner@example.com";
const sha256 = (value) => createHash("sha256").update(value).digest("hex");

/** @description Holds every query the stub is asked until the event loop has been quiet for a full turn, then
 * releases all held queries together as one round. A query issued only after an earlier answer lands in the next
 * round, and queries issued side by side share a round, however slow the machine is. */
function roundGate() {
  const waves = [];
  let held = [];
  let seen = 0;
  let scheduled = false;
  const release = () => {
    if (held.length !== seen) {
      seen = held.length;
      setImmediate(release);
      return;
    }
    const wave = held;
    held = [];
    seen = 0;
    scheduled = false;
    waves.push(wave.map(({ sql }) => sql));
    for (const { resolve } of wave) resolve();
  };
  const wait = (sql) =>
    new Promise((resolve) => {
      held.push({ sql, resolve });
      if (!scheduled) {
        scheduled = true;
        setImmediate(release);
      }
    });
  const settle = async () => {
    while (scheduled) await new Promise((resolve) => setImmediate(resolve));
  };
  return { waves, wait, settle };
}

function slowWorld() {
  const db = createTestD1();
  const gate = roundGate();
  const statement = Object.getPrototypeOf(db.prepare("SELECT 1"));
  const originals = {};
  for (const method of ["first", "all", "run", "raw"]) {
    originals[method] = statement[method];
    statement[method] = async function (...args) {
      await gate.wait(this.sql);
      return originals[method].apply(this, args);
    };
  }
  const restore = () => Object.assign(statement, originals);
  const token = randomBytes(32).toString("hex");
  const now = new Date().toISOString();
  db.insert("beta_sessions", {
    token_hash: sha256(token),
    owner_email: OWNER,
    created_at: now,
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    last_seen_at: now,
    access_mode: "self-serve"
  });
  for (let index = 0; index < 6; index += 1) {
    const host = `site-${index % 3}.example`;
    const createdAt = `2026-12-1${index}T08:00:00.000Z`;
    db.seed("audit_reports", {
      id: `report-${index}`,
      url: `https://${host}/`,
      owner_email: OWNER,
      target_host: host,
      score: 60 + index,
      summary_json: JSON.stringify({ pagesScanned: 40 }),
      report_json: JSON.stringify({ score: 60 + index, findings: [] }),
      created_at: createdAt,
      expires_at: "2099-01-01T00:00:00.000Z"
    });
    db.seed("score_history", {
      owner_email: OWNER,
      report_id: `report-${index}`,
      url: `https://${host}/`,
      target_host: host,
      score: 60 + index,
      created_at: createdAt
    });
  }
  db.seed("audit_schedules", {
    id: "schedule-1",
    owner_email: OWNER,
    target_url: "https://site-0.example/",
    target_host: "site-0.example",
    status: "active",
    next_run_at: now,
    last_report_id: "report-3",
    created_at: now,
    updated_at: now
  });
  const summary = async () => {
    gate.waves.length = 0;
    const response = await app.fetch(
      new Request("https://seofixkit.com/api/account/summary", { headers: { cookie: `sfk_beta_session=${token}` } }),
      { WAITLIST_DB: db },
      { waitUntil() {}, passThroughOnException() {} }
    );
    assert.equal(response.status, 200);
    await response.json();
    const rounds = gate.waves.length;
    await gate.settle();
    return rounds;
  };
  return { summary, restore };
}

test("Home's account summary asks the database in a few rounds, not one query after another", async () => {
  const { summary, restore } = slowWorld();
  try {
    const cold = await summary();
    const warm = await summary();
    assert.ok(cold <= 5, `the first summary took ${cold} database rounds in a row`);
    assert.ok(warm <= 4, `a repeat summary took ${warm} database rounds in a row`);
  } finally {
    restore();
  }
});
