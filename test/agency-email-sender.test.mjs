import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { resolveSender } from "../shared/agency-kit.js";
import { verifySenderHandler } from "../worker/routes/agency-onboarding.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "agency@example.com";
const now = () => new Date().toISOString();

const later = (days) => new Date(Date.now() + days * 86_400_000).toISOString();
const ctx = { waitUntil() {}, passThroughOnException() {} };

const finding = (title, severity = "warning") => ({
  severity,
  title,
  fix: "Fix it.",
  pageUrl: "https://client.example/"
});
const REPORT = {
  url: "https://client.example/",
  score: 62,
  scannedAt: "2026-11-20T10:00:00.000Z",
  summary: { critical: 1, warnings: 2, notices: 0, pagesScanned: 4, totalFindings: 3 },
  findings: [finding("Missing title", "critical"), finding("Missing structured data"), finding("Slow page")],
  repairPlan: [{ severity: "critical", title: "Missing title", fix: "Add a title.", scoreGain: 8 }]
};

function world() {
  const db = createTestD1();
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: OWNER,
    created_at: now(),
    expires_at: later(1),
    last_seen_at: now(),
    access_mode: "self-serve"
  });
  db.insert("offer_entitlements", {
    id: "ent-1",
    owner_email: OWNER,
    offer_key: "agency_workspace",
    status: "active",
    created_at: now(),
    updated_at: now()
  });
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <hello@seofixkit.com>",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  const addReport = (id, report, createdAt, owner = OWNER) => {
    db.insert("audit_reports", {
      id,
      url: report.url,
      origin: new URL(report.url).origin,
      score: report.score,
      summary_json: "{}",
      report_json: JSON.stringify(report),
      created_at: createdAt,
      updated_at: createdAt,
      owner_email: owner,
      owner_session_hash: "s",
      target_host: new URL(report.url).hostname,
      expires_at: later(30)
    });
  };
  const call = (method, path, body, headers = {}) =>
    app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: {
          cookie: `sfk_beta_session=${token}`,
          ...(body ? { "content-type": "application/json" } : {}),
          ...headers
        },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      ctx
    );
  const publicCall = (method, path, form, ip = "203.0.113.9") =>
    app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: {
          "cf-connecting-ip": ip,
          ...(form ? { "content-type": "application/x-www-form-urlencoded" } : {})
        },
        body: form ? new URLSearchParams(form).toString() : undefined
      }),
      env,
      ctx
    );
  const cookieRequest = (path) =>
    new Request(`${ORIGIN}${path}`, { method: "POST", headers: { cookie: `sfk_beta_session=${token}` } });
  return { db, env, call, publicCall, sent, addReport, cookieRequest };
}

test("client emails use the agency name and reply address, and a domain only once verified and onboarded", async () => {
  const fallback = "SEO Fix Kit <hello@seofixkit.com>";
  const settings = { senderName: "Acme SEO", replyTo: "team@acme.example", senderAddress: "reports@acme.example" };
  assert.deepEqual(resolveSender({ fallback, settings, allowed: ["acme.example"] }).from, {
    name: "Acme SEO",
    email: "hello@seofixkit.com"
  });
  assert.deepEqual(resolveSender({ fallback, settings: { ...settings, verifiedAt: now() }, allowed: [] }).from, {
    name: "Acme SEO",
    email: "hello@seofixkit.com"
  });
  const ready = resolveSender({ fallback, settings: { ...settings, verifiedAt: now() }, allowed: ["acme.example"] });
  assert.deepEqual(ready.from, { name: "Acme SEO", email: "reports@acme.example" });
  assert.equal(ready.replyTo, "team@acme.example");
  assert.equal(resolveSender({ fallback, settings: { senderName: 'Bad"<x>' } }).from.name, "Bad x");

  const { env, call, sent, addReport, cookieRequest } = world();
  addReport("client-report-0001", REPORT, now());
  env.SEOFIXKIT_WHITE_LABEL_SENDER_DOMAINS = "acme.example";
  const saved = await (await call("PUT", "/api/agency/sender", settings)).json();
  assert.equal(saved.sender.dnsName, "_seofixkit-sender.acme.example");
  assert.match(saved.sender.dnsValue, /^sfk-sender=[a-f0-9]{32}$/);
  assert.equal(saved.sender.active, false);
  assert.equal((await call("PUT", "/api/agency/sender", { replyTo: "nope" })).status, 400);

  await call("POST", "/api/agency/clients/client.example/portal-users", { email: "boss@client.example" });
  const invite = sent.find((message) => message.to === "boss@client.example");
  assert.deepEqual(invite.from, { name: "Acme SEO", email: "hello@seofixkit.com" });
  assert.equal(invite.replyTo, "team@acme.example");
  assert.ok(invite.html.includes("Acme SEO"));
  assert.ok(!invite.html.includes("seofixkit.com/brand"));
  assert.ok(!invite.text.includes("SEO Fix Kit"));

  const failing = verifySenderHandler({
    check: async () => ({ ok: false, error: "The DNS TXT record is not visible yet." })
  });
  const failed = await (await failing(cookieRequest("/api/agency/sender/verify"), env)).json();
  assert.equal(failed.verified, false);
  assert.equal(failed.sender.active, false);
  let checkedName = "";
  const verifier = verifySenderHandler({
    check: async (name, type, matches) => {
      checkedName = name;
      return { ok: type === "TXT" && matches(`"${saved.sender.dnsValue}"`) };
    }
  });
  const passed = await (await verifier(cookieRequest("/api/agency/sender/verify"), env)).json();
  assert.equal(checkedName, "_seofixkit-sender.acme.example");
  assert.equal(passed.verified, true);
  assert.equal(passed.sender.active, true);
  assert.equal(passed.sender.from, "Acme SEO <reports@acme.example>");
  await call("POST", "/api/agency/clients/client.example/portal-users", { email: "cfo@client.example" });
  assert.deepEqual(sent.find((message) => message.to === "cfo@client.example").from, {
    name: "Acme SEO",
    email: "reports@acme.example"
  });
  await call("PUT", "/api/agency/sender", { ...settings, senderAddress: "reports@other.example" });
  const moved = await (await call("GET", "/api/agency/sender")).json();
  assert.equal(moved.sender.verified, false);
});

