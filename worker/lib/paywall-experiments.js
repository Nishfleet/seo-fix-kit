import {
  MIN_PAID_PER_VARIANT,
  PAYWALL_EXPERIMENTS,
  activeExperiments,
  assignVariant,
  experimentVariant
} from "../../shared/paywall-experiments.js";
import { betaAccessStatus } from "./auth.js";
import { funnelGroups, loadFunnelRows } from "./funnel-metrics.js";

/** @typedef {import("../../shared/paywall-experiments.js").PaywallExperiment} PaywallExperiment */
/** @typedef {{ experiment: string, variant: string, params: Record<string, string> }} PaywallAssignment */
/** @typedef {{ experiment: string, owner: string, variant: string, at: string }} ExposureRow A paywall_exposures row as experimentReport selects it */
/** @typedef {{ signups?: { owner: string }[], trials?: { owner: string, startedAt: string }[], payments?: { owner: string, at: string }[] }} FunnelRows Rows from loadFunnelRows */
/** @typedef {{ variant: string, paid: number, netPerSignupMinor?: number | null }} VariantResult */

/** @param {unknown} value */
const lower = (value) =>
  String(value || "")
    .trim()
    .toLowerCase();

/** @param {Env} env @param {unknown} ownerEmail
 * @param {{ surface?: string, experiments?: readonly PaywallExperiment[], now?: string }} [options] */
export async function paywallAssignments(
  env,
  ownerEmail,
  { surface = "", experiments = PAYWALL_EXPERIMENTS, now = new Date().toISOString() } = {}
) {
  const owner = lower(ownerEmail);
  const running = activeExperiments(experiments, surface);
  if (!owner || !running.length || !env?.WAITLIST_DB) return [];
  /** @type {PaywallAssignment[]} */
  const assignments = [];
  for (const experiment of running) {
    const fresh = await assignVariant(experiment, owner);
    if (!fresh) continue;
    try {
      await env.WAITLIST_DB.prepare(
        `INSERT OR IGNORE INTO paywall_exposures (experiment, owner_email, variant, surface, first_exposed_at)
         VALUES (?, ?, ?, ?, ?)`
      )
        .bind(experiment.key, owner, fresh.key, experiment.surface || surface, now)
        .run();
      /** @type {{ variant: string } | null} */
      const stored = await env.WAITLIST_DB.prepare(
        `SELECT variant FROM paywall_exposures WHERE experiment = ? AND owner_email = ? LIMIT 1`
      )
        .bind(experiment.key, owner)
        .first();
      const variant = experimentVariant(experiments, experiment.key, stored?.variant || fresh.key);
      if (variant) assignments.push({ experiment: experiment.key, variant: variant.key, params: variant.params || {} });
    } catch (error) {
      console.error(
        "Paywall exposure not recorded",
        /** @type {{ message?: string } | null | undefined} */ (error)?.message
      );
    }
  }
  return assignments;
}

/** @param {{ params?: Record<string, string> }[]} [assignments] */
export const paywallParams = (assignments = []) =>
  Object.assign({}, ...assignments.map((assignment) => assignment.params || {}));

/** @param {VariantResult[]} [variants] @param {number} [minPaid] */
export function experimentVerdict(variants = [], minPaid = MIN_PAID_PER_VARIANT) {
  if (variants.length < 2) return { enough: false, note: "Needs at least two variants with exposures to compare." };
  const lowest = Math.min(...variants.map((variant) => variant.paid));
  if (lowest < minPaid) {
    return {
      enough: false,
      note: `Not enough data to call: fewer than ${minPaid} paid conversions in at least one variant (lowest has ${lowest}). Differences this small are noise; keep it running.`
    };
  }
  const leader = [...variants].sort((a, b) => (b.netPerSignupMinor ?? 0) - (a.netPerSignupMinor ?? 0))[0];
  return {
    enough: true,
    leader: leader.variant,
    note: `${leader.variant} has the highest net revenue per signup. Every variant has at least ${minPaid} paid conversions, so this is a direction worth acting on, not a significance test.`
  };
}

