import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import fc from "fast-check";
import {
  buildTimeline,
  cohortTable,
  featureAdoption,
  firstTouchChannels,
  lifetimeRevenueByChannel,
  monthlyMinor,
  mrrMovements,
  saveOutcomes
} from "../shared/revenue-metrics.js";
import { buildOpsDigestEmail } from "../shared/fulfillment.js";
import { createTestD1 } from "./support/d1.mjs";

const NOW = Date.parse("2026-12-05T12:00:00.000Z");
const DAY = 86_400_000;
const OFFERS = ["proof_monitoring", "agency_workspace"];

const changeArb = fc.record({
  owner: fc.constantFrom("a", "b", "c", "d", "e", "f"),
  offer: fc.constantFrom(...OFFERS),
  at: fc.integer({ min: NOW - 500 * DAY, max: NOW }),
  mrrMinor: fc.oneof(fc.constant(0), fc.integer({ min: 1, max: 100_000 }))
});

test("property: every month start + new + expansion + reactivation - contraction - churn = end, and NRR/GRR stay in bounds", () => {
  fc.assert(
    fc.property(fc.array(changeArb, { maxLength: 60 }), (changes) => {
      const { months, trailing } = mrrMovements(buildTimeline(changes), { now: NOW, months: 12 });
      assert.equal(months.length, 12);
      months.forEach((row, index) => {
        assert.equal(
          row.startMinor +
            row.newMinor +
            row.expansionMinor +
            row.reactivationMinor -
            row.contractionMinor -
            row.churnMinor,
          row.endMinor
        );
        if (index) assert.equal(row.startMinor, months[index - 1].endMinor);
        for (const key of ["newMinor", "expansionMinor", "reactivationMinor", "contractionMinor", "churnMinor"])
          assert.ok(row[key] >= 0);
        if (row.startMinor === 0) assert.equal(row.nrrPct, null);
        else {
          assert.ok(row.grrPct >= 0 && row.grrPct <= 100, `GRR ${row.grrPct}`);
          assert.ok(row.nrrPct >= row.grrPct, `NRR ${row.nrrPct} < GRR ${row.grrPct}`);
        }
        assert.equal(row.arpaMinor, row.endAccounts ? Math.round(row.endMinor / row.endAccounts) : 0);
      });
      if (trailing.baseMinor) {
        assert.ok(trailing.grrPct >= 0 && trailing.grrPct <= 100);
        assert.ok(trailing.nrrPct >= trailing.grrPct);
      }
    }),
    { numRuns: 200 }
  );
});

test("a first payment is new, a later return is reactivation, a bigger plan is expansion", () => {
  const at = (iso) => Date.parse(iso);
  const timeline = buildTimeline([
    { owner: "a", offer: "proof_monitoring", at: at("2026-10-03T00:00:00Z"), mrrMinor: 9900 },
    { owner: "a", offer: "proof_monitoring", at: at("2026-11-02T00:00:00Z"), mrrMinor: 0 },
    { owner: "a", offer: "proof_monitoring", at: at("2026-12-02T00:00:00Z"), mrrMinor: 9900 },
    { owner: "b", offer: "proof_monitoring", at: at("2026-10-10T00:00:00Z"), mrrMinor: 9900 },
    { owner: "b", offer: "agency_workspace", at: at("2026-12-01T00:00:00Z"), mrrMinor: 24900 }
  ]);
  const { months } = mrrMovements(timeline, { now: NOW, months: 3 });
  assert.deepEqual(
    months.map((row) => [
      row.month,
      row.newMinor,
      row.churnMinor,
      row.reactivationMinor,
      row.expansionMinor,
      row.endMinor
    ]),
    [
      ["2026-10", 19800, 0, 0, 0, 19800],
      ["2026-11", 0, 9900, 0, 0, 9900],
      ["2026-12", 0, 0, 9900, 24900, 44700]
    ]
  );
  assert.equal(months[2].nrrPct, 351.5);
  assert.equal(months[2].grrPct, 100);
});

test("yearly and weekly prices become monthly amounts", () => {
  assert.equal(monthlyMinor(99000, "Year", 1), 8250);
  assert.equal(monthlyMinor(9900, "month", 1), 9900);
  assert.equal(monthlyMinor(0, "month", 1), 0);
});

