import { OFFER_KEYS } from "../../shared/offers.js";
import { sha256Hex } from "./security.js";

export const PRO_TRIAL_DEFAULT_DAYS = 7;
export const PRO_TRIAL_MAX_DAYS = 30;
export const TRIAL_DATA_BUDGET_USD = 1;
export const TRIAL_AI_VISIBILITY_SITES = 1;
const DAY_MS = 86_400_000;

/** @param {Partial<Env> | null | undefined} env @returns {number} */
export function proTrialDays(env) {
  const raw = String(env?.SEOFIXKIT_PRO_TRIAL_DAYS ?? "").trim();
  if (!raw) return PRO_TRIAL_DEFAULT_DAYS;
  const days = Number(raw);
  if (!Number.isInteger(days) || days <= 0) return 0;
  return Math.min(days, PRO_TRIAL_MAX_DAYS);
}

/** @param {unknown} ownerEmail @returns {Promise<string>} */
const trialKey = (ownerEmail) =>
  sha256Hex(
    `pro-trial:${String(ownerEmail || "")
      .trim()
      .toLowerCase()}`
  );

/** @param {Partial<Env> | null | undefined} env @param {string | null | undefined} ownerEmail @returns {Promise<boolean>} */
export async function proTrialEligible(env, ownerEmail) {
  if (!proTrialDays(env) || !ownerEmail || !env?.WAITLIST_DB) return false;
  try {
    const [used, planned] = await Promise.all([
      env.WAITLIST_DB.prepare("SELECT 1 AS used FROM pro_trials WHERE email_hash = ? LIMIT 1")
        .bind(await trialKey(ownerEmail))
        .first(),
      env.WAITLIST_DB.prepare(
        `SELECT 1 AS had FROM offer_entitlements WHERE owner_email = ? AND offer_key IN (?, ?) LIMIT 1`
      )
        .bind(ownerEmail, OFFER_KEYS.MONITORING, OFFER_KEYS.AGENCY_WORKSPACE)
        .first()
    ]);
    return !used && !planned;
  } catch {
    return false;
  }
}

/** @param {{ trialPeriodDays?: unknown, metadataTrialDays?: unknown }} [subscription] @returns {number} */
export function trialDaysFrom(subscription = {}) {
  const days = Number(subscription.trialPeriodDays || subscription.metadataTrialDays || 0);
  return Number.isInteger(days) && days > 0 ? Math.min(days, PRO_TRIAL_MAX_DAYS) : 0;
}

/** @param {{ trialPeriodDays?: unknown, metadataTrialDays?: unknown, nextBillingDate?: string | null }} subscription
 * @param {string} startedAt
 * @returns {string}
 */
export function trialEndFor(subscription, startedAt) {
  const days = trialDaysFrom(subscription);
  if (!days) return "";
  const started = Date.parse(startedAt);
  const fallback = new Date(started + days * DAY_MS).toISOString();
  const billing = Date.parse(subscription.nextBillingDate || "");
  if (Number.isFinite(billing) && billing > started && billing <= started + (days + 1) * DAY_MS) {
    return new Date(billing).toISOString();
  }
  return fallback;
}

/** @param {Env} env
 * @param {{ ownerEmail: string, subscription: any, entitlementId: unknown, now: string }} input
 * @returns {Promise<string>}
 */
export async function startProTrial(env, { ownerEmail, subscription, entitlementId, now }) {
  const endsAt = trialEndFor(subscription, now);
  if (!endsAt || !entitlementId || !subscription?.subscriptionId) return "";
  const inserted = await env.WAITLIST_DB.prepare(
    `INSERT OR IGNORE INTO pro_trials (email_hash, subscription_id, started_at, ends_at) VALUES (?, ?, ?, ?)`
  )
    .bind(await trialKey(ownerEmail), subscription.subscriptionId, now, endsAt)
    .run();
  if (Number(inserted?.meta?.changes || 0) !== 1) return "";
  await env.WAITLIST_DB.prepare("UPDATE offer_entitlements SET trial_ends_at = ? WHERE id = ?")
    .bind(endsAt, entitlementId)
    .run();
  return endsAt;
}

/** @param {Partial<Env> | null | undefined} env @param {string | null | undefined} ownerEmail @param {number} [now]
 * @returns {Promise<string>}
 */
export async function proTrialEndsAt(env, ownerEmail, now = Date.now()) {
  if (!ownerEmail || !env?.WAITLIST_DB) return "";
  const at = new Date(now).toISOString();
  const row = await env.WAITLIST_DB.prepare(
    `SELECT trial_ends_at FROM offer_entitlements WHERE owner_email = ? AND offer_key IN (?, ?) AND status = 'active'
      AND revoked_at IS NULL AND trial_ends_at > ? AND NOT EXISTS (SELECT 1 FROM offer_entitlements a WHERE
      a.owner_email = offer_entitlements.owner_email AND a.offer_key = ? AND a.status = 'active' AND a.revoked_at IS
      NULL AND COALESCE(a.trial_ends_at, '') <= ?) LIMIT 1`
  )
    .bind(ownerEmail, OFFER_KEYS.MONITORING, OFFER_KEYS.AGENCY_WORKSPACE, at, OFFER_KEYS.AGENCY_WORKSPACE, at)
    .first()
    .catch(() => null);
  return String(row?.trial_ends_at || "");
}

/** @param {Env} env @param {{ subscriptionId: unknown, entitlementId: unknown, now: string }} input
 * @returns {Promise<string>}
 */
export async function carryTrialToPlan(env, { subscriptionId, entitlementId, now }) {
  if (!subscriptionId || !entitlementId) return "";
  const trial = await env.WAITLIST_DB.prepare(
    "SELECT ends_at FROM pro_trials WHERE subscription_id = ? AND ends_at > ? LIMIT 1"
  )
    .bind(subscriptionId, now)
    .first()
    .catch(() => null);
  if (!trial?.ends_at) return "";
  await env.WAITLIST_DB.prepare(
    "UPDATE offer_entitlements SET trial_ends_at = ? WHERE id = ? AND COALESCE(trial_ends_at, '') = ''"
  )
    .bind(trial.ends_at, entitlementId)
    .run();
  return /** @type {string} */ (trial.ends_at);
}

/** @param {string | null | undefined} endsAt @param {number | Date} [now] @returns {number} */
export function trialDaysLeft(endsAt, now = Date.now()) {
  const left = Date.parse(endsAt || "") - new Date(now).getTime();
  return Number.isFinite(left) && left > 0 ? Math.min(PRO_TRIAL_MAX_DAYS, Math.ceil(left / 86400000)) : 0;
}

/** @param {Env} env
 * @param {{ ownerEmail: string, subscriptionId: unknown, entitlementId: unknown, now: string }} input
 * @returns {Promise<string>}
 */
export async function moveTrialToSubscription(env, { ownerEmail, subscriptionId, entitlementId, now }) {
  if (!ownerEmail || !subscriptionId || !entitlementId) return "";
  await env.WAITLIST_DB.prepare("UPDATE pro_trials SET subscription_id = ? WHERE email_hash = ? AND ends_at > ?")
    .bind(subscriptionId, await trialKey(ownerEmail), now)
    .run();
  return carryTrialToPlan(env, { subscriptionId, entitlementId, now });
}
