import assert from "node:assert/strict";
import test from "node:test";
import fc from "fast-check";
import { hasPaidFixPackForReport } from "../worker/lib/paid-features.js";
import {
  ADMIN_FIX_REQUEST_MOVES,
  canMove,
  FIX_REQUEST_MONEY_RETURNED,
  FIX_REQUEST_STATUSES
} from "../shared/billing-states.js";
import {
  boughtFixPack,
  dodoEvents,
  ORIGIN,
  OWNER,
  REPORT_ID,
  send,
  stubDodo,
  webhook
} from "./support/dodo-fix-pack.mjs";

const PRICE = 9900;
const ADMIN_TOKEN = "admin-token";
const CLOSING_DISPUTES = ["disputeWon", "disputeLost", "disputeAccepted", "disputeCancelled", "disputeExpired"];
const FORFEITING_DISPUTES = ["disputeLost", "disputeAccepted"];
const OPENING_DISPUTES = ["disputeOpened", "disputeChallenged"];
const REFUNDS = { partialRefund: 1000, secondPartialRefund: 8900, fullRefund: PRICE };
const EVENT_NAMES = [
  "paid",
  "processing",
  "failedRetry",
  ...Object.keys(REFUNDS),
  "refundFailed",
  ...OPENING_DISPUTES,
  ...CLOSING_DISPUTES
];

const dodo = { paid: false };

/** @param {any} order @param {any} item */
function allEvents(order, item) {
  const events = dodoEvents(order, item);
  const money = (extra) => ({ payment_id: "pay_1", currency: "USD", brand_id: "brand-1", ...extra });
  return {
    ...events,
    secondPartialRefund: {
      type: "refund.succeeded",
      data: money({ refund_id: "ref_part_2", total_amount: REFUNDS.secondPartialRefund, is_partial: true })
    },
    disputeAccepted: { type: "dispute.accepted", data: money({ dispute_id: "dsp_1" }) },
    disputeCancelled: { type: "dispute.cancelled", data: money({ dispute_id: "dsp_1" }) },
    disputeExpired: { type: "dispute.expired", data: money({ dispute_id: "dsp_1" }) }
  };
}

/** @param {any} real */
function snapshot(real) {
  return {
    orders: real.db.rows("SELECT * FROM fix_requests ORDER BY id"),
    refunds: real.db.rows("SELECT refund_key, amount FROM fix_request_refunds ORDER BY refund_key"),
    payments: real.db.rows("SELECT * FROM fix_request_payments ORDER BY payment_id"),
    ledger: real.db.rows("SELECT webhook_id, status FROM dodo_webhook_events ORDER BY webhook_id")
  };
}

/** @param {any} real */
const theOrder = (real) => real.db.rows("SELECT * FROM fix_requests WHERE id = ?", real.order.id)[0];

/** @param {any} real */
const refundTotal = (real) =>
  real.db
    .rows("SELECT amount FROM fix_request_refunds WHERE fix_request_id = ?", real.order.id)
    .reduce((sum, row) => sum + Number(row.amount || 0), 0);

/** @param {{ seen: Set<string>, reconciled: boolean }} model */
function expectedAccess(model) {
  const { seen } = model;
  if (!seen.has("paid") && !model.reconciled) return false;
  if (seen.has("refundFailed")) return false;
  const refunded = Object.entries(REFUNDS).reduce((sum, [name, amount]) => sum + (seen.has(name) ? amount : 0), 0);
  if (refunded >= PRICE) return false;
  if (FORFEITING_DISPUTES.some((name) => seen.has(name))) return false;
  const opened = OPENING_DISPUTES.some((name) => seen.has(name));
  return !opened || CLOSING_DISPUTES.some((name) => seen.has(name));
}

/** @param {string} from @param {string} to @param {number} writes */
const movesWithin = (from, to, writes) =>
  canMove("fix_requests", from, to) ||
  (writes > 1 &&
    FIX_REQUEST_STATUSES.some((mid) => canMove("fix_requests", from, mid) && canMove("fix_requests", mid, to)));

