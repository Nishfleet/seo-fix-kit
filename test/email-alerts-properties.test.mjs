import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import fc from "fast-check";
import { escapeHtml } from "../shared/html.js";
import { addDays } from "../shared/traffic-alerts.js";
import { runConnectionAlerts } from "../worker/lib/connection-alerts.js";
import { retryQueuedAlerts } from "../worker/lib/alert-delivery.js";
import { saveGoogleConnection } from "../worker/lib/google.js";
import { buildKeyPageEmail } from "../worker/lib/key-page-watch.js";
import { sendLifecycleEmails } from "../worker/lib/lifecycle-emails.js";
import { runSilentCrawlerAlerts } from "../worker/lib/silent-crawlers.js";
import { runTrafficAlerts } from "../worker/lib/traffic-alerts.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "owner@example.com";
const STAMP = "2026-11-01T00:00:00.000Z";
const transient = fc.constantFrom("E_INTERNAL_SERVER_ERROR", "E_RATE_LIMIT_EXCEEDED", "E_DELIVERY_FAILED", "");
const failureCount = fc.integer({ min: 1, max: 3 });

function mailbox(failures, code) {
  const db = createTestD1();
  const sent = [];
  let left = failures;
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "alerts@seofixkit.com",
    EMAIL: {
      send: async (message) => {
        if (left > 0) {
          left -= 1;
          throw Object.assign(new Error("send failed"), code ? { code } : {});
        }
        sent.push(message);
        return { messageId: "m" };
      }
    }
  };
  return { db, env, sent };
}

async function retryQueued(env) {
  const start = Date.now();
  for (let hour = 1; hour <= 60; hour += 1) await retryQueuedAlerts(env, { now: start + hour * 3_600_000 });
}

function subscribe(db, owner = OWNER) {
  db.insert("offer_entitlements", {
    id: `ent-${owner}`,
    owner_email: owner,
    offer_key: "proof_monitoring",
    status: "active",
    source: "dodo_subscription",
    provider: "dodo",
    created_at: STAMP,
    updated_at: STAMP
  });
}

test("a broken connection alert that fails to send is sent on a later run, exactly once", async () => {
  await fc.assert(
    fc.asyncProperty(transient, failureCount, async (code, failures) => {
      const { db, env, sent } = mailbox(failures, code);
      subscribe(db);
      db.insert("google_connections", {
        owner_email: OWNER,
        refresh_token_enc: "x",
        status: "needs_reconnect",
        last_error: "Reconnect.",
        created_at: STAMP,
        updated_at: STAMP
      });
      for (let run = 0; run < failures + 3; run += 1)
        await runConnectionAlerts(env, Date.parse("2026-12-05T11:00:00Z") + run * 900_000);
      await retryQueued(env);
      assert.equal(sent.length, 1);
    }),
    { numRuns: 8 }
  );
});

test("a silent crawler alert that fails to send is sent on a later run, exactly once", async () => {
  await fc.assert(
    fc.asyncProperty(transient, failureCount, async (code, failures) => {
      const { db, env, sent } = mailbox(failures, code);
      subscribe(db);
      db.insert("crawler_beacons", {
        owner_email: OWNER,
        target_host: "example.com",
        token_hash: "hash",
        created_at: STAMP,
        last_seen_at: "2026-12-10"
      });
      for (let back = 3; back < 9; back += 1)
        db.insert("crawler_hits", {
          owner_email: OWNER,
          target_host: "example.com",
          day: addDays("2026-12-10", -back),
          crawler: "Googlebot",
          path: "/",
          status: 200,
          hits: 10
        });
      for (let run = 0; run < failures + 3; run += 1)
        await runSilentCrawlerAlerts(env, Date.parse("2026-12-10T11:00:00Z") + run * 900_000);
      await retryQueued(env);
      assert.equal(sent.length, 1);
    }),
    { numRuns: 8 }
  );
});

