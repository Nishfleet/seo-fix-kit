import assert from "node:assert/strict";
import test from "node:test";
import fc from "fast-check";
import { PLAN_PAUSED } from "../shared/billing-states.js";
import { hasAgencyWorkspace, hasSubscriptionPlan } from "../worker/lib/paid-features.js";
import {
  OWNER,
  PLANS,
  planWorld,
  plans,
  reversal,
  send,
  stubDodo,
  subscriptionEvent,
  webhook
} from "./support/dodo-plans.mjs";

const PERIOD_ENDS = [
  "2026-10-01T00:00:00.000Z",
  "2026-11-01T00:00:00.000Z",
  "2026-12-01T00:00:00.000Z",
  "2027-01-01T00:00:00.000Z"
];
const STARTS = ["active", "renewed", "unpaused"];
const ENDS = ["cancelled", "expired"];
const PLAN_NAMES = /** @type {const} */ (["pro", "agency"]);
const REVERSALS = ["refund.succeeded", "dispute.opened", "dispute.lost", "dispute.won"];
const REVOKING = ["refund.succeeded", "dispute.lost"];

/** @typedef {{ state: "none" | "live" | "paused" | "ended", row: boolean, end: string }} PlanModel */
/** @typedef {{ pro: PlanModel, agency: PlanModel, heldReversal: boolean }} Model */

/** @returns {Model} */
const freshModel = () => ({
  pro: { state: "none", row: false, end: "" },
  agency: { state: "none", row: false, end: "" },
  heldReversal: false
});

const later = (a, b) => (a > b ? a : b);

/** @param {Model} model @param {"pro" | "agency"} name @param {string} kind @param {string} end */
function applySubscription(model, name, kind, end) {
  const plan = model[name];
  if (STARTS.includes(kind)) {
    if (plan.row) {
      if (plan.state === "ended") return;
      if (plan.state === "paused" && end < plan.end) return;
      plan.state = "live";
      plan.end = later(plan.end, end);
    } else {
      if (plan.state === "ended") return;
      if (name === "pro" && model.agency.state === "live") return;
      Object.assign(plan, { row: true, state: "live", end });
    }
    if (name === "pro" && model.heldReversal) {
      plan.state = "ended";
      model.heldReversal = false;
    }
    if (name === "agency" && model.pro.row && ["live", "paused"].includes(model.pro.state)) model.pro.state = "ended";
    return;
  }
  if (PLAN_PAUSED.includes(kind)) {
    if (!plan.row || end < plan.end) return;
    if (plan.state !== "ended") plan.state = "paused";
    plan.end = later(plan.end, end);
    return;
  }
  plan.state = "ended";
  if (plan.row) plan.end = later(plan.end, end);
}

/** @param {Model} model @param {string} type */
function applyReversal(model, type) {
  if (!REVOKING.includes(type)) return;
  if (model.pro.row) model.pro.state = "ended";
  else model.heldReversal = true;
}

/** @param {any} row */
function stateOf(row) {
  if (!row) return "none";
  if (row.status === "active" && !row.revoked_at) return "live";
  if (PLAN_PAUSED.includes(row.status)) return "paused";
  return "ended";
}

/** @param {any} real */
const ledgerStatus = (real, id) =>
  real.db.rows("SELECT status FROM dodo_webhook_events WHERE webhook_id = ?", id)[0]?.status || "";

/** @param {Model} model @param {any} real @param {string} step @param {any[]} before */
async function matchesModel(model, real, step, before) {
  const rows = plans(real.db);
  const story = `${[...real.story, step].join(" → ")}`;
  for (const name of PLAN_NAMES) {
    const row = rows.find((entry) => entry.subscription_id === PLANS[name].subscriptionId);
    const expected = model[name];
    if (expected.row) assert.ok(row, `${story}: ${name} should have a plan row`);
    else assert.ok(!row, `${story}: ${name} should have no plan row, found ${JSON.stringify(row)}`);
    const seen = stateOf(row);
    assert.equal(seen, expected.row ? expected.state : "none", `${story}: ${name} is ${seen}`);
    const was = before.find((entry) => entry.id === row?.id);
    if (was?.current_period_end && row.current_period_end)
      assert.ok(row.current_period_end >= was.current_period_end, `${story}: ${name} paid-until date moved back`);
  }
  const subscribed = model.pro.state === "live" || model.agency.state === "live";
  assert.equal(await hasSubscriptionPlan(real.env, OWNER), subscribed, `${story}: subscription access`);
  assert.equal(await hasAgencyWorkspace(real.env, OWNER), model.agency.state === "live", `${story}: agency access`);
}

