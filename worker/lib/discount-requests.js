import { nonprofitDiscountCode } from "../../shared/pricing-flags.js";

/** @param {Env} env
 * @param {string} ownerEmail
 */
export async function nonprofitRequestFor(env, ownerEmail) {
  if (!ownerEmail) return null;
  return env.WAITLIST_DB.prepare("SELECT * FROM discount_requests WHERE owner_email = ? AND kind = 'nonprofit' LIMIT 1")
    .bind(ownerEmail)
    .first()
    .catch(() => null);
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {Date} [now]
 * @returns {Promise<string[]>}
 */
export async function nonprofitCheckoutCodes(env, ownerEmail, now = new Date()) {
  const code = nonprofitDiscountCode(env);
  if (!code || !ownerEmail) return [];
  try {
    const row = await nonprofitRequestFor(env, ownerEmail);
    if (!row || row.status !== "approved" || row.used_at) return [];
    const bought = await env.WAITLIST_DB.prepare(
      `SELECT 1 AS ok FROM offer_entitlements WHERE owner_email = ? AND offer_key = 'proof_monitoring'
        AND provider IN ('dodo', 'shopify') AND created_at >= ? LIMIT 1`
    )
      .bind(ownerEmail, row.attached_at || row.decided_at || row.created_at)
      .first();
    if (bought?.ok) {
      await env.WAITLIST_DB.prepare("UPDATE discount_requests SET used_at = ? WHERE id = ?")
        .bind(now.toISOString(), row.id)
        .run();
      return [];
    }
    if (!row.attached_at) {
      await env.WAITLIST_DB.prepare("UPDATE discount_requests SET attached_at = ? WHERE id = ?")
        .bind(now.toISOString(), row.id)
        .run();
    }
    return [code];
  } catch (error) {
    console.error("Nonprofit discount skipped", error);
    return [];
  }
}
