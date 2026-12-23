import { createHash, randomBytes } from "node:crypto";
import { app } from "../worker/index.js";
import { createTestD1 } from "../test/support/d1.mjs";

const D = Number(process.env.D1_MS || 60);
const OWNER = "owner@example.com";
const sha256 = (v) => createHash("sha256").update(v).digest("hex");
const db = createTestD1();
const proto = Object.getPrototypeOf(db.prepare("SELECT 1"));
let log = [];
let t0 = 0;
for (const m of ["first", "all", "run", "raw"]) {
  const orig = proto[m];
  proto[m] = async function (...a) {
    const start = performance.now() - t0;
    await new Promise((r) => setTimeout(r, D));
    const out = await orig.apply(this, a);
    log.push({ start, sql: this.sql.replace(/\s+/g, " ").slice(0, 70) });
    return out;
  };
}
const token = randomBytes(32).toString("hex");
const now = new Date().toISOString();
db.insert("beta_sessions", { token_hash: sha256(token), owner_email: OWNER, created_at: now, expires_at: new Date(Date.now() + 864e5).toISOString(), last_seen_at: now, access_mode: "self-serve" });
const page = { url: "https://www.acme.example/", findings: Array.from({ length: 20 }, (_, i) => ({ id: `f${i}`, title: "Missing title", severity: "high", category: "seo" })) };
const reportJson = JSON.stringify({ score: 71, summary: { pagesScanned: 400 }, pages: Array.from({ length: 400 }, () => page), findings: page.findings });
for (let i = 0; i < 12; i++) {
  const day = `2026-12-${String(10 + i).padStart(2, "0")}T08:00:00.000Z`;
  db.seed("audit_reports", { id: `rep-${i}`, url: `https://site-${i % 4}.example/`, owner_email: OWNER, target_host: `site-${i % 4}.example`, score: 60 + i, summary_json: JSON.stringify({ pagesScanned: 400 }), report_json: reportJson, created_at: day, expires_at: "2099-01-01T00:00:00.000Z" });
}
for (let i = 0; i < 200; i++)
  db.seed("score_history", { owner_email: OWNER, report_id: i < 12 ? `rep-${i}` : `old-${i}`, url: `https://site-${i % 4}.example/`, target_host: `site-${i % 4}.example`, score: 50 + (i % 40), created_at: new Date(Date.UTC(2026, 5, 1) + i * 864e5 / 2).toISOString() });
for (let i = 0; i < 4; i++) db.seed("audit_schedules", { id: `sch-${i}`, owner_email: OWNER, target_url: `https://site-${i}.example/`, target_host: `site-${i}.example`, status: "active", interval_days: 7, last_report_id: `rep-${8 + i}`, created_at: now, updated_at: now, next_run_at: now });
const ctx = { waitUntil() {}, passThroughOnException() {} };
const env = { WAITLIST_DB: db };
async function once() {
  log = [];
  t0 = performance.now();
  const res = await app.fetch(new Request("https://seofixkit.com/api/account/summary", { headers: { cookie: `sfk_beta_session=${token}` } }), env, ctx);
  const body = await res.text();
  return { ms: performance.now() - t0, status: res.status, bytes: body.length, queries: log.length, body };
}
await once();
const runs = [];
for (let i = 0; i < 3; i++) runs.push(await once());
const best = runs.sort((a, b) => a.ms - b.ms)[0];
const waves = [...new Set(log.map((q) => Math.round(q.start / D)))].length;
console.log(JSON.stringify({ d1ms: D, ms: Math.round(best.ms), status: best.status, bytes: best.bytes, queries: best.queries, waves }));
if (process.env.BODY) (await import("node:fs")).writeFileSync(process.env.BODY, best.body);
if (process.env.VERBOSE) for (const q of log.sort((a, b) => a.start - b.start)) console.log(Math.round(q.start), q.sql);
