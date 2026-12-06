import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import fc from "fast-check";
import { gradeDrops, inventoryPages, inventorySummary, previousMonth } from "../shared/content-inventory.js";
import { buildGradeDropEmail, runContentInventory } from "../worker/lib/content-inventory.js";
import { saveGoogleConnection } from "../worker/lib/google.js";
import { contentInventoryFor } from "../worker/routes/content-inventory.js";
import { createTestD1 } from "./support/d1.mjs";

test("property: each page is listed once with its biggest search, busiest first, inside the plan's cap", () => {
  fc.assert(
    fc.property(
      fc.array(
        fc.record({
          page: fc.constantFrom("https://a.com/1", "https://a.com/2", "https://a.com/3", "not a url"),
          query: fc.constantFrom("crm", "best crm", "crm pricing", ""),
          clicks: fc.nat(500),
          impressions: fc.nat(5000)
        })
      ),
      fc.integer({ min: 0, max: 5 }),
      (raw, limit) => {
        const rows = raw.map((row) => ({
          keys: [row.page, row.query],
          clicks: row.clicks,
          impressions: row.impressions
        }));
        const pages = inventoryPages(rows, limit);
        assert.ok(pages.length <= limit);
        assert.equal(new Set(pages.map((page) => page.url)).size, pages.length);
        for (let i = 1; i < pages.length; i += 1) assert.ok(pages[i - 1].clicks >= pages[i].clicks);
        for (const page of pages) {
          assert.match(page.url, /^https:/);
          assert.ok(page.query);
          const best = Math.max(
            ...rows.filter((row) => row.keys[0] === page.url && row.keys[1]).map((row) => row.clicks)
          );
          const chosen = rows.filter((row) => row.keys[0] === page.url && row.keys[1] === page.query);
          assert.ok(chosen.some((row) => row.clicks === best));
        }
      }
    )
  );
  assert.equal(previousMonth("2026-01"), "2025-12");
  const drops = gradeDrops(
    [
      { url: "a", score: 80 },
      { url: "b", score: 70 },
      { url: "c", score: null }
    ],
    [
      { url: "a", score: 69, clicks: 1 },
      { url: "b", score: 61, clicks: 1 },
      { url: "c", score: 10, clicks: 1 }
    ]
  );
  assert.deepEqual(
    drops.map((row) => [row.url, row.change]),
    [["a", -11]]
  );
});

const OWNER = "owner@site.com";

const html = (title, body) =>
  `<html><head><title>${title}</title></head><body><h1>${title}</h1><p>${body}</p></body></html>`;

