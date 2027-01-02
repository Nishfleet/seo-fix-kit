import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import test from "node:test";
import { app } from "../worker/index.js";
import { saveAuditReportWithContext } from "../worker/lib/report-data.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "owner@example.com";
const ORIGIN = "https://seofixkit.com";
const REPORT = JSON.parse(fs.readFileSync(new URL("../e2e/fixtures/report.json", import.meta.url), "utf8"));

function signedIn() {
  const db = createTestD1();
  const token = randomBytes(32).toString("hex");
  const now = new Date().toISOString();
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: OWNER,
    created_at: now,
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    last_seen_at: now,
    access_mode: "self-serve"
  });
  const env = { WAITLIST_DB: db };
  const get = async (path) =>
    (
      await app.fetch(new Request(`${ORIGIN}${path}`, { headers: { cookie: `sfk_beta_session=${token}` } }), env, {
        waitUntil() {},
        passThroughOnException() {}
      })
    ).json();
  return { env, get };
}

const pages = (count) =>
  Array.from({ length: count }, (_, index) => ({
    url: `${REPORT.url.replace(/\/$/, "")}/${index < 8 ? "shop" : "blog"}/page-${index}`,
    score: 70,
    critical: 1,
    warnings: 0,
    notices: 0
  }));

test("a listed report says how its section map and problem areas will draw, and whether it is locked", async () => {
  const { env, get } = signedIn();
  const saved = await saveAuditReportWithContext(
    { ...REPORT, pageSummaries: pages(14) },
    env,
    { ownerEmail: OWNER, sessionHash: "s", accessMode: "self-serve" },
    ORIGIN
  );
  const summary = await get("/api/account/summary");
  const [recent] = summary.recentReports;
  assert.equal(recent.id, saved.id);
  assert.deepEqual(recent.facts.mapSquares, [8, 6]);
  assert.ok(recent.facts.areas > 0);
  assert.equal(recent.locked, false);
  assert.equal(recent.fixFiles, undefined);
  const list = await get("/api/reports");
  assert.deepEqual(list.reports[0].facts, recent.facts);
});