/** @param {any} model @param {any} real @param {string} step @param {any} before @param {number} [writes] */
async function holdsInvariants(model, real, step, before, writes = 1) {
  const row = theOrder(real);
  assert.ok(
    movesWithin(before.status, row.status, writes),
    `${step} moved the order from ${before.status} to ${row.status}, which is not an edge`
  );
  if (before.paidAt) assert.equal(row.paid_at, before.paidAt, `${step} moved paid_at`);
  assert.ok(refundTotal(real) >= before.refunded, `${step} shrank the refund total`);
  const unlocked = await hasPaidFixPackForReport(real.env, OWNER, REPORT_ID);
  if (row.status === "refund_failed") assert.equal(unlocked, false, `${step} left a failed refund unlocked`);
  assert.equal(
    unlocked,
    expectedAccess(model),
    `${step}: status ${row.status}, events ${[...model.seen].join(", ")}, reconciled ${model.reconciled}`
  );
  assert.ok(real.db.rows("SELECT id FROM fix_requests WHERE paid_at IS NOT NULL").length <= 1, "one paid order");
}

/** @param {any} model @param {string} name */
function record(model, name) {
  const closed = CLOSING_DISPUTES.some((event) => model.seen.has(event));
  if (OPENING_DISPUTES.includes(name) && closed) return;
  model.seen.add(name);
  if (name === "paid") model.paidOnce = true;
}

/** @param {any} real */
const beforeStep = (real) => {
  const row = theOrder(real);
  return { status: row.status, paidAt: row.paid_at, refunded: refundTotal(real), row, state: snapshot(real) };
};

class Deliver {
  /** @param {string} name */
  constructor(name) {
    this.name = name;
  }
  check() {
    return true;
  }
  /** @param {any} model @param {any} real */
  async run(model, real) {
    const before = beforeStep(real);
    const id = `wh_${this.name}`;
    const repeat = real.delivered.has(id);
    const result = await send(real.env, webhook(real.events[this.name], id));
    assert.ok(result.status < 500, `${this} answered ${result.status}: ${JSON.stringify(result.body)}`);
    real.delivered.add(id);
    if (repeat) assert.deepEqual(snapshot(real), before.state, `a repeated ${this.name} changed nothing`);
    if (OPENING_DISPUTES.includes(this.name) && CLOSING_DISPUTES.some((name) => model.seen.has(name)))
      assert.deepEqual(theOrder(real), before.row, `${this.name} after the dispute closed changed nothing`);
    if (this.name in REFUNDS && !model.seen.has(this.name))
      assert.ok(
        refundTotal(real) > before.refunded || !model.paidOnce,
        `a new refund id ${this.name} adds to the total`
      );
    if (this.name in REFUNDS && model.seen.has(this.name))
      assert.equal(refundTotal(real), before.refunded, `a repeated refund id ${this.name} adds nothing`);
    record(model, this.name);
    await holdsInvariants(model, real, String(this), before);
  }
  toString() {
    return `deliver ${this.name}`;
  }
}

class CheckPayment {
  /** @param {boolean} paidAtDodo */
  constructor(paidAtDodo) {
    this.paidAtDodo = paidAtDodo;
  }
  check() {
    return true;
  }
  /** @param {any} model @param {any} real */
  async run(model, real) {
    const before = beforeStep(real);
    dodo.paid = this.paidAtDodo;
    const result = await send(
      real.env,
      new Request(`${ORIGIN}/api/beta/fix-request/check-payment`, {
        method: "POST",
        headers: { "x-beta-session": real.token, "content-type": "application/json" },
        body: JSON.stringify({ reportId: REPORT_ID })
      })
    );
    assert.equal(result.status, 200, JSON.stringify(result.body));
    if (result.body.checked && this.paidAtDodo) {
      assert.ok(
        ["unlocked", "applied", "already_paid", "refused"].includes(result.body.outcome),
        JSON.stringify(result.body)
      );
      if (["unlocked", "applied"].includes(result.body.outcome)) {
        model.reconciled = true;
        model.paidOnce = true;
      }
    }
    if (result.body.checked && !this.paidAtDodo) assert.equal(result.body.outcome, "unpaid");
    await holdsInvariants(model, real, String(this), before);
  }
  toString() {
    return `check payment (Dodo says ${this.paidAtDodo ? "paid" : "unpaid"})`;
  }
}

class Checkout {
  check() {
    return true;
  }
  /** @param {any} model @param {any} real */
  async run(model, real) {
    const before = beforeStep(real);
    const result = await send(
      real.env,
      new Request(`${ORIGIN}/api/beta/fix-request`, {
        method: "POST",
        headers: { "x-beta-session": real.token, "content-type": "application/json" },
        body: JSON.stringify({ reportId: REPORT_ID })
      })
    );
    assert.ok(result.status < 500, JSON.stringify(result.body));
    if (FIX_REQUEST_MONEY_RETURNED.includes(before.status))
      assert.notEqual(result.body?.checkoutAvailable, true, `checkout reopened on a ${before.status} order`);
    if (before.paidAt) assert.notEqual(result.body?.mode, "checkout", "a paid order never offers checkout again");
    await holdsInvariants(model, real, String(this), before);
  }
  toString() {
    return "checkout again";
  }
}

