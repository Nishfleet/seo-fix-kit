import { weekStarts } from "../../shared/revenue-metrics.js";
import { sha256Hex } from "./security.js";
import { fixPackPaymentsSince } from "./paid-features.js";

/** @typedef {{ owner?: string, at?: string | number, kind?: string, currency?: string, amountMinor?: number, refundedMinor?: number }} PaymentRow */
/** @typedef {{ owner?: string, startedAt?: string | number, endsAt?: string | number }} TrialRow */

const WEEK_MS = 7 * 86_400_000;
export const FUNNEL_WEEKS = 12;
export const REVENUE_CURRENCY = "USD";

export const FUNNEL_DEFINITIONS = Object.freeze({
  signups: "Signups: emails whose first sign-in request fell in that Monday-to-Sunday week (UTC), one per email.",
  trials: "Started trial: signups with a free Pro trial on record, whenever it started.",
  trialPaid:
    "Trial → paid: trials with a subscription charge above $0 on or after the trial start, out of trials that ended or paid. Trials still running are left out.",
  trialCancelled:
    "Cancelled in trial: trials that reached their end date with no subscription charge (cancelled, or the card failed), out of the same base.",
  trialRefunded: "Refunded after trial: trial payers whose first subscription charge was refunded in full.",
  paid: "Paid: signups with any payment above $0: a subscription charge, a Fix Pack or an add-on. A Fix Pack counts as paid.",
  refunded: "Refunded payers: payers whose every payment was refunded in full (partial refunds add up).",
  net: "Net revenue: USD payments before tax minus USD refunds, from these signups, to date. Other currencies count as paid but not as revenue.",
  netPerSignup: "Net per signup: net revenue divided by every signup in the row, payers or not."
});

const pct = (/** @type {number} */ part, /** @type {number} */ whole) =>
  whole > 0 ? Math.round((part / whole) * 1000) / 10 : null;
const ms = (/** @type {unknown} */ value) =>
  typeof value === "number" ? value : Date.parse(/** @type {string} */ (value) || "");
const lower = (/** @type {unknown} */ value) =>
  String(value || "")
    .trim()
    .toLowerCase();

function firstSignups(/** @type {PaymentRow[]} */ signups) {
  const first = new Map();
  for (const row of signups) {
    const owner = lower(row.owner);
    const at = ms(row.at);
    if (!owner || !Number.isFinite(at)) continue;
    if (!first.has(owner) || at < first.get(owner)) first.set(owner, at);
  }
  return first;
}

/** @template {{ owner?: string }} Row @param {Row[]} list @param {(row: Row) => boolean} [keep] @returns {Map<string, Row[]>} */
function byOwner(list, keep = () => true) {
  const map = new Map();
  for (const row of list) {
    const owner = lower(row.owner);
    if (!owner || !keep(row)) continue;
    if (!map.has(owner)) map.set(owner, []);
    /** @type {Row[]} */ (map.get(owner)).push(row);
  }
  return map;
}

/** @param {{ amountMinor?: unknown, refundedMinor?: unknown }} [payment] */
export function paymentMoney(payment = {}) {
  const amount = Math.max(0, Math.round(Number(payment.amountMinor || 0)));
  const refunded = Math.min(amount, Math.max(0, Math.round(Number(payment.refundedMinor || 0))));
  return { amount, refunded, fullyRefunded: amount > 0 && refunded >= amount };
}

function ownerOutcome(
  /** @type {string} */ owner,
  /** @type {{ trial?: TrialRow, payments: PaymentRow[], now: number }} */ { trial, payments, now }
) {
  const paid = payments.filter((row) => paymentMoney(row).amount > 0 && ms(row.at) <= now);
  const outcome = {
    trial: Boolean(trial),
    trialPaid: false,
    trialCancelled: false,
    inTrial: false,
    trialRefunded: false,
    paid: paid.length > 0,
    fixPack: paid.some((row) => row.kind === "fix_pack"),
    refunded: paid.length > 0 && paid.every((row) => paymentMoney(row).fullyRefunded),
    grossMinor: 0,
    refundMinor: 0,
    otherCurrency: 0
  };
  for (const row of paid) {
    const money = paymentMoney(row);
    if (String(row.currency || REVENUE_CURRENCY).toUpperCase() !== REVENUE_CURRENCY) {
      outcome.otherCurrency += 1;
      continue;
    }
    outcome.grossMinor += money.amount;
    outcome.refundMinor += money.refunded;
  }
  if (trial) {
    const started = ms(trial.startedAt);
    const ends = ms(trial.endsAt);
    const charges = paid
      .filter((row) => row.kind === "subscription" && ms(row.at) >= started)
      .sort((a, b) => ms(a.at) - ms(b.at));
    outcome.trialPaid = charges.length > 0;
    outcome.trialRefunded = outcome.trialPaid && paymentMoney(charges[0]).fullyRefunded;
    outcome.trialCancelled = !outcome.trialPaid && Number.isFinite(ends) && ends <= now;
    outcome.inTrial = !outcome.trialPaid && !outcome.trialCancelled;
  }
  return outcome;
}

