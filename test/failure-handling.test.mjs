import assert from "node:assert/strict";
import test from "node:test";
import { applyFixes } from "../shared/fix-apply/engine.js";
import { clientReportFailedMessage } from "../worker/lib/client-reports.js";
import {
  clearConnectionBroken,
  connectionBrokenMessage,
  BROKEN_SERVICES,
  markConnectionBroken,
  runConnectionAlerts
} from "../worker/lib/connection-alerts.js";
import { sendWorkerEmailWithRetry } from "../worker/lib/email.js";
import { freshGitLabConfig, gitlabSignInRevoked } from "../worker/lib/gitlab.js";
import { siteLinkFor } from "../worker/lib/google.js";
import { translateBatchWithRetry } from "../worker/routes/report-translation.js";
import { createTestD1 } from "./support/d1.mjs";

const AT = "2026-12-06T10:00:00.000Z";

function paidWorld() {
  const db = createTestD1();
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "alerts@seofixkit.com",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: "agency@example.com",
    offer_key: "agency_workspace",
    provider: "dodo",
    status: "active",
    created_at: AT,
    updated_at: AT
  });
  return { db, env, sent };
}

test("HighLevel, GitLab, CMS and template breaks each alert once, and again only after a fix and a new break", async () => {
  const { db, env, sent } = paidWorld();
  const owner = "agency@example.com";
  await markConnectionBroken(env, owner, "highlevel", "loc_1", {
    label: "Acme Dental",
    reason: "Its sign-in has expired."
  });
  await markConnectionBroken(env, owner, "gitlab", "gitlab", { label: "acme/site" });
  await markConnectionBroken(env, owner, "cms", "conn_1", { label: "WordPress · acme.dev" });
  await markConnectionBroken(env, owner, "meta-templates", "acme.dev", {
    label: "acme.dev",
    reason: "Shopify answered 500."
  });
  await markConnectionBroken(env, owner, "made-up", "x");
  const first = await runConnectionAlerts(env, Date.parse(AT));
  assert.deepEqual(
    first.map((row) => [row.service, row.outcome]),
    [
      ["HighLevel", "alerted"],
      ["GitLab", "alerted"],
      ["CMS", "alerted"],
      ["Title and description templates", "alerted"]
    ]
  );
  assert.equal(sent.length, 4);
  assert.match(sent[0].subject, /HighLevel \(Acme Dental\) disconnected/);
  assert.match(sent[3].subject, /templates stopped for acme\.dev/);
  assert.match(sent[3].text, /Shopify answered 500/);

  await markConnectionBroken(env, owner, "highlevel", "loc_1", { reason: "Still broken." });
  assert.deepEqual(await runConnectionAlerts(env, Date.parse(AT)), [], "still broken: no second alert");

  await clearConnectionBroken(env, owner, "highlevel", "loc_1");
  await markConnectionBroken(env, owner, "highlevel", "loc_1", { label: "Acme Dental" });
  assert.deepEqual(await runConnectionAlerts(env, Date.parse(AT)), [{ service: "HighLevel", outcome: "alerted" }]);
  assert.equal(db.rows("SELECT * FROM broken_connections WHERE alerted_at IS NULL").length, 0);
});

test("the alert email points each service at the page that fixes it", () => {
  const message = connectionBrokenMessage(BROKEN_SERVICES.highlevel, "Its sign-in has expired.", {
    appOrigin: "https://seofixkit.com"
  });
  assert.match(message.text, /https:\/\/seofixkit\.com\/beta\/developers/);
  assert.match(message.text, /audit leads and scores stop reaching HighLevel/);
});

test("only an invalid_grant answer reads as an expired GitLab sign-in", async (t) => {
  assert.equal(gitlabSignInRevoked({ status: 400, code: "invalid_grant" }), true);
  assert.equal(gitlabSignInRevoked({ status: 502, code: "" }), false);
  assert.equal(gitlabSignInRevoked({ status: 0, code: "network" }), false);

  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    FIX_APPLY_ENCRYPTION_KEY: Buffer.alloc(32, 3).toString("base64url"),
    GITLAB_CLIENT_ID: "id",
    GITLAB_CLIENT_SECRET: "secret"
  };
  const request = new Request("https://seofixkit.com/api/reports/r1/gitlab-mr");
  const config = { site: "gitlab.com", token: "old", refreshToken: "rt", expiresAt: 0, project: "acme/site" };
  let answer = () => new Response("bad gateway", { status: 502 });
  const fetcher = async () => answer();
  await assert.rejects(freshGitLabConfig(env, request, "o@example.com", config, fetcher), (error) => {
    assert.equal(error.status, 503);
    assert.doesNotMatch(error.message, /expired/);
    return true;
  });
  assert.equal(db.rows("SELECT * FROM broken_connections").length, 0);

  answer = () => Response.json({ error: "invalid_grant" }, { status: 400 });
  await assert.rejects(freshGitLabConfig(env, request, "o@example.com", config, fetcher), /sign-in expired/);
  assert.deepEqual(db.rows("SELECT service FROM broken_connections"), [{ service: "gitlab" }]);
  t.diagnostic("GitLab refresh failures are told apart");
});

