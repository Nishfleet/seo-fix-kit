import assert from "node:assert/strict";
import test from "node:test";
import {
  MIN_PAID_PER_VARIANT,
  PAYWALL_EXPERIMENTS,
  activeExperiments,
  applyPaywallParams,
  assignVariant,
  variantForBucket
} from "../shared/paywall-experiments.js";
import {
  experimentReport,
  experimentResults,
  experimentVerdict,
  paywallAssignments
} from "../worker/lib/paywall-experiments.js";
import { createTestD1 } from "./support/d1.mjs";

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-16T12:00:00.000Z");
const iso = (ms) => new Date(ms).toISOString();

const experiment = (overrides = {}) => ({
  key: "test-paywall",
  enabled: true,
  surface: "pricing",
  description: "",
  variants: [
    { key: "control", weight: 50, params: {} },
    { key: "fix_pack_first", weight: 50, params: { featuredPlan: "fix_pack" } }
  ],
  ...overrides
});

test("the shipped example experiment is off, so no surface has a running experiment", () => {
  assert.ok(PAYWALL_EXPERIMENTS.length >= 1);
  assert.ok(PAYWALL_EXPERIMENTS.every((entry) => entry.enabled === false));
  assert.deepEqual(activeExperiments(PAYWALL_EXPERIMENTS, "pricing"), []);
  assert.deepEqual(activeExperiments([experiment({ variants: [{ key: "only", weight: 1, params: {} }] })]), []);
  assert.equal(activeExperiments([experiment()], "pricing").length, 1);
  assert.equal(activeExperiments([experiment()], "billing").length, 0);
});

test("a variant comes from a hash of the experiment key and the account, the same every time, weights respected", async () => {
  const one = await assignVariant(experiment(), "Owner@Acme.dev");
  const again = await assignVariant(experiment(), "owner@acme.dev ");
  assert.equal(one.key, again.key);
  assert.equal(await assignVariant(experiment(), ""), null);

  const counts = { control: 0, fix_pack_first: 0 };
  const lopsided = experiment({
    variants: [
      { key: "control", weight: 90, params: {} },
      { key: "fix_pack_first", weight: 10, params: {} }
    ]
  });
  for (let index = 0; index < 2000; index += 1)
    counts[(await assignVariant(lopsided, `person-${index}@acme.dev`)).key] += 1;
  assert.ok(counts.control > 1700 && counts.control < 1900, JSON.stringify(counts));

  let differs = 0;
  for (let index = 0; index < 200; index += 1) {
    const id = `salt-${index}@acme.dev`;
    const a = await assignVariant(experiment(), id);
    const b = await assignVariant(experiment({ key: "another-test" }), id);
    if (a.key !== b.key) differs += 1;
  }
  assert.ok(differs > 50, `salting by experiment key changes assignments (${differs})`);

  assert.equal(variantForBucket(experiment(), 0).key, "control");
  assert.equal(variantForBucket(experiment(), 0.999).key, "fix_pack_first");
});

test("the first exposure is recorded once and later weight changes never re-randomise an account", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const first = await paywallAssignments(env, "Buyer@Acme.dev", {
    surface: "pricing",
    experiments: [experiment()],
    now: iso(NOW)
  });
  assert.equal(first.length, 1);
  const flipped = experiment({
    variants: [
      { key: "control", weight: first[0].variant === "control" ? 0.000001 : 100, params: {} },
      { key: "fix_pack_first", weight: first[0].variant === "control" ? 100 : 0.000001, params: {} }
    ]
  });
  const later = await paywallAssignments(env, "buyer@acme.dev", {
    surface: "pricing",
    experiments: [flipped],
    now: iso(NOW + DAY)
  });
  assert.equal(later[0].variant, first[0].variant);
  const rows = db.rows(`SELECT * FROM paywall_exposures`);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].owner_email, "buyer@acme.dev");
  assert.equal(rows[0].first_exposed_at, iso(NOW));

  assert.deepEqual(await paywallAssignments(env, "", { surface: "pricing", experiments: [experiment()] }), []);
  assert.deepEqual(await paywallAssignments(env, "x@acme.dev", { surface: "pricing" }), []);
  assert.equal(db.rows(`SELECT * FROM paywall_exposures`).length, 1);
});