test("cohorts, adoption and cancel outcomes read the same timeline", () => {
  const timeline = buildTimeline([
    { owner: "p", offer: "proof_monitoring", at: Date.parse("2026-11-10T00:00:00Z"), mrrMinor: 9900 },
    { owner: "p", offer: "proof_monitoring", at: Date.parse("2026-11-20T00:00:00Z"), mrrMinor: 0 },
    { owner: "p", offer: "proof_monitoring", at: Date.parse("2026-12-02T00:00:00Z"), mrrMinor: 9900 },
    { owner: "q", offer: "agency_workspace", at: Date.parse("2026-11-15T00:00:00Z"), mrrMinor: 24900 },
    { owner: "q", offer: "agency_workspace", at: Date.parse("2026-11-25T00:00:00Z"), mrrMinor: 0 }
  ]);
  const cohorts = cohortTable({
    signups: [
      { owner: "p", at: Date.parse("2026-11-01T00:00:00Z") },
      { owner: "q", at: Date.parse("2026-11-03T00:00:00Z") },
      { owner: "r", at: Date.parse("2026-11-04T00:00:00Z") }
    ],
    audits: [
      { owner: "p", month: "2026-11" },
      { owner: "r", month: "2026-12" }
    ],
    timeline,
    now: NOW,
    cohorts: 2
  });
  assert.deepEqual(cohorts[0], { cohort: "2026-11", size: 3, cells: cohorts[0].cells });
  assert.deepEqual(
    cohorts[0].cells.map((cell) => [cell.n, cell.paying, cell.auditing]),
    [
      [0, 0, 1],
      [1, 1, 1]
    ]
  );
  assert.equal(cohorts[1].cells.length, 1);

  const adoption = featureAdoption({
    uses: [
      { feature: "api_call", owner: "p", at: Date.parse("2026-12-03T00:00:00Z") },
      { feature: "api_call", owner: "z", at: Date.parse("2026-12-04T00:00:00Z") },
      { feature: "api_call", owner: "p", at: Date.parse("2026-12-04T00:00:00Z") }
    ],
    timeline,
    now: NOW,
    weeks: 2
  });
  assert.equal(adoption.weeks[1], "2026-11-30");
  assert.deepEqual(adoption.features.find((row) => row.key === "api_call").weekly[1], {
    free: 1,
    proof_monitoring: 1,
    agency_workspace: 0
  });
  assert.deepEqual(adoption.accounts[1], { proof_monitoring: 1, agency_workspace: 0 });

  const outcomes = saveOutcomes(
    [
      { owner: "p", at: Date.parse("2026-11-20T00:00:00Z"), reason: "price" },
      { owner: "q", at: Date.parse("2026-11-25T00:00:00Z"), reason: "price", offer: "half-off", accepted: true },
      { owner: "q", at: Date.parse("2026-11-25T00:00:00Z"), reason: "" }
    ],
    timeline
  );
  assert.deepEqual(outcomes.byReason[0], {
    key: "price",
    total: 2,
    saved: 1,
    churned: 0,
    reactivated: 1,
    saveRatePct: 50,
    reactivationPct: 50
  });
  assert.equal(outcomes.byReason[1].key, "no answer");
  assert.equal(outcomes.byReason[1].churned, 1);
  assert.equal(outcomes.byOffer.find((row) => row.key === "half-off").saved, 1);
});

const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const iso = (ms) => new Date(ms).toISOString();