test("a traffic drop alert that fails to send is sent on a later run, exactly once", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const reply = (value) => new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
    if (href.startsWith("https://oauth2.googleapis.com/token")) return reply({ access_token: "token" });
    if (!href.includes("/searchAnalytics/query")) return reply({});
    const request = JSON.parse(String(init.body));
    if (request.dimensions[0] !== "date") return reply({ rows: [] });
    const rows = [];
    for (let day = request.startDate; day <= addDays(request.endDate, -2); day = addDays(day, 1))
      rows.push({ keys: [day], clicks: day >= "2026-11-29" ? 40 : 300, impressions: 6000 });
    return reply({ rows });
  };
  try {
    await fc.assert(
      fc.asyncProperty(transient, fc.integer({ min: 1, max: 2 }), async (code, failures) => {
        const { db, env, sent } = mailbox(failures, code);
        Object.assign(env, {
          GOOGLE_OAUTH_CLIENT_ID: "client",
          GOOGLE_OAUTH_CLIENT_SECRET: "secret",
          GOOGLE_TOKEN_KEY: randomBytes(32).toString("base64url")
        });
        await saveGoogleConnection(env, OWNER, {
          refreshToken: "refresh",
          scope: "https://www.googleapis.com/auth/webmasters.readonly",
          googleEmail: "owner@gmail.example"
        });
        subscribe(db);
        db.insert("google_site_links", {
          owner_email: OWNER,
          target_host: "example.com",
          gsc_site_url: "sc-domain:example.com",
          updated_at: STAMP
        });
        for (let day = 0; day < failures + 2; day += 1)
          await runTrafficAlerts(env, Date.parse("2026-12-04T18:00:00Z") + day * 86_400_000);
        await retryQueued(env);
        assert.equal(sent.length, 1);
      }),
      { numRuns: 6 }
    );
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("a key page alert shows page text with ampersands and angle brackets as written", () => {
  fc.assert(
    fc.property(
      fc.string({ unit: fc.constantFrom("a", "b", " ", "&", "<", ">"), maxLength: 30 }),
      fc.constantFrom("Salt & Pepper", "<title> removed", "A > B"),
      (noise, title) => {
        const before = `x${noise}y`.replace(/\s+/g, " ");
        const message = buildKeyPageEmail({
          host: "example.com",
          changes: { criticalCount: 1, critical: [{ title, before, after: "z" }] },
          cadence: "daily",
          appOrigin: "https://seofixkit.com",
          unsubscribeUrl: "https://seofixkit.com/email/unsubscribe/token"
        });
        const line = `${title} (was ${before}, now z)`;
        assert.ok(message.text.includes(line));
        const shown = message.html.replace(/<wbr>/g, "").replace(/<\/?(span|nobr)[^>]*>/g, "");
        assert.ok(shown.includes(escapeHtml(line)), line);
      }
    ),
    { numRuns: 100 }
  );
});

function weeklyWorld() {
  const world = mailbox(0, "");
  const add = (index, report) => {
    const owner = `o${String(index).padStart(3, "0")}@acme.dev`;
    subscribe(world.db, owner);
    world.db.insert("audit_reports", {
      id: `report-${index}`,
      url: "https://example.com/",
      origin: "https://example.com",
      score: 70,
      summary_json: "{}",
      report_json: report,
      owner_email: owner,
      target_host: "example.com",
      created_at: "2026-12-14T06:00:00Z",
      updated_at: "2026-12-14T06:00:00Z"
    });
    return owner;
  };
  return { ...world, add };
}

const weeklyRecipients = (sent) =>
  sent.filter((message) => message.headers?.["X-SEOFIXKIT-Tag"] === "weekly-tasks").map((message) => message.to);

const withFix = JSON.stringify({ findings: [{ title: "Missing H1", severity: "warning", fix: "Add one H1." }] });
const clean = JSON.stringify({ findings: [] });

test("owners with nothing to fix never crowd a later owner out of the Monday email", async () => {
  await fc.assert(
    fc.asyncProperty(fc.integer({ min: 25, max: 40 }), async (quiet) => {
      const { env, sent, add } = weeklyWorld();
      for (let index = 0; index < quiet; index += 1) add(index, clean);
      const owner = add(quiet, withFix);
      await sendLifecycleEmails(env, { now: new Date("2026-12-14T09:00:00Z") });
      assert.ok(weeklyRecipients(sent).includes(owner));
    }),
    { numRuns: 3 }
  );
});

test("one owner's unreadable stored report does not stop everyone else's Monday email", async () => {
  await fc.assert(
    fc.asyncProperty(fc.integer({ min: 0, max: 3 }), async (broken) => {
      const { env, sent, add } = weeklyWorld();
      env.REPORTS = {
        get: async () => {
          throw new Error("storage down");
        }
      };
      const owners = [];
      for (let index = 0; index < 4; index += 1)
        if (index === broken) add(index, "r2:reports/missing.json");
        else owners.push(add(index, withFix));
      await sendLifecycleEmails(env, { now: new Date("2026-12-14T09:00:00Z") }).catch(() => {});
      assert.deepEqual(weeklyRecipients(sent).sort(), owners);
    }),
    { numRuns: 4 }
  );
});