function emptyGroup(/** @type {string} */ key) {
  return {
    key,
    signups: 0,
    trials: 0,
    inTrial: 0,
    trialsDecided: 0,
    trialPaid: 0,
    trialCancelled: 0,
    trialRefunded: 0,
    paid: 0,
    fixPackPaid: 0,
    refunded: 0,
    grossMinor: 0,
    refundMinor: 0,
    netMinor: 0,
    otherCurrencyPayments: 0
  };
}

function addOutcome(
  /** @type {ReturnType<typeof emptyGroup>} */ group,
  /** @type {ReturnType<typeof ownerOutcome>} */ outcome
) {
  group.signups += 1;
  if (outcome.trial) group.trials += 1;
  if (outcome.inTrial) group.inTrial += 1;
  if (outcome.trialPaid || outcome.trialCancelled) group.trialsDecided += 1;
  if (outcome.trialPaid) group.trialPaid += 1;
  if (outcome.trialCancelled) group.trialCancelled += 1;
  if (outcome.trialRefunded) group.trialRefunded += 1;
  if (outcome.paid) group.paid += 1;
  if (outcome.fixPack) group.fixPackPaid += 1;
  if (outcome.refunded) group.refunded += 1;
  group.grossMinor += outcome.grossMinor;
  group.refundMinor += outcome.refundMinor;
  group.otherCurrencyPayments += outcome.otherCurrency;
}

function finish(/** @type {ReturnType<typeof emptyGroup>} */ group) {
  group.netMinor = group.grossMinor - group.refundMinor;
  return {
    ...group,
    trialPct: pct(group.trials, group.signups),
    trialPaidPct: pct(group.trialPaid, group.trialsDecided),
    trialCancelledPct: pct(group.trialCancelled, group.trialsDecided),
    trialRefundedPct: pct(group.trialRefunded, group.trialPaid),
    paidPct: pct(group.paid, group.signups),
    refundedPct: pct(group.refunded, group.paid),
    netPerSignupMinor: group.signups ? Math.round(group.netMinor / group.signups) : null
  };
}

/** @typedef {{ now?: number, groupOf: (owner: string, at: number) => string | null | undefined, keys?: string[] }} FunnelGroupOptions */

/** @param {{ signups?: object[], trials?: object[], payments?: object[] }} [rows] @param {FunnelGroupOptions} [options] */
export function funnelGroups(
  rows = {},
  { now = Date.now(), groupOf, keys = [] } = /** @type {FunnelGroupOptions} every caller passes groupOf */ ({})
) {
  const signups = firstSignups(rows.signups || []);
  const trials = byOwner(rows.trials || []);
  const payments = byOwner(rows.payments || []);
  const groups = new Map(keys.map((key) => [key, emptyGroup(key)]));
  const total = emptyGroup("total");
  for (const [owner, at] of signups) {
    const key = groupOf(owner, at);
    if (key === null || key === undefined || key === "") continue;
    if (!groups.has(key)) groups.set(key, emptyGroup(key));
    const trial = /** @type {TrialRow[]} */ (trials.get(owner) || []).sort(
      (a, b) => ms(a.startedAt) - ms(b.startedAt)
    )[0];
    const outcome = ownerOutcome(owner, { trial, payments: payments.get(owner) || [], now });
    addOutcome(/** @type {ReturnType<typeof emptyGroup>} */ (groups.get(key)), outcome);
    addOutcome(total, outcome);
  }
  return { groups: [...groups.values()].map(finish), total: finish(total) };
}

export function funnelCohorts(rows = {}, { now = Date.now(), weeks = FUNNEL_WEEKS } = {}) {
  const starts = weekStarts(now, weeks);
  const keys = starts.map((start) => new Date(start).toISOString().slice(0, 10));
  const { groups, total } = funnelGroups(rows, {
    now,
    keys,
    groupOf: (owner, at) => {
      const index = starts.findIndex((start) => at >= start && at < start + WEEK_MS);
      return index === -1 || at > now ? null : keys[index];
    }
  });
  return {
    weeks: groups.map(({ key, ...row }) => ({ week: key, ...row })),
    total,
    definitions: FUNNEL_DEFINITIONS
  };
}

const all = async (/** @type {D1PreparedStatement} */ statement) => (await statement.all()).results || [];
const trialHash = (/** @type {string} */ owner) => sha256Hex(`pro-trial:${owner}`);

function dodoRefundsByPayment(/** @type {Record<string, unknown>[]} */ list) {
  const byPayment = new Map();
  for (const row of list) {
    const entry = byPayment.get(row.payment_id) || { minor: 0, full: false };
    entry.minor += Number(row.amount || 0);
    entry.full = entry.full || !Number(row.partial || 0);
    byPayment.set(row.payment_id, entry);
  }
  return byPayment;
}