function seed(db) {
  const now = Date.now();
  db.insert("dodo_webhook_events", {
    webhook_id: "wh-year",
    event_type: "subscription.active",
    payment_id: "sub_1",
    status: "processed",
    payload_json: JSON.stringify({
      type: "subscription.active",
      data: {
        recurring_pre_tax_amount: 99000,
        currency: "USD",
        payment_frequency_interval: "Year",
        payment_frequency_count: 1
      }
    }),
    first_received_at: iso(now - 40 * DAY),
    last_received_at: iso(now - 40 * DAY),
    created_at: iso(now - 40 * DAY),
    updated_at: iso(now - 40 * DAY)
  });
  const event = (id, owner, offer, name, from, to, daysAgo, detail = {}) =>
    db.insert("offer_entitlement_events", {
      id,
      entitlement_id: `ent-${owner}`,
      owner_email: owner,
      offer_key: offer,
      event: name,
      from_status: from,
      to_status: to,
      detail_json: JSON.stringify(detail),
      created_at: iso(now - daysAgo * DAY)
    });
  event("e1", "year@acme.dev", "proof_monitoring", "subscription_active", "", "active", 40, { webhookId: "wh-year" });
  event("e2", "gone@acme.dev", "agency_workspace", "subscription_active", "", "active", 50);
  event(
    "00000000-0000-4000-8000-000000000003",
    "gone@acme.dev",
    "agency_workspace",
    "subscription_inactive",
    "active",
    "cancelled",
    5
  );
  db.insert("cancel_feedback", {
    event_id: "00000000-0000-4000-8000-000000000003",
    owner_email: "gone@acme.dev",
    offer_key: "agency_workspace",
    reason: "price",
    detail: "",
    answered_at: iso(now - 4 * DAY)
  });
  db.insert("waitlist_leads", {
    email: "year@acme.dev",
    utm_source: "launch",
    created_at: iso(now - 45 * DAY),
    updated_at: iso(now - 45 * DAY)
  });
  db.insert("waitlist_leads", {
    email: "YEAR@acme.dev",
    utm_source: "newsletter",
    created_at: iso(now - 10 * DAY),
    updated_at: iso(now - 10 * DAY)
  });
  const payment = (webhookId, eventType, paymentId, data, daysAgo) =>
    db.insert("dodo_webhook_events", {
      webhook_id: webhookId,
      event_type: eventType,
      payment_id: paymentId,
      status: "processed",
      payload_json: JSON.stringify({ type: eventType, data }),
      first_received_at: iso(now - daysAgo * DAY),
      last_received_at: iso(now - daysAgo * DAY),
      created_at: iso(now - daysAgo * DAY),
      updated_at: iso(now - daysAgo * DAY)
    });
  const paid = { customer: { email: "Year@acme.dev" }, subscription_id: "sub_1", currency: "USD" };
  payment("wh-pay-1", "payment.succeeded", "pay_1", { ...paid, total_amount: 106000, tax: 7000 }, 40);
  payment("wh-pay-1-again", "payment.succeeded", "pay_1", { ...paid, total_amount: 106000, tax: 7000 }, 40);
  payment("wh-pay-2", "payment.succeeded", "pay_2", { ...paid, total_amount: 5000, tax: 0 }, 20);
  payment("wh-refund-2", "refund.succeeded", "pay_2", { ...paid, total_amount: 5000 }, 19);
  db.insert("fix_requests", {
    id: "fr-1",
    report_id: "r-1",
    target_url: "https://acme.dev/",
    target_host: "acme.dev",
    owner_email: "year@acme.dev",
    status: "refunded",
    is_test: 0,
    payment_amount: 3900,
    payment_currency: "USD",
    paid_at: iso(now - 3 * DAY),
    refunded_at: iso(now - 2 * DAY),
    created_at: iso(now - 3 * DAY),
    updated_at: iso(now - 2 * DAY)
  });
}

