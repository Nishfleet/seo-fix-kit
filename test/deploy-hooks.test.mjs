import assert from "node:assert/strict";
import { createHash, createHmac, randomBytes } from "node:crypto";
import test from "node:test";
import { deployDelta, evaluateDeploy } from "../shared/deploy-hooks.js";
import { deployAuditFinished, verifyNetlifySignature, verifyVercelSignature } from "../worker/lib/deploy-hooks.js";
import { sealJson } from "../worker/lib/secret-box.js";
import { slackMessage } from "../worker/lib/slack.js";
import { receiveDeployHook } from "../worker/routes/deploy-hooks.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "owner@example.com";
const TOKEN = `sfk_deploy_${"a".repeat(64)}`;
const sha256 = (value) => createHash("sha256").update(value).digest("hex");

const vercelEvent = (target = "production", extra = {}) => ({
  id: "evt_1",
  type: "deployment.succeeded",
  createdAt: 1764900000000,
  payload: {
    target,
    project: { id: "prj_1" },
    deployment: { id: "dpl_1", url: "shop-abc123.vercel.app", name: "shop" },
    ...extra
  }
});
const netlifyEvent = (context = "production", extra = {}) => ({
  id: "6789",
  site_id: "site-1",
  state: "ready",
  context,
  name: "shop",
  url: "http://shop.netlify.app",
  ssl_url: "https://shop.netlify.app",
  custom_domain: "shop.example.com",
  ...extra
});

function netlifyJws(body, secret, claims = {}) {
  const part = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const input = `${part({ alg: "HS256", typ: "JWT" })}.${part({ iss: "netlify", sha256: sha256(body), ...claims })}`;
  return `${input}.${createHmac("sha256", secret).update(input).digest("base64url")}`;
}

test("Vercel signatures are HMAC-SHA1 of the raw body", async () => {
  const body = JSON.stringify(vercelEvent());
  const signature = createHmac("sha1", "vercel-secret").update(body).digest("hex");
  assert.equal(await verifyVercelSignature(body, signature, "vercel-secret"), true);
  assert.equal(await verifyVercelSignature(`${body} `, signature, "vercel-secret"), false);
  assert.equal(await verifyVercelSignature(body, signature, "other-secret"), false);
  assert.equal(await verifyVercelSignature(body, "", "vercel-secret"), false);
});

test("Netlify signatures are HS256 JWS tokens carrying the body's SHA-256", async () => {
  const body = JSON.stringify(netlifyEvent());
  assert.equal(await verifyNetlifySignature(body, netlifyJws(body, "jws-secret"), "jws-secret"), true);
  assert.equal(await verifyNetlifySignature(body, netlifyJws(body, "jws-secret"), "wrong"), false);
  assert.equal(await verifyNetlifySignature(`${body}x`, netlifyJws(body, "jws-secret"), "jws-secret"), false);
  assert.equal(
    await verifyNetlifySignature(body, netlifyJws(body, "jws-secret", { iss: "someone" }), "jws-secret"),
    false
  );
  assert.equal(await verifyNetlifySignature(body, "not-a-token", "jws-secret"), false);
});

test("only production deploys of this site count", () => {
  assert.equal(evaluateDeploy("vercel", vercelEvent(), "shop.example.com").ok, true);
  assert.match(evaluateDeploy("vercel", vercelEvent(null), "shop.example.com").ignored, /production/);
  assert.match(evaluateDeploy("vercel", vercelEvent("staging"), "shop.example.com").ignored, /production/);
  assert.match(
    evaluateDeploy("vercel", { ...vercelEvent(), type: "deployment.created" }, "shop.example.com").ignored,
    /finished/
  );
  assert.equal(evaluateDeploy("netlify", netlifyEvent(), "www.example.com").ok, true);
  assert.match(evaluateDeploy("netlify", netlifyEvent("deploy-preview"), "shop.example.com").ignored, /production/);
  assert.match(
    evaluateDeploy("netlify", netlifyEvent("production", { custom_domain: "other.org" }), "shop.example.com").ignored,
    /different site/
  );
  assert.match(
    evaluateDeploy("vercel", vercelEvent("production", { alias: ["blog.other.org"] }), "shop.example.com").ignored,
    /different site/
  );
  assert.equal(evaluateDeploy("netlify", netlifyEvent("production", { custom_domain: null }), "x.com").ok, true);
});