class AdminSet {
  /** @param {"in_progress" | "note"} change @param {string | null} raceWith */
  constructor(change, raceWith) {
    this.change = change;
    this.raceWith = raceWith;
  }
  check() {
    return true;
  }
  /** @param {any} model @param {any} real */
  async run(model, real) {
    const before = beforeStep(real);
    const body = this.change === "in_progress" ? { status: "in_progress" } : { adminNote: `note ${Date.now()}` };
    const patch = send(
      real.env,
      new Request(`${ORIGIN}/admin/fix-requests/${real.order.id}`, {
        method: "PATCH",
        headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "content-type": "application/json" },
        body: JSON.stringify(body)
      })
    );
    const id = this.raceWith ? `wh_${this.raceWith}` : "";
    const hook = this.raceWith ? send(real.env, webhook(real.events[this.raceWith], id)) : null;
    const [result, hooked] = await Promise.all([patch, hook]);
    assert.ok(
      [200, 400, 409].includes(result.status),
      `${this} answered ${result.status}: ${JSON.stringify(result.body)}`
    );
    if (hooked) assert.ok(hooked.status < 500, `${this} webhook answered ${hooked.status}`);
    if (this.raceWith) {
      real.delivered.add(id);
      record(model, this.raceWith);
    }
    const row = theOrder(real);
    if (result.status === 200 && this.change === "in_progress") {
      const [write] = real.db.rows(
        "SELECT from_status FROM fix_request_events WHERE event = 'admin_status_update' ORDER BY rowid DESC LIMIT 1"
      );
      const from = write?.from_status || "";
      if (!this.raceWith) assert.equal(from, before.status, `${this} wrote over ${from}, not ${before.status}`);
      assert.ok(
        from === "in_progress" || ADMIN_FIX_REQUEST_MOVES.get(from)?.has("in_progress"),
        `the admin moved ${from} to in_progress`
      );
      assert.ok(!FIX_REQUEST_MONEY_RETURNED.includes(from), `the admin started work on a ${from} order`);
    }
    if (!this.raceWith && result.status !== 200)
      assert.deepEqual(row, before.row, `a refused ${this} changed the order`);
    await holdsInvariants(model, real, String(this), before, this.raceWith ? 2 : 1);
  }
  toString() {
    return `admin ${this.change}${this.raceWith ? ` racing ${this.raceWith}` : ""}`;
  }
}

const commands = [
  fc.constantFrom(...EVENT_NAMES).map((name) => new Deliver(name)),
  fc.constantFrom(...EVENT_NAMES).map((name) => new Deliver(name)),
  fc.boolean().map((paid) => new CheckPayment(paid)),
  fc.constant(new Checkout()),
  fc
    .record({
      change: fc.constantFrom("in_progress", "note"),
      raceWith: fc.option(fc.constantFrom(...EVENT_NAMES), { nil: null })
    })
    .map(({ change, raceWith }) => new AdminSet(change, raceWith))
];

test("Fix Pack orders stay consistent under any sequence of webhooks, repeats, payment checks, checkouts and admin edits", async () => {
  const restore = stubDodo((url) => {
    if (url.endsWith("/checkouts/cs_1")) return Response.json({ payment_id: dodo.paid ? "pay_1" : "" });
    if (url.endsWith("/payments/pay_1")) return Response.json(dodo.payment);
    return null;
  });
  try {
    await fc.assert(
      fc.asyncProperty(fc.commands(commands, { maxCommands: 14 }), async (steps) => {
        const bought = await boughtFixPack();
        const env = { ...bought.env, ADMIN_EXPORT_TOKEN: ADMIN_TOKEN };
        const events = allEvents(bought.order, bought.item);
        dodo.paid = false;
        dodo.payment = events.paid.data;
        const real = { ...bought, env, events, delivered: new Set() };
        const model = { seen: new Set(), reconciled: false, paidOnce: false };
        await fc.asyncModelRun(() => ({ model, real }), steps);
      }),
      { numRuns: 300, includeErrorInReport: true }
    );
  } finally {
    restore();
  }
});

async function freshOrder() {
  const bought = await boughtFixPack();
  const events = allEvents(bought.order, bought.item);
  dodo.paid = false;
  dodo.payment = events.paid.data;
  const deliver = (name, id = `wh_${name}`) => send(bought.env, webhook(events[name], id));
  const row = () => bought.db.rows("SELECT * FROM fix_requests WHERE id = ?", bought.order.id)[0];
  const unlocked = () => hasPaidFixPackForReport(bought.env, OWNER, REPORT_ID);
  return { ...bought, deliver, row, unlocked };
}