/** @param {Env} env @param {string} sinceIso @param {{ owners?: string[] | null, signupsSince?: string }} [options] */
export async function loadFunnelRows(env, sinceIso, { owners: onlyOwners = null, signupsSince = sinceIso } = {}) {
  const db = env.WAITLIST_DB;
  const [signups, trials, charges, refunds, fixPacks, addons] = await Promise.all([
    all(
      db
        .prepare(`SELECT lower(email) AS owner, created_at FROM waitlist_leads WHERE created_at >= ?`)
        .bind(signupsSince)
    ),
    all(db.prepare(`SELECT email_hash, started_at, ends_at FROM pro_trials WHERE started_at >= ?`).bind(sinceIso)),
    all(
      db
        .prepare(
          `SELECT c.payment_id, c.at, c.minor, c.currency, COALESCE(o.owner, c.email) AS owner FROM (
             SELECT payment_id, MIN(first_received_at) AS at,
                    MAX(json_extract(payload_json, '$.data.subscription_id')) AS subscription_id,
                    MAX(lower(json_extract(payload_json, '$.data.customer.email'))) AS email,
                    MAX(COALESCE(json_extract(payload_json, '$.data.total_amount'), 0)
                        - COALESCE(json_extract(payload_json, '$.data.tax'), 0)) AS minor,
                    MAX(upper(COALESCE(json_extract(payload_json, '$.data.currency'), ''))) AS currency
               FROM dodo_webhook_events
              WHERE event_type = 'payment.succeeded' AND payment_id != '' AND json_valid(payload_json)
                AND COALESCE(json_extract(payload_json, '$.data.subscription_id'), '') != '' AND first_received_at >= ?
              GROUP BY payment_id) c
           LEFT JOIN (SELECT subscription_id, MIN(lower(owner_email)) AS owner FROM offer_entitlements
                       WHERE COALESCE(subscription_id, '') != '' GROUP BY subscription_id) o
             ON o.subscription_id = c.subscription_id`
        )
        .bind(sinceIso)
    ),
    all(
      db
        .prepare(
          `SELECT payment_id, MAX(COALESCE(json_extract(payload_json, '$.data.amount'), 0)) AS amount,
                  MAX(CASE WHEN json_extract(payload_json, '$.data.is_partial') THEN 1 ELSE 0 END) AS partial
             FROM dodo_webhook_events
            WHERE event_type = 'refund.succeeded' AND payment_id != '' AND json_valid(payload_json)
              AND first_received_at >= ?
            GROUP BY payment_id, COALESCE(json_extract(payload_json, '$.data.refund_id'), webhook_id)`
        )
        .bind(sinceIso)
    ),
    all(fixPackPaymentsSince(db, sinceIso)),
    all(
      db
        .prepare(
          `SELECT lower(owner_email) AS owner, created_at, amount, currency, refunded_at
             FROM addon_purchases WHERE amount > 0 AND created_at >= ?`
        )
        .bind(sinceIso)
    )
  ]);
  const wanted = onlyOwners ? new Set([...onlyOwners].map(lower)) : null;
  const keep = (/** @type {string} */ owner) => Boolean(owner) && (!wanted || wanted.has(owner));
  const signupRows = signups
    .filter((row) => keep(/** @type {string} */ (row.owner)))
    .map((row) => ({ owner: /** @type {string} */ (row.owner), at: /** @type {string} */ (row.created_at) }));
  const trialByHash = new Map(trials.map((row) => [row.email_hash, row]));
  const trialRows = [];
  for (const owner of new Set([...signupRows.map((row) => row.owner), ...(wanted || [])])) {
    const trial = trialByHash.get(await trialHash(/** @type {string} */ (owner)));
    if (trial) trialRows.push({ owner, startedAt: trial.started_at, endsAt: trial.ends_at });
  }
  const refunded = dodoRefundsByPayment(refunds);
  const payments = [
    ...charges.map((row) => {
      const refund = refunded.get(row.payment_id);
      const amount = Number(row.minor || 0);
      return {
        owner: lower(row.owner),
        at: row.at,
        kind: "subscription",
        amountMinor: amount,
        refundedMinor: refund ? (refund.full ? amount : refund.minor) : 0,
        currency: row.currency
      };
    }),
    ...fixPacks.map((row) => ({
      owner: row.owner,
      at: row.paid_at,
      kind: "fix_pack",
      amountMinor: Number(row.payment_amount || 0),
      refundedMinor: row.refunded_at ? Number(row.payment_amount || 0) : Number(row.refund_amount || 0),
      currency: row.payment_currency || REVENUE_CURRENCY
    })),
    ...addons.map((row) => ({
      owner: row.owner,
      at: row.created_at,
      kind: "addon",
      amountMinor: Number(row.amount || 0),
      refundedMinor: row.refunded_at ? Number(row.amount || 0) : 0,
      currency: row.currency || REVENUE_CURRENCY
    }))
  ].filter((row) => keep(/** @type {string} */ (row.owner)));
  return { signups: signupRows, trials: trialRows, payments };
}