function world() {
  const db = createTestD1();
  const env = { WAITLIST_DB: db, FIX_APPLY_ENCRYPTION_KEY: Buffer.from(randomBytes(32)).toString("base64url") };
  const now = "2026-12-01T00:00:00.000Z";
  db.insert("audit_schedules", {
    id: "sched-1",
    owner_email: OWNER,
    access_mode: "self-serve",
    target_url: "https://shop.example.com/",
    target_host: "shop.example.com",
    next_run_at: now,
    created_at: now,
    updated_at: now
  });
  db.insert("offer_entitlements", {
    id: "ent-1",
    owner_email: OWNER,
    offer_key: "proof_monitoring",
    status: "active",
    created_at: now,
    updated_at: now
  });
  db.insert("deploy_hooks", {
    schedule_id: "sched-1",
    owner_email: OWNER,
    target_host: "shop.example.com",
    token_hash: sha256(TOKEN),
    created_at: now,
    updated_at: now
  });
  return { db, env };
}

function deliver(env, event, { headers = {}, now = Date.UTC(2026, 11, 5, 12), started = [] } = {}) {
  const body = typeof event === "string" ? event : JSON.stringify(event);
  return receiveDeployHook(
    new Request(`https://seofixkit.com/api/hooks/deploy/${TOKEN}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body
    }),
    env,
    { token: TOKEN },
    {
      now,
      startAudit: async (_env, schedule) => {
        started.push(schedule.id);
        return `job-${started.length}`;
      }
    }
  );
}

test("a production deploy queues one audit, then debounces for 10 minutes", async () => {
  const { db, env } = world();
  const started = [];
  const at = Date.UTC(2026, 11, 5, 12);
  const first = await deliver(env, vercelEvent(), { now: at, started });
  assert.equal(first.status, 202);
  assert.deepEqual(started, ["sched-1"]);
  const [hook] = db.rows("SELECT * FROM deploy_hooks");
  assert.equal(hook.last_job_id, "job-1");
  assert.equal(hook.last_deploy_provider, "vercel");
  assert.equal(hook.last_deploy_url, "https://shop-abc123.vercel.app");

  const soon = await (await deliver(env, netlifyEvent(), { now: at + 5 * 60_000, started })).json();
  assert.match(soon.ignored, /10 minutes/);
  assert.equal(started.length, 1);

  const later = await deliver(env, netlifyEvent(), { now: at + 11 * 60_000, started });
  assert.equal(later.status, 202);
  assert.equal(started.length, 2);

  const preview = await (await deliver(env, vercelEvent("preview"), { now: at + 60 * 60_000, started })).json();
  assert.match(preview.ignored, /production/);
  const elsewhere = await (
    await deliver(env, netlifyEvent("production", { custom_domain: "other.org" }), { now: at + 3_600_000, started })
  ).json();
  assert.match(elsewhere.ignored, /different site/);
  assert.equal(started.length, 2);
  assert.match(db.rows("SELECT last_deploy_result FROM deploy_hooks")[0].last_deploy_result, /different site/);

  const missing = await receiveDeployHook(
    new Request("https://seofixkit.com/api/hooks/deploy/sfk_deploy_nope", { method: "POST", body: "{}" }),
    env,
    { token: "sfk_deploy_nope" }
  );
  assert.equal(missing.status, 404);
});

test("a saved secret turns away unsigned or badly signed deploys", async () => {
  const { db, env } = world();
  const sealed = await sealJson(env, { secret: "vercel-secret" }, "deploy-hook:sched-1:vercel");
  db.sqlite.prepare("UPDATE deploy_hooks SET vercel_secret_sealed = ?").run(sealed);
  const body = JSON.stringify(vercelEvent());
  const started = [];
  assert.equal((await deliver(env, body, { started })).status, 401);
  assert.equal((await deliver(env, body, { headers: { "x-vercel-signature": "00" }, started })).status, 401);
  const signature = createHmac("sha1", "vercel-secret").update(body).digest("hex");
  assert.equal((await deliver(env, body, { headers: { "x-vercel-signature": signature }, started })).status, 202);
  assert.equal(started.length, 1);
  const otherShape = await deliver(env, netlifyEvent(), { now: Date.UTC(2026, 11, 5, 13), started });
  assert.equal(otherShape.status, 401, "a hook signed for one host can't be fed the other host's payload");
  assert.equal(started.length, 1);
});

test("no audit starts without a paid plan or active monitoring", async () => {
  const { db, env } = world();
  const started = [];
  db.sqlite.exec("UPDATE audit_schedules SET status = 'paused'");
  assert.match((await (await deliver(env, vercelEvent(), { started })).json()).ignored, /Monitoring is off/);
  db.sqlite.exec("UPDATE audit_schedules SET status = 'active'; DELETE FROM offer_entitlements");
  assert.match((await (await deliver(env, vercelEvent(), { started })).json()).ignored, /Pro and Agency/);
  assert.equal(started.length, 0);
});

const REPORT_DELTA = {
  status: "ready",
  summary: { scoreBefore: 80, scoreNow: 74, scoreDelta: -6, newIssuesCount: 2, fixedIssuesCount: 1 },
  newIssues: [
    { severity: "critical", title: "Homepage is noindex" },
    { severity: "warning", title: "Slow largest image" }
  ],
  fixedIssues: [{ severity: "warning", title: "Missing alt text" }]
};

test("the finished deploy audit posts the score change, new critical problems and fixes", async () => {
  const { db, env } = world();
  db.sqlite.exec("UPDATE deploy_hooks SET last_job_id = 'job-9', last_deploy_provider = 'netlify'");
  const deploy = await deployAuditFinished(env, "job-9", { id: "rep-2", score: 74, reportDelta: REPORT_DELTA });
  assert.deepEqual(deploy.delta.newCritical, ["Homepage is noindex"]);
  assert.deepEqual(deploy.delta.fixed, ["Missing alt text"]);
  const [hook] = db.rows("SELECT last_report_id, last_delta_json FROM deploy_hooks");
  assert.equal(hook.last_report_id, "rep-2");
  assert.equal(JSON.parse(hook.last_delta_json).scoreDelta, -6);
  assert.equal(await deployAuditFinished(env, "job-other", {}), null);

  const message = slackMessage("audit.completed", {
    report: { id: "rep-2", url: "https://shop.example.com/", score: 74 },
    deploy
  });
  assert.equal(message.blocks[0].text.text, "New critical problems after your Netlify deploy: shop.example.com");
  const body = message.blocks[1].text.text;
  assert.match(body, /Score 80 → 74\* \(-6\)/);
  assert.match(body, /1 new critical problem:\*\n• Homepage is noindex/);
  assert.match(body, /1 problem fixed:\*\n• Missing alt text/);

  const first = deployDelta({ status: "first_run" }, 70);
  assert.equal(first.firstRun, true);
  const calm = slackMessage("audit.completed", {
    report: { id: "r", url: "https://shop.example.com/" },
    deploy: { label: "Vercel", delta: first }
  });
  assert.equal(calm.blocks[0].text.text, "Checked after your Vercel deploy: shop.example.com");
});

test("a deploy for a site over the plan's weekly check limit is skipped, not reported as queued", async () => {
  const { db, env } = world();
  const response = await receiveDeployHook(
    new Request(`https://seofixkit.com/api/hooks/deploy/${TOKEN}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(vercelEvent())
    }),
    env,
    { token: TOKEN },
    { now: Date.UTC(2026, 11, 5, 12), startAudit: async () => ({ skipped: "plan" }) }
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.queued, undefined);
  assert.match(body.ignored, /plan's weekly check limit/);
  const [hook] = db.rows("SELECT * FROM deploy_hooks");
  assert.match(hook.last_deploy_result, /plan's weekly check limit/);
  assert.equal(hook.last_job_id, null);
});