class DeliverSubscription {
  /** @param {"pro" | "agency"} name @param {string} kind @param {string} end */
  constructor(name, kind, end) {
    Object.assign(this, { name, kind, end });
  }
  check() {
    return true;
  }
  /** @param {Model} model @param {any} real */
  async run(model, real) {
    const before = plans(real.db);
    const id = `wh_${real.sent.length}`;
    const payload = subscriptionEvent(this.name, this.kind, this.end);
    const result = await send(real.env, webhook(payload, id));
    assert.ok(result.status < 500, `${this} answered ${result.status} ${JSON.stringify(result.body)}`);
    real.sent.push({ id, payload, apply: (m) => applySubscription(m, this.name, this.kind, this.end) });
    applySubscription(model, this.name, this.kind, this.end);
    await matchesModel(model, real, String(this), before);
    real.story.push(String(this));
  }
  toString() {
    return `${this.name} ${this.kind} until ${this.end.slice(0, 7)}`;
  }
}

class DeliverReversal {
  /** @param {string} type */
  constructor(type) {
    this.type = type;
  }
  check() {
    return true;
  }
  /** @param {Model} model @param {any} real */
  async run(model, real) {
    const before = plans(real.db);
    const id = `wh_${real.sent.length}`;
    const payload = reversal(this.type);
    const result = await send(real.env, webhook(payload, id));
    assert.ok(result.status < 500, `${this} answered ${result.status} ${JSON.stringify(result.body)}`);
    real.sent.push({ id, payload, apply: (m) => applyReversal(m, this.type) });
    applyReversal(model, this.type);
    await matchesModel(model, real, String(this), before);
    real.story.push(String(this));
  }
  toString() {
    return this.type;
  }
}

class Repeat {
  /** @param {number} pick */
  constructor(pick) {
    this.pick = pick;
  }
  check() {
    return true;
  }
  /** @param {Model} model @param {any} real */
  async run(model, real) {
    if (!real.sent.length) return;
    const earlier = real.sent[this.pick % real.sent.length];
    const before = plans(real.db);
    const settled = ["processed", "ignored"].includes(ledgerStatus(real, earlier.id));
    const result = await send(real.env, webhook(earlier.payload, earlier.id));
    assert.ok(result.status < 500, `${this} answered ${result.status} ${JSON.stringify(result.body)}`);
    if (settled) assert.deepEqual(plans(real.db), before, `repeating settled ${earlier.id} changed a plan`);
    else earlier.apply(model);
    await matchesModel(model, real, `${this} (${earlier.id})`, before);
    real.story.push(`${this} (${earlier.id})`);
  }
  toString() {
    return "repeat";
  }
}

const commands = [
  fc
    .record({
      name: fc.constantFrom(...PLAN_NAMES),
      kind: fc.constantFrom(...STARTS, ...PLAN_PAUSED, ...ENDS),
      end: fc.constantFrom(...PERIOD_ENDS)
    })
    .map(({ name, kind, end }) => new DeliverSubscription(name, kind, end)),
  fc
    .record({ name: fc.constantFrom(...PLAN_NAMES), end: fc.constantFrom(...PERIOD_ENDS) })
    .map(({ name, end }) => new DeliverSubscription(name, "active", end)),
  fc.constantFrom(...REVERSALS).map((type) => new DeliverReversal(type)),
  fc.nat().map((pick) => new Repeat(pick))
];

test("Pro and Agency access always matches a reference model of the webhooks, repeats, refunds and disputes received", async () => {
  const restore = stubDodo();
  try {
    await fc.assert(
      fc.asyncProperty(fc.commands(commands, { maxCommands: 16 }), async (steps) => {
        const world = planWorld();
        const real = { ...world, sent: [], story: [] };
        await fc.asyncModelRun(() => ({ model: freshModel(), real }), steps);
      }),
      { numRuns: 300, includeErrorInReport: true }
    );
  } finally {
    restore();
  }
});