const withDodo = async (run) => {
  const restore = stubDodo((url) => {
    if (url.endsWith("/checkouts/cs_1")) return Response.json({ payment_id: dodo.paid ? "pay_1" : "" });
    if (url.endsWith("/payments/pay_1")) return Response.json(dodo.payment);
    return null;
  });
  try {
    await run();
  } finally {
    restore();
  }
};

test("a payment webhook under a new id after a failed refund keeps the order locked and sends no second paid email", () =>
  withDodo(async () => {
    const order = await freshOrder();
    await order.deliver("paid");
    await order.deliver("refundFailed");
    const late = await order.deliver("paid", "wh_paid_redelivered");
    assert.equal(order.row().status, "refund_failed");
    assert.equal(await order.unlocked(), false);
    assert.equal(late.body.paid, false);
    assert.equal(late.body.paymentNotification, undefined);
  }));

test("the real payment webhook after a payment check unlocked the order and a refund failed keeps it locked", () =>
  withDodo(async () => {
    const order = await freshOrder();
    dodo.paid = true;
    const checked = await send(
      order.env,
      new Request(`${ORIGIN}/api/beta/fix-request/check-payment`, {
        method: "POST",
        headers: { "x-beta-session": order.token, "content-type": "application/json" },
        body: JSON.stringify({ reportId: REPORT_ID })
      })
    );
    assert.equal(checked.body.outcome, "unlocked");
    await order.deliver("refundFailed");
    const late = await order.deliver("paid");
    assert.equal(order.row().status, "refund_failed");
    assert.equal(await order.unlocked(), false);
    assert.equal(late.body.paymentNotification, undefined);
  }));

for (const forfeit of FORFEITING_DISPUTES)
  for (const later of ["disputeWon", "disputeCancelled", "disputeExpired", ...OPENING_DISPUTES])
    test(`after ${forfeit}, a later ${later} leaves the order disputed and locked`, () =>
      withDodo(async () => {
        const order = await freshOrder();
        await order.deliver("paid");
        await order.deliver(forfeit);
        const before = order.row();
        await order.deliver(later);
        assert.deepEqual(order.row(), before);
        assert.equal(await order.unlocked(), false);
      }));

for (const resolved of ["disputeWon", "disputeCancelled", "disputeExpired"])
  test(`a forfeit after ${resolved} still locks the order`, () =>
    withDodo(async () => {
      const order = await freshOrder();
      await order.deliver("paid");
      await order.deliver("disputeOpened");
      await order.deliver(resolved);
      assert.equal(await order.unlocked(), true);
      await order.deliver("disputeLost");
      assert.equal(order.row().status, "disputed");
      assert.equal(await order.unlocked(), false);
    }));

for (const [early, status] of [
  ["fullRefund", "refunded"],
  ["refundFailed", "refund_failed"],
  ["disputeOpened", "disputed"]
])
  test(`a ${early} recorded before the payment settles to ${status} in one move when the payment arrives`, () =>
    withDodo(async () => {
      const order = await freshOrder();
      await order.deliver(early);
      const from = order.row().status;
      const paid = await order.deliver("paid");
      assert.equal(order.row().status, status);
      assert.ok(canMove("fix_requests", from, status), `${from} to ${status} is an edge`);
      assert.ok(order.row().paid_at, "the payment is still recorded");
      assert.equal(paid.body.paymentNotification, undefined);
      assert.equal(await order.unlocked(), false);
    }));

const adminStartsWork = (order) =>
  send(
    { ...order.env, ADMIN_EXPORT_TOKEN: ADMIN_TOKEN },
    new Request(`${ORIGIN}/admin/fix-requests/${order.order.id}`, {
      method: "PATCH",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify({ status: "in_progress" })
    })
  );

test("an admin can't start work on a disputed order, and can once the dispute expires and the order is paid again", () =>
  withDodo(async () => {
    const order = await freshOrder();
    await order.deliver("paid");
    await order.deliver("disputeChallenged");
    const refused = await adminStartsWork(order);
    assert.notEqual(refused.status, 200);
    assert.equal(order.row().status, "disputed");
    await order.deliver("disputeExpired");
    assert.equal(order.row().status, "paid");
    const started = await adminStartsWork(order);
    assert.equal(started.status, 200);
    assert.equal(order.row().status, "in_progress");
  }));
