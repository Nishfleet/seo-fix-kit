import { dodoApiKey, dodoBaseUrl, dodoFixPackProductId } from "../../shared/dodo.js";
import { planProductIds } from "../../shared/regional-pricing.js";
import { normalizeEmail } from "../../shared/fulfillment.js";
import { fixPackPaidSinceSql, hasAnyPaidPlan } from "./paid-features.js";
import { winBackCheckoutCode } from "./retention.js";
import { safeFetch } from "../../shared/url-safety.js";

const REFERRAL_PERCENT = 20;
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const REWARD_LOOKBACK_DAYS = 14;
/** @typedef {typeof safeFetch} FetchImpl */
/** @typedef {{ id: string, dodo_code: string }} ReferralDiscountRow */
/** @typedef {{ ownerEmail: string, kind: string, code: string, referrerEmail: string, referredEmail: string, now: string }} NewDiscount */

/** @param {Partial<Env>} env */
const fixPackIds = (env) => planProductIds(env, "DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID");
/** @param {Partial<Env>} env */
const monitoringIds = (env) => planProductIds(env, "DODO_SEOFIXKIT_PRODUCT_MONITORING_ID");

/** @param {Partial<Env>} [env] */
export function referralsOn(env = {}) {
  return (
    String(env.SEOFIXKIT_REFERRALS || "").toLowerCase() === "true" &&
    Boolean(dodoApiKey(env) && dodoBaseUrl(env) && dodoFixPackProductId(env))
  );
}

function randomCode(length = 8) {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return [...bytes].map((byte) => CODE_ALPHABET[byte >> 3]).join("");
}

/** @param {Env} env @param {unknown} ownerEmail @returns {Promise<string>} */
export async function referralCodeFor(env, ownerEmail) {
  const email = normalizeEmail(ownerEmail);
  if (!email) return "";
  /** @type {{ code: string } | null} */
  const existing = await env.WAITLIST_DB.prepare("SELECT code FROM referral_codes WHERE owner_email = ?")
    .bind(email)
    .first();
  if (existing?.code) return existing.code;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const result = await env.WAITLIST_DB.prepare(
      "INSERT OR IGNORE INTO referral_codes (owner_email, code, created_at) VALUES (?, ?, ?)"
    )
      .bind(email, randomCode(), new Date().toISOString())
      .run();
    if (result.meta.changes) break;
  }
  /** @type {{ code: string } | null} */
  const row = await env.WAITLIST_DB.prepare("SELECT code FROM referral_codes WHERE owner_email = ?")
    .bind(email)
    .first();
  return row?.code || "";
}