test("a Google property list that fails is reported as a retry, not as a wrong property, and isn't saved", async (t) => {
  const db = createTestD1();
  const original = globalThis.fetch;
  globalThis.fetch = async (url) =>
    String(url).includes("searchconsole")
      ? new Response("unavailable", { status: 503 })
      : Response.json({ accountSummaries: [] });
  t.after(() => {
    globalThis.fetch = original;
  });
  const link = await siteLinkFor({ WAITLIST_DB: db }, "o@example.com", "acme.dev", "token", {
    searchConsole: true,
    analytics: true
  });
  assert.equal(link.listFailed, true);
  assert.equal(link.gscSiteUrl, "");
  assert.equal(db.rows("SELECT * FROM google_site_links").length, 0);
});

test("emails are retried before they count as failed", async () => {
  let calls = 0;
  const waits = [];
  const env = {
    SEOFIXKIT_EMAIL_FROM: "reports@seofixkit.com",
    EMAIL: {
      send: async () => {
        calls += 1;
        if (calls < 3) throw new Error("binding busy");
        return { messageId: "m1" };
      }
    }
  };
  const message = { to: "client@example.com", subject: "Report", text: "hi", html: "<p>hi</p>", tag: "client-report" };
  const wait = async (ms) => waits.push(ms);
  assert.deepEqual(await sendWorkerEmailWithRetry(env, message, { wait }), { messageId: "m1" });
  assert.deepEqual(waits, [400, 1600]);
  calls = -10;
  await assert.rejects(sendWorkerEmailWithRetry(env, message, { wait }), /binding busy/);

  const notice = clientReportFailedMessage({
    clientName: "Acme",
    host: "acme.dev",
    failed: ["ceo@acme.dev"],
    shareUrl: "https://seofixkit.com/r/abc",
    appOrigin: "https://seofixkit.com"
  });
  assert.match(notice.subject, /report for Acme didn’t reach ceo@acme\.dev/);
  assert.match(notice.text, /https:\/\/seofixkit\.com\/r\/abc/);
});

test("translation batches wait out rate limits and give up on other errors", async () => {
  const waits = [];
  let calls = 0;
  const fetcher = async () => {
    calls += 1;
    if (calls === 1) return new Response("{}", { status: 429, headers: { "retry-after": "5" } });
    return Response.json({
      stop_reason: "end_turn",
      content: [{ type: "text", text: JSON.stringify({ translations: ["Hola"] }) }]
    });
  };
  const env = { AI_VISIBILITY_ANTHROPIC_API_KEY: "k", WAITLIST_DB: createTestD1() };
  const pairs = await translateBatchWithRetry(env, "Spanish", ["Hello"], fetcher, {
    wait: async (ms) => waits.push(ms)
  });
  assert.deepEqual(pairs, [["Hello", "Hola"]]);
  assert.deepEqual(waits, [5000]);

  calls = 0;
  const bad = async () => {
    calls += 1;
    return new Response("{}", { status: 400 });
  };
  await assert.rejects(translateBatchWithRetry(env, "Spanish", ["Hello"], bad, { wait: async () => {} }), /400/);
  assert.equal(calls, 1);
});

test("a CMS that refuses the saved sign-in is flagged, so the connection can be marked broken", async () => {
  const refused = Object.assign(new Error("Unauthorized"), { status: 401 });
  const adapter = {
    label: "Ghost",
    resolve: async () => {
      throw refused;
    },
    supportedKeys: () => ["title"]
  };
  const result = await applyFixes(adapter, { siteHost: "acme.dev" }, [
    { pageUrl: "https://acme.dev/", key: "title", value: "Acme widgets" }
  ]);
  assert.equal(result.ok, false);
  assert.equal(result.signInRefused, true);
});

test("a client's site-scoped webhook never hears about another client's broken connection", async (t) => {
  const { db, env } = paidWorld();
  const owner = "agency@example.com";
  t.mock.method(globalThis, "fetch", async () => new Response("ok", { status: 200 }));
  const hook = (id, sites) =>
    db.insert("api_webhooks", {
      id,
      owner_email: owner,
      url: `https://hooks.example.com/${id}`,
      events_json: JSON.stringify(["connection.broken"]),
      status: "active",
      sites_json: sites ? JSON.stringify(sites) : null,
      created_at: AT,
      updated_at: AT
    });
  hook("all");
  hook("client-a", ["clienta.example"]);
  hook("client-b", ["clientb.example"]);
  await markConnectionBroken(env, owner, "cms", "conn_b", {
    label: "WordPress · clientb.example",
    site: "clientb.example"
  });
  await markConnectionBroken(env, owner, "gitlab", "gitlab", { label: "agency/site" });
  await runConnectionAlerts(env, Date.parse(AT));
  const got = (id) =>
    db
      .rows(`SELECT payload_json FROM api_webhook_events WHERE webhook_id = '${id}'`)
      .map((row) => JSON.parse(row.payload_json).data.connection.service)
      .sort();
  assert.deepEqual(got("all"), ["CMS", "GitLab"], "an all-sites hook gets every break");
  assert.deepEqual(got("client-a"), [], "client A hears nothing of client B or account-wide breaks");
  assert.deepEqual(got("client-b"), ["CMS"], "client B hears only its own site's break");
  const payload = JSON.parse(
    db.rows(`SELECT payload_json FROM api_webhook_events WHERE webhook_id = 'client-b'`)[0].payload_json
  );
  assert.deepEqual(payload.data.site, { host: "clientb.example" });
});