test("the admin endpoint and the digest show real MRR, yearly at a twelfth, plus refund rate and cancel outcomes", async () => {
  const { app } = await import("../worker/index.js");
  const { revenueDigest } = await import("../worker/routes/admin-metrics.js");
  const db = createTestD1();
  seed(db);
  const env = { WAITLIST_DB: db, ADMIN_EXPORT_TOKEN: "admin-token" };
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const get = (path, headers = {}) => app.fetch(new Request(`https://seofixkit.com${path}`, { headers }), env, ctx);

  assert.equal((await get("/admin/metrics/revenue")).status, 401);
  const response = await get("/admin/metrics/revenue", { authorization: "Bearer admin-token" });
  assert.equal(response.status, 200);
  const body = await response.json();
  const latest = body.mrr.months.at(-1);
  assert.equal(latest.endMinor, 8250);
  assert.equal(latest.endAccounts, 1);
  assert.deepEqual(body.pricing, { priced: 1, estimated: 1 });
  assert.equal(body.rates.fixPacks.refundPct, 100);
  assert.equal(body.saveOutcomes.byReason[0].key, "price");
  assert.equal(body.saveOutcomes.byReason[0].churned, 1);
  const launch = body.channels.find((row) => row.channel === "launch");
  assert.deepEqual([launch.signIns, launch.payers, launch.fixPackMinor], [1, 1, 0]);
  assert.equal(launch.subscriptionMinor, 99000);
  assert.equal(launch.estimatedPayers, 0);
  assert.equal(launch.ltvMinor, launch.revenueMinor);
  assert.equal(
    body.channels.find((row) => row.channel === "newsletter"),
    undefined
  );
  assert.equal(body.channels.find((row) => row.channel === "unknown").payers, 1);
  assert.equal(body.cohorts.length, 12);
  assert.equal(body.adoption.features.length, 8);

  const revenue = await revenueDigest(env);
  const email = buildOpsDigestEmail({
    appOrigin: "https://seofixkit.com",
    snapshot: {
      openPaid: 0,
      overdue: 0,
      sales: { fixPacksKept7d: 0, fixPacksKeptAllTime: 3 },
      revenue
    }
  });
  assert.match(email.text, /Fix Packs delivered and kept: 0 in the last 7 days, 3 all time\nMRR \$83 from 1 accounts/);
  assert.match(email.text, /Fix Packs, 30 days: 1 refunded \(100%\), 0 disputed \(0%\) of 1 paid/);
});

test("API calls and MCP tool calls land in product_events as one counted row per owner per day", async () => {
  const { app } = await import("../worker/index.js");
  const db = createTestD1();
  const secret = `sfk_live_${randomBytes(24).toString("hex")}`;
  db.insert("api_tokens", {
    id: crypto.randomUUID(),
    owner_email: "Dev@Acme.dev",
    token_hash: sha256(secret),
    token_prefix: secret.slice(0, 12),
    label: "test",
    scopes_json: "[]",
    status: "active",
    created_at: iso(Date.now()),
    updated_at: iso(Date.now())
  });
  const env = { WAITLIST_DB: db };
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  for (const headers of [{}, {}, { "x-seofixkit-mcp-tool": "1" }]) {
    await app.fetch(
      new Request("https://seofixkit.com/v1/projects", { headers: { authorization: `Bearer ${secret}`, ...headers } }),
      env,
      ctx
    );
  }
  assert.deepEqual(db.rows("SELECT owner_email, event, count FROM product_events ORDER BY event"), [
    { owner_email: "dev@acme.dev", event: "api_call", count: 2 },
    { owner_email: "dev@acme.dev", event: "mcp_call", count: 1 }
  ]);
});

test("lifetime revenue lands once, in full, on each buyer's first-touch channel", () => {
  const owners = ["a", "b", "c", "d", "e"];
  const leadArb = fc.record({
    owner: fc.constantFrom(...owners),
    channel: fc.constantFrom("launch", "x.com", "direct"),
    created_at: fc.integer({ min: 0, max: 1000 }).map((n) => iso(NOW - n * DAY))
  });
  const moneyArb = fc.record({ owner: fc.constantFrom(...owners, "z"), minor: fc.integer({ min: 0, max: 50_000 }) });
  fc.assert(
    fc.property(
      fc.array(leadArb, { maxLength: 20 }),
      fc.array(moneyArb, { maxLength: 10 }),
      fc.array(moneyArb, { maxLength: 10 }),
      (leads, fixPacks, payments) => {
        const channels = firstTouchChannels(leads);
        for (const [owner, channel] of channels) {
          const earliest = leads
            .filter((lead) => lead.owner === owner)
            .sort((x, y) => x.created_at.localeCompare(y.created_at))[0];
          assert.equal(channel, earliest.channel);
        }
        const rows = lifetimeRevenueByChannel({ channels, fixPacks, payments, now: NOW });
        const total = [...fixPacks, ...payments].reduce((sum, row) => sum + row.minor, 0);
        assert.equal(
          rows.reduce((sum, row) => sum + row.revenueMinor, 0),
          total
        );
        const payers = new Set([...fixPacks, ...payments].filter((row) => row.minor > 0).map((row) => row.owner));
        assert.equal(
          rows.reduce((sum, row) => sum + row.payers, 0),
          payers.size
        );
        assert.equal(
          rows.reduce((sum, row) => sum + row.signIns, 0),
          channels.size
        );
      }
    )
  );
});