/** @param {Env} env @param {unknown} ownerEmail @returns {Promise<string>} */
export async function referrerOf(env, ownerEmail) {
  const email = normalizeEmail(ownerEmail);
  /** @type {{ owner_email: string } | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT r.owner_email FROM waitlist_leads l
       JOIN referral_codes r ON r.code = upper(trim(l.utm_source))
      WHERE lower(l.email) = ? AND r.owner_email != ? LIMIT 1`
  )
    .bind(email, email)
    .first();
  return row?.owner_email || "";
}

/** @param {Env} env @param {{ name: string, productIds: string[], ownerEmail: string, kind: string }} discount @param {FetchImpl} [fetchImpl] */
async function createDodoDiscount(env, { name, productIds, ownerEmail, kind }, fetchImpl = safeFetch) {
  const response = await fetchImpl(`${dodoBaseUrl(env)}/discounts`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${dodoApiKey(env)}` },
    body: JSON.stringify({
      amount: REFERRAL_PERCENT * 100,
      type: "percentage",
      name,
      usage_limit: 1,
      restricted_to: productIds,
      subscription_cycles: 1,
      metadata: { owner_email: ownerEmail, referral_kind: kind }
    }),
    signal: AbortSignal.timeout(8_000)
  });
  if (!response.ok) throw new Error(`Dodo discount was not created (${response.status}).`);
  /** @type {any} Dodo's discount response (vendor JSON) */
  const payload = await response.json();
  if (!payload?.code) throw new Error("Dodo discount has no code.");
  return String(payload.code);
}

/** @param {Env} env @param {NewDiscount} row */
async function storeDiscount(env, row) {
  const result = await env.WAITLIST_DB.prepare(
    `INSERT OR IGNORE INTO referral_discounts
       (id, owner_email, kind, dodo_code, referrer_email, referred_email, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(crypto.randomUUID(), row.ownerEmail, row.kind, row.code, row.referrerEmail, row.referredEmail, row.now)
    .run();
  return Boolean(result.meta.changes);
}

/** @param {Env} env @param {string} ownerEmail @param {string} productId @param {{ fetchImpl?: FetchImpl, now?: Date }} [options]
 * @returns {Promise<string[]>} */
export async function checkoutDiscountCodes(env, ownerEmail, productId, { fetchImpl, now = new Date() } = {}) {
  const winBack = await winBackCheckoutCode(env, normalizeEmail(ownerEmail), productId, now);
  if (winBack) return [/** @type {string} retention_actions.discount_code is a TEXT column */ (winBack)];
  if (!referralsOn(env)) return [];
  try {
    const email = normalizeEmail(ownerEmail);
    const fixPack = Boolean(productId) && fixPackIds(env).includes(productId);
    /** @type {ReferralDiscountRow | null} */
    const reward = await env.WAITLIST_DB.prepare(
      `SELECT id, dodo_code FROM referral_discounts WHERE owner_email = ? AND kind = 'reward' AND used_at IS NULL
        ORDER BY created_at LIMIT 1`
    )
      .bind(email)
      .first();
    let chosen = reward;
    if (!chosen && fixPack && !(await hasAnyPaidPlan(env, email))) {
      const referrer = await referrerOf(env, email);
      if (referrer) {
        chosen = await env.WAITLIST_DB.prepare(
          `SELECT id, dodo_code FROM referral_discounts WHERE owner_email = ? AND kind = 'welcome' AND used_at IS NULL`
        )
          .bind(email)
          .first();
        if (!chosen) {
          const code = await createDodoDiscount(
            env,
            { name: "Referral welcome", productIds: fixPackIds(env), ownerEmail: email, kind: "welcome" },
            fetchImpl
          );
          await storeDiscount(env, {
            ownerEmail: email,
            kind: "welcome",
            code,
            referrerEmail: referrer,
            referredEmail: email,
            now: now.toISOString()
          });
          chosen = await env.WAITLIST_DB.prepare(
            `SELECT id, dodo_code FROM referral_discounts WHERE owner_email = ? AND kind = 'welcome' AND used_at IS NULL`
          )
            .bind(email)
            .first();
        }
      }
    }
    if (!chosen) return [];
    if (reward && !fixPack && !monitoringIds(env).includes(productId)) return [];
    await env.WAITLIST_DB.prepare("UPDATE referral_discounts SET attached_at = ? WHERE id = ?")
      .bind(now.toISOString(), chosen.id)
      .run();
    return [chosen.dodo_code];
  } catch (error) {
    console.error("Referral discount skipped", error);
    return [];
  }
}

/** @param {Env} env */
export async function markUsedReferralDiscounts(env) {
  await env.WAITLIST_DB.prepare(
    `UPDATE referral_discounts SET used_at = ?
      WHERE used_at IS NULL AND attached_at IS NOT NULL AND (
        ${fixPackPaidSinceSql("referral_discounts.owner_email", "referral_discounts.attached_at")}
        OR EXISTS (SELECT 1 FROM offer_entitlements e WHERE e.owner_email = referral_discounts.owner_email
                  AND e.provider = 'dodo' AND e.created_at >= referral_discounts.attached_at))`
  )
    .bind(new Date().toISOString())
    .run();
}

/** @param {Env} env @param {Date} [now] @param {{ fetchImpl?: FetchImpl }} [options] */
export async function dueReferralRewards(env, now = new Date(), { fetchImpl } = {}) {
  if (!referralsOn(env)) return [];
  await markUsedReferralDiscounts(env);
  const since = new Date(now.getTime() - REWARD_LOOKBACK_DAYS * 86_400_000).toISOString();
  /** @type {D1Result<{ referrer_email: string, referred_email: string }>} */
  const { results = [] } = await env.WAITLIST_DB.prepare(
    "SELECT DISTINCT d.referrer_email, d.referred_email FROM referral_discounts d " +
      "JOIN fix_requests f ON f.owner_email = d.referred_email " +
      "WHERE d.kind = 'welcome' AND f.is_test = 0 AND f.paid_at >= ? AND f.refunded_at IS NULL " +
      "AND NOT EXISTS (SELECT 1 FROM referral_discounts r WHERE r.kind = 'reward' " +
      "AND r.referrer_email = d.referrer_email AND r.referred_email = d.referred_email) LIMIT 20"
  )
    .bind(since)
    .all();
  const rewarded = [];
  for (const row of results) {
    try {
      const code = await createDodoDiscount(
        env,
        {
          name: "Referral reward",
          productIds: [...fixPackIds(env), ...monitoringIds(env)],
          ownerEmail: row.referrer_email,
          kind: "reward"
        },
        fetchImpl
      );
      const stored = await storeDiscount(env, {
        ownerEmail: row.referrer_email,
        kind: "reward",
        code,
        referrerEmail: row.referrer_email,
        referredEmail: row.referred_email,
        now: now.toISOString()
      });
      if (stored) rewarded.push({ owner_email: row.referrer_email, referred_email: row.referred_email });
    } catch (error) {
      console.error("Referral reward failed", error);
    }
  }
  return rewarded;
}

export { REFERRAL_PERCENT };