test("variant params move the highlight and badge to another plan, and unknown plans change nothing", () => {
  const plans = [
    { key: "free", featured: false },
    { key: "fix_pack", featured: false },
    { key: "proof_monitoring", featured: true, badge: "Recommended" }
  ];
  const moved = applyPaywallParams(plans, { featuredPlan: "fix_pack" });
  assert.deepEqual(
    moved.map((plan) => [plan.key, plan.featured, plan.badge]),
    [
      ["free", false, ""],
      ["fix_pack", true, "Recommended"],
      ["proof_monitoring", false, ""]
    ]
  );
  assert.equal(applyPaywallParams(plans, {}), plans);
  assert.equal(applyPaywallParams(plans, { featuredPlan: "nope" }), plans);
});

test("variant results count only what happened after exposure and refuse to call small samples", () => {
  const exposures = [
    { owner: "a@x.dev", variant: "control", at: iso(NOW - 10 * DAY) },
    { owner: "b@x.dev", variant: "control", at: iso(NOW - 10 * DAY) },
    { owner: "c@x.dev", variant: "fix_pack_first", at: iso(NOW - 10 * DAY) }
  ];
  const rows = {
    signups: [{ owner: "a@x.dev" }, { owner: "c@x.dev" }],
    trials: [{ owner: "a@x.dev", startedAt: iso(NOW - 9 * DAY), endsAt: iso(NOW - 2 * DAY) }],
    payments: [
      { owner: "a@x.dev", at: iso(NOW - 2 * DAY), kind: "subscription", amountMinor: 2900, currency: "USD" },
      { owner: "b@x.dev", at: iso(NOW - 20 * DAY), kind: "fix_pack", amountMinor: 9900, currency: "USD" },
      {
        owner: "c@x.dev",
        at: iso(NOW - 5 * DAY),
        kind: "fix_pack",
        amountMinor: 9900,
        refundedMinor: 9900,
        currency: "USD"
      }
    ]
  };
  const result = experimentResults(experiment(), exposures, rows, { now: NOW });
  const control = result.variants.find((row) => row.variant === "control");
  const other = result.variants.find((row) => row.variant === "fix_pack_first");
  assert.deepEqual(
    [control.exposures, control.signups, control.trials, control.paid, control.netMinor, control.netPerSignupMinor],
    [2, 1, 1, 1, 2900, 1450]
  );
  assert.deepEqual([other.exposures, other.paid, other.refunded, other.netMinor], [1, 1, 1, 0]);
  assert.equal(result.verdict.enough, false);
  assert.match(result.verdict.note, /Not enough data/);

  const big = (variant, net) => ({ variant, paid: MIN_PAID_PER_VARIANT, netPerSignupMinor: net });
  const verdict = experimentVerdict([big("control", 100), big("fix_pack_first", 140)]);
  assert.equal(verdict.enough, true);
  assert.equal(verdict.leader, "fix_pack_first");
  assert.match(verdict.note, /not a significance test/);
  assert.equal(experimentVerdict([big("control", 100)]).enough, false);
});

test("the admin report reads exposures from D1 and the variants API stays empty while nothing runs", async () => {
  const db = createTestD1();
  db.insert("paywall_exposures", {
    experiment: "old-test",
    owner_email: "a@x.dev",
    variant: "control",
    surface: "pricing",
    first_exposed_at: iso(NOW - 3 * DAY)
  });
  db.insert("waitlist_leads", { email: "a@x.dev", created_at: iso(NOW - 30 * DAY), updated_at: iso(NOW - 30 * DAY) });
  const report = await experimentReport({ WAITLIST_DB: db }, { now: NOW });
  assert.equal(report.experiments.length, 1);
  assert.equal(report.experiments[0].key, "old-test");
  assert.equal(report.experiments[0].enabled, false);
  assert.equal(report.experiments[0].variants[0].signups, 1);

  const { app } = await import("../worker/index.js");
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const get = (path) => app.fetch(new Request(`https://seofixkit.com${path}`), { WAITLIST_DB: db }, ctx);
  const ok = await get("/api/paywall/variants?surface=pricing");
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { ok: true, surface: "pricing", signedIn: false, experiments: [] });
  assert.equal((await get("/api/paywall/variants?surface=nope")).status, 400);
});
