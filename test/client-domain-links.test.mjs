import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import fc from "fast-check";
import { app } from "../worker/index.js";
import { deliverClientReport } from "../worker/lib/client-send.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "agency@example.com";
const HOST = "reports.bright.example";
const APP = "https://seofixkit.com";
const TOKEN = "sfk-report-domain=abc123";
const ctx = { waitUntil() {}, passThroughOnException() {} };
const now = () => new Date().toISOString();

const REPORT = { id: "rep-1", url: "https://client.example/", score: 81, findings: [] };

function world(t, { probe = async () => new Response(TOKEN) } = {}) {
  const db = createTestD1();
  const sent = [];
  const probed = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    probed.push(String(url));
    return probe(url, init);
  });
  db.insert("offer_entitlements", {
    id: "ent-1",
    owner_email: OWNER,
    offer_key: "agency_workspace",
    status: "active",
    created_at: now(),
    updated_at: now()
  });
  db.insert("report_domains", {
    id: "dom-1",
    owner_email: OWNER,
    domain: HOST,
    verification_token: TOKEN,
    status: "verified",
    created_at: now(),
    updated_at: now(),
    verified_at: now()
  });
  db.insert("audit_reports", {
    id: REPORT.id,
    url: REPORT.url,
    origin: "https://client.example",
    score: REPORT.score,
    summary_json: "{}",
    report_json: JSON.stringify(REPORT),
    created_at: now(),
    updated_at: now(),
    owner_email: OWNER,
    target_host: "client.example"
  });
  const env = {
    WAITLIST_DB: db,
    EMAIL: { send: async (message) => void sent.push(message) },
    SEOFIXKIT_EMAIL_FROM: "reports@seofixkit.com"
  };
  const call = (url, init) => app.fetch(new Request(url, init), env, ctx);
  return { db, env, sent, probed, call };
}

function scheduleFor(db, emails, id = "sched-1") {
  const recipients = emails.map((email) => ({ email, token: randomBytes(18).toString("base64url") }));
  const row = {
    id,
    owner_email: OWNER,
    target_url: REPORT.url,
    target_host: "client.example",
    status: "active",
    interval_days: 7,
    client_emails_json: JSON.stringify(recipients),
    created_at: now(),
    updated_at: now(),
    next_run_at: now()
  };
  db.insert("audit_schedules", row);
  for (const item of recipients) {
    db.insert("client_report_tokens", {
      token: item.token,
      schedule_id: id,
      owner_email: OWNER,
      email: item.email,
      created_at: now()
    });
  }
  return { row, recipients };
}

async function send(w, emails = ["sam@client.example"]) {
  const { row, recipients } = scheduleFor(w.db, emails);
  const result = await deliverClientReport(w.env, { schedule: row, report: REPORT, appOrigin: APP });
  assert.equal(result.sent, emails.length);
  return { recipients, message: w.sent.at(-1) };
}

const linksIn = (message) => [
  ...[...message.html.matchAll(/href="(https?:[^"]+)"/g)].map((match) => match[1]),
  ...[...message.text.matchAll(/https?:\/\/[^\s)>\]]+/g)].map((match) => match[0]),
  message.headers["List-Unsubscribe"].slice(1, -1)
];

const PROBES = {
  healthy: async () => new Response(TOKEN),
  "wrong token": async () => new Response("sfk-report-domain=other"),
  "not found": async () => new Response(TOKEN, { status: 404 }),
  redirect: async () => new Response(null, { status: 302, headers: { location: APP } }),
  "no connection": async () => {
    throw new TypeError("fetch failed");
  }
};

test("every link in a client report email stays on one origin: the agency's domain only while it answers", async (t) => {
  await fc.assert(
    fc.asyncProperty(
      fc.constantFrom(...Object.keys(PROBES)),
      fc.uniqueArray(fc.stringMatching(/^[a-z]{1,8}$/), { minLength: 1, maxLength: 3 }),
      async (state, names) => {
        const w = world(t, { probe: PROBES[state] });
        const emails = names.map((name) => `${name}@client.example`);
        await send(w, emails);
        const origin = state === "healthy" ? `https://${HOST}` : APP;
        for (const message of w.sent) {
          const links = linksIn(message);
          assert.ok(links.length >= 4, links.join(" "));
          for (const link of links) assert.equal(new URL(link).origin, origin, `${state}: ${link}`);
        }
        t.mock.restoreAll();
      }
    ),
    { numRuns: 15 }
  );
});

test("a domain check that never answers does not stop the email, which uses our own address", async (t) => {
  const w = world(t, { probe: () => new Promise(() => {}) });
  const { message } = await send(w);
  assert.equal(new URL(message.headers["List-Unsubscribe"].slice(1, -1)).origin, APP);
});