test("the monthly job grades the busiest pages, keeps a history and alerts on a 10-point drop", async () => {
  const db = createTestD1();
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    GOOGLE_OAUTH_CLIENT_ID: "client",
    GOOGLE_OAUTH_CLIENT_SECRET: "secret",
    GOOGLE_TOKEN_KEY: randomBytes(32).toString("base64url"),
    DATAFORSEO_LOGIN: "l",
    DATAFORSEO_PASSWORD: "p",
    SEOFIXKIT_EMAIL_FROM: "alerts@seofixkit.com",
    EMAIL: { send: async (message) => (sent.push(message), { messageId: "m1" }) }
  };
  await saveGoogleConnection(env, OWNER, {
    refreshToken: "refresh",
    scope: "https://www.googleapis.com/auth/webmasters.readonly",
    googleEmail: "owner@gmail.example"
  });
  const stamp = "2026-11-01T00:00:00.000Z";
  db.insert("offer_entitlements", {
    id: "ent",
    owner_email: OWNER,
    offer_key: "proof_monitoring",
    status: "active",
    source: "dodo_subscription",
    created_at: stamp,
    updated_at: stamp
  });
  db.insert("google_site_links", {
    owner_email: OWNER,
    target_host: "site.com",
    gsc_site_url: "sc-domain:site.com",
    updated_at: stamp
  });
  db.insert("api_webhooks", {
    id: "w1",
    owner_email: OWNER,
    url: "https://hooks.example.com/in",
    events_json: '["content.grade_dropped"]',
    created_at: stamp,
    updated_at: stamp
  });
  let rich = true;
  const rivalBody = Array.from(
    { length: 6 },
    () =>
      "Best crm pricing compared: seats, contracts, onboarding, support hours, integrations, reporting and migration costs explained for small teams."
  ).join(" ");
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const href = String(url);
    const reply = (value) => Response.json(value);
    if (href.startsWith("https://oauth2.googleapis.com/token")) return reply({ access_token: "ya29" });
    if (href.includes("/searchAnalytics/query"))
      return reply({
        rows: [
          { keys: ["https://site.com/pricing", "crm pricing"], clicks: 90, impressions: 900, position: 4.2 },
          { keys: ["https://site.com/pricing", "site crm"], clicks: 10, impressions: 100, position: 1 },
          { keys: ["https://other.com/x", "crm"], clicks: 500, impressions: 900, position: 1 }
        ]
      });
    if (href.startsWith("https://hooks.example.com/")) return new Response("ok");
    throw new Error(`unexpected ${href}`);
  };
  const vendorFetcher = async () =>
    Response.json({
      tasks: [
        {
          status_code: 20000,
          result: [
            {
              items: [1, 2, 3].map((n) => ({
                type: "organic",
                rank_group: n,
                url: `https://rival${n}.com/crm-pricing`,
                title: "CRM pricing"
              }))
            }
          ]
        }
      ]
    });
  const fetcher = async (url) => {
    const href = String(url);
    if (href.startsWith("https://site.com/"))
      return new Response(rich ? html("CRM pricing", rivalBody) : html("Hello", "Welcome."), {
        headers: { "content-type": "text/html" }
      });
    return new Response(html("CRM pricing", rivalBody), { headers: { "content-type": "text/html" } });
  };
  const options = { vendorFetcher, fetcher, privateAddressResolver: async () => false };
  const report = { url: "https://site.com/" };
  try {
    const november = Date.parse("2026-11-05T09:00:00Z");
    assert.deepEqual(await runContentInventory(env, { ...options, now: november }), {
      seeded: 1,
      graded: 1,
      finished: 1
    });
    const first = await contentInventoryFor(env, OWNER, report, "2026-11");
    assert.equal(first.rows.length, 1, "only the site's own pages, one row per page");
    assert.deepEqual([first.rows[0].query, first.rows[0].clicks, first.rows[0].status], ["crm pricing", 100, "done"]);
    const before = first.rows[0].score;
    assert.ok(before >= 60, `rich page grades well (${before})`);
    assert.deepEqual(await runContentInventory(env, { ...options, now: november + 3_600_000 }), {
      seeded: 0,
      graded: 0,
      finished: 0
    });

    rich = false;
    const december = Date.parse("2026-12-03T09:00:00Z");
    await runContentInventory(env, { ...options, now: december });
    const second = await contentInventoryFor(env, OWNER, report);
    assert.equal(second.month, "2026-12");
    assert.deepEqual(second.months, ["2026-12", "2026-11"]);
    const [row] = second.rows;
    assert.ok(row.score <= before - 10, `${row.score} vs ${before}`);
    assert.equal(row.previousScore, before);
    assert.equal(row.change, row.score - before);
    assert.equal(second.summary.dropped, 1);
    assert.equal(sent.length, 1);
    assert.match(sent[0].subject, /A page on site\.com fell behind its top results/);
    const events = (await db.prepare("SELECT event_type, payload_json FROM api_webhook_events").all()).results;
    assert.deepEqual(
      events.map((event) => event.event_type),
      ["content.grade_dropped"]
    );
    assert.equal(JSON.parse(events[0].payload_json).data.drops[0].previous_score, before);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("the grade drop email names each page, its search and both grades", () => {
  const email = buildGradeDropEmail(
    {
      site: "site.com",
      drops: [{ url: "https://site.com/a", query: "crm", score: 50, previousScore: 75 }],
      reportUrl: "https://seofixkit.com/beta"
    },
    { unsubscribeUrl: "https://seofixkit.com/u/x" }
  );
  assert.match(email.text, /https:\/\/site\.com\/a \("crm"\): 75 to 50/);
  assert.equal(inventorySummary([{ score: 85 }, { score: 65 }, { score: 30 }]).average, 60);
});