/** @param {PaywallExperiment | null | undefined} experiment @param {ExposureRow[]} [exposures] @param {FunnelRows} [rows] @param {{ now?: number }} [options] */
export function experimentResults(experiment, exposures = [], rows = {}, { now = Date.now() } = {}) {
  const exposedAt = new Map(exposures.map((row) => [lower(row.owner), Date.parse(row.at)]));
  const variantOf = new Map(exposures.map((row) => [lower(row.owner), row.variant]));
  /** @param {string} owner @param {string} at */
  const after = (owner, at) => Date.parse(at) >= (exposedAt.get(lower(owner)) ?? Infinity);
  const signedUp = new Set((rows.signups || []).map((row) => lower(row.owner)));
  const keys = [
    ...new Set([...(experiment?.variants || []).map((variant) => variant.key), ...exposures.map((row) => row.variant)])
  ];
  const { groups } = funnelGroups(
    {
      signups: exposures.map((row) => ({ owner: row.owner, at: row.at })),
      trials: (rows.trials || []).filter((row) => after(row.owner, row.startedAt)),
      payments: (rows.payments || []).filter((row) => after(row.owner, row.at))
    },
    {
      now,
      keys,
      groupOf: (/** @type {string} */ owner) => variantOf.get(owner)
    }
  );
  const variants = groups.map((group) => ({
    variant: group.key,
    exposures: group.signups,
    signups: exposures.filter((row) => row.variant === group.key && signedUp.has(lower(row.owner))).length,
    trials: group.trials,
    paid: group.paid,
    refunded: group.refunded,
    grossMinor: group.grossMinor,
    refundMinor: group.refundMinor,
    netMinor: group.netMinor,
    netPerSignupMinor: group.netPerSignupMinor
  }));
  const compared = variants.filter((variant) => variant.exposures > 0);
  return {
    key: experiment?.key || exposures[0]?.experiment || "",
    description: experiment?.description || "",
    enabled: experiment?.enabled === true,
    variants,
    verdict: experimentVerdict(compared)
  };
}

/** @param {Env} env @param {{ now?: number, experiments?: readonly PaywallExperiment[] }} [options] */
export async function experimentReport(env, { now = Date.now(), experiments = PAYWALL_EXPERIMENTS } = {}) {
  /** @type {ExposureRow[]} */
  const exposures = await env.WAITLIST_DB.prepare(
    `SELECT experiment, lower(owner_email) AS owner, variant, first_exposed_at AS at FROM paywall_exposures`
  )
    .all()
    .then((result) => /** @type {ExposureRow[]} rows of the SELECT above */ (result.results || []))
    .catch(() => []);
  const keys = [
    ...new Set([...activeExperiments(experiments).map((entry) => entry.key), ...exposures.map((row) => row.experiment)])
  ];
  const reports = [];
  for (const key of keys) {
    const seen = exposures.filter((row) => row.experiment === key);
    const experiment = experiments.find((entry) => entry.key === key);
    const since = seen.reduce((min, row) => (row.at < min ? row.at : min), new Date(now).toISOString());
    const rows = seen.length
      ? await loadFunnelRows(env, since, { owners: seen.map((row) => row.owner), signupsSince: "" })
      : {};
    reports.push(experimentResults(experiment, seen, rows, { now }));
  }
  return { minPaidPerVariant: MIN_PAID_PER_VARIANT, experiments: reports };
}

/** @param {Request} request @param {Env} env @param {string} surface @param {readonly PaywallExperiment[]} [experiments] */
export async function paywallForRequest(request, env, surface, experiments = PAYWALL_EXPERIMENTS) {
  if (!activeExperiments(experiments, surface).length) return { signedIn: false, assignments: [] };
  const access = await betaAccessStatus(request, env).catch(() => ({ ok: false }));
  const owner = access?.ok ? String(access.ownerEmail || "") : "";
  if (!owner) return { signedIn: false, assignments: [] };
  return { signedIn: true, assignments: await paywallAssignments(env, owner, { surface, experiments }) };
}