test("a sending domain that loses its TXT record twice in a row stops sending as the agency", async () => {
  const { recheckSenderDomains } = await import("../worker/routes/agency-onboarding.js");
  const db = createTestD1();
  const row = (owner, address, extra = {}) =>
    db.insert("agency_sender_settings", {
      owner_email: owner,
      sender_address: address,
      verification_token: "sfk-sender=abc",
      verified_at: "2026-11-01T00:00:00.000Z",
      updated_at: "2026-11-01T00:00:00.000Z",
      ...extra
    });
  row(OWNER, "reports@acme.example");
  row("other@example.com", "hi@not-onboarded.example");
  const env = { WAITLIST_DB: db, SEOFIXKIT_WHITE_LABEL_SENDER_DOMAINS: "acme.example" };
  let answer = { ok: false, error: "The DNS TXT record is not visible yet." };
  const asked = [];
  const check = async (name) => {
    asked.push(name);
    return answer;
  };
  const state = () =>
    db.rows("SELECT verified_at, last_error FROM agency_sender_settings WHERE owner_email = ?", OWNER)[0];
  let day = new Date("2026-12-01T00:00:00.000Z");
  const next = (days) => (day = new Date(day.getTime() + days * 86_400_000));

  assert.deepEqual(await recheckSenderDomains(env, { now: day, check }), { checked: 1, cleared: 0 });
  assert.deepEqual(asked, ["_seofixkit-sender.acme.example"], "only a domain that can send is re-checked");
  assert.ok(state().verified_at, "one miss is not enough");
  assert.match(state().last_error, /not visible/);
  assert.deepEqual(await recheckSenderDomains(env, { now: day, check }), { checked: 0, cleared: 0 }, "not again today");

  answer = { ok: false, error: "The DNS lookup failed. Wait a minute and check again." };
  await recheckSenderDomains(env, { now: next(1), check });
  assert.ok(state().verified_at, "a failed lookup does not count against the domain");

  answer = { ok: true };
  await recheckSenderDomains(env, { now: next(1), check });
  assert.equal(state().last_error, null, "a pass clears the strike");
  assert.deepEqual(await recheckSenderDomains(env, { now: next(1), check }), { checked: 0, cleared: 0 }, "weekly");

  answer = { ok: false, error: "The DNS TXT record is not visible yet." };
  await recheckSenderDomains(env, { now: next(7), check });
  await recheckSenderDomains(env, { now: next(1), check });
  assert.equal(state().verified_at, null);
  const sender = resolveSender({
    fallback: "SEO Fix Kit <hello@seofixkit.com>",
    settings: { senderAddress: "reports@acme.example", verifiedAt: state().verified_at || "" },
    agencyName: "Acme Agency",
    allowed: ["acme.example"]
  });
  assert.equal(sender.custom, false);
  assert.deepEqual(sender.from, { name: "Acme Agency", email: "hello@seofixkit.com" });
});