test("one-click unsubscribe works on the agency's domain, in the agency's name, even after it is removed there", async (t) => {
  const w = world(t);
  const { recipients, message } = await send(w);
  w.db.insert("report_branding", {
    owner_email: OWNER,
    agency_name: "Bright Agency",
    logo_url: "",
    brand_color: "#123456",
    accent_color: "#123456",
    custom_domain: "",
    footer_text: "",
    created_at: now(),
    updated_at: now()
  });
  const url = message.headers["List-Unsubscribe"].slice(1, -1);
  const shown = await w.call(url);
  const page = await shown.text();
  assert.equal(shown.status, 200);
  assert.match(page, /Bright Agency/);
  assert.doesNotMatch(page, /SEO Fix Kit|\/beta|\/pricing/);
  w.db.sqlite.prepare("UPDATE report_domains SET revoked_at = ?").run(now());
  const posted = await w.call(url, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: "List-Unsubscribe=One-Click"
  });
  assert.equal(posted.status, 200);
  const stored = w.db.sqlite.prepare("SELECT client_emails_json FROM audit_schedules").get();
  assert.ok(JSON.parse(stored.client_emails_json).find((item) => item.token === recipients[0].token).unsubscribedAt);
});

test("an unsubscribe link already sent from seofixkit.com keeps working", async (t) => {
  const w = world(t);
  const { recipients } = scheduleFor(w.db, ["sam@client.example"]);
  const response = await w.call(`${APP}/email/client-unsubscribe/${recipients[0].token}`, { method: "POST" });
  assert.equal(response.status, 200);
});

test("another agency's domain cannot unsubscribe this agency's client", async (t) => {
  const w = world(t);
  const { recipients } = scheduleFor(w.db, ["sam@client.example"]);
  w.db.insert("report_domains", {
    id: "dom-2",
    owner_email: "other@example.com",
    domain: "reports.other.example",
    verification_token: "t",
    status: "verified",
    created_at: now(),
    updated_at: now(),
    verified_at: now()
  });
  const response = await w.call(`https://reports.other.example/email/client-unsubscribe/${recipients[0].token}`, {
    method: "POST"
  });
  assert.equal(response.status, 404);
  const stored = w.db.sqlite.prepare("SELECT client_emails_json FROM audit_schedules").get();
  assert.doesNotMatch(stored.client_emails_json, /unsubscribedAt/);
});

test("a report domain serves no sign-in, app, API or marketing pages", async (t) => {
  const w = world(t);
  await fc.assert(
    fc.asyncProperty(
      fc.constantFrom("/", "/beta", "/beta/reports", "/api/account", "/v1/audits", "/mcp", "/pricing", "/email/x"),
      fc.constantFrom("GET", "POST"),
      async (path, method) => {
        const response = await w.call(`https://${HOST}${path}`, { method });
        assert.equal(response.status, 404, `${method} ${path}`);
      }
    )
  );
  assert.equal(await (await w.call(`https://${HOST}/.well-known/seofixkit-report-domain.txt`)).text(), TOKEN);
});

test("a client link on a removed domain sends the reader to the same report on seofixkit.com", async (t) => {
  const w = world(t);
  const { message } = await send(w);
  const link = linksIn(message).find((item) => /\/r\/[^.]+$/.test(item));
  assert.equal(new URL(link).host, HOST);
  w.db.sqlite.prepare("UPDATE report_domains SET revoked_at = ?").run(now());
  const response = await w.call(link);
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("location"), `${APP}${new URL(link).pathname}`);
});

test("a portal link uses the agency's domain only while it answers", async (t) => {
  let healthy = false;
  const w = world(t, { probe: async () => new Response(healthy ? TOKEN : "no") });
  const token = randomBytes(32).toString("hex");
  w.db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: OWNER,
    created_at: now(),
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    last_seen_at: now(),
    access_mode: "self-serve"
  });
  const portalUrl = async () => {
    const response = await w.call(`${APP}/api/agency/clients`, { headers: { cookie: `sfk_beta_session=${token}` } });
    return (await response.json()).portalUrl;
  };
  assert.match(await portalUrl(), /^https:\/\/seofixkit\.com\/portal\//);
  healthy = true;
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 120_000 });
  assert.equal(await portalUrl(), `https://${HOST}/portal`);
});

test("claiming one of our own subdomains never narrows what it serves", async (t) => {
  const w = world(t);
  w.db.sqlite.prepare("UPDATE report_domains SET domain = 'next.seofixkit.com'").run();
  assert.notEqual((await w.call("https://next.seofixkit.com/pricing")).status, 404);
});
