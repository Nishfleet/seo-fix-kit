import { jsonNoStore } from "../../lib/http.js";
import { checkQuotaSet } from "../../lib/security.js";
import { fixRequestResponse } from "../../lib/serializers.js";
import { hourWindow, isoSecondsFromNow, normalizeEmail } from "../../lib/text.js";
import { body, flag, text, z } from "../../lib/validation.js";
import { fixRequestById } from "./payment-identity.js";

export const ReportCheckoutBody = body({
  reportId: text(140),
  note: text(1000),
  testMode: flag(),
  isTest: flag(),
  issueId: text(160),
  issue_id: text(160),
  queueItemId: text(160),
  queue_item_id: text(160),
  selectedRepair: z.object({ issueId: text(160), queueItemId: text(160) }).nullish(),
  selected_repair: z.object({ issue_id: text(160), queue_item_id: text(160) }).nullish()
});

export const CHECKOUT_LOCK_SECONDS = 30;

const CHECKOUT_HOURLY_LIMIT = 10;

/** @param {Env} env @param {{ ownerEmail: string }} access @param {string} kind */
export async function checkoutQuotaResponse(env, access, kind) {
  const hour = hourWindow(new Date());
  const quota = await checkQuotaSet(env, [
    {
      bucket: `checkout:${kind}:${hour.key}:${normalizeEmail(access.ownerEmail)}`,
      limit: CHECKOUT_HOURLY_LIMIT,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "Too many checkout attempts. Try again in an hour, or email support@seofixkit.com."
    }
  ]);
  if (quota.ok) return null;
  return jsonNoStore({ error: quota.error, code: "CHECKOUT_RATE_LIMITED", resetAt: quota.resetAt }, 429);
}

/** @param {Env} env @param {string} fixRequestId */
export async function claimFixRequestCheckoutLock(env, fixRequestId) {
  const result = await env.WAITLIST_DB.prepare(
    `UPDATE fix_requests
     SET checkout_lock_until = ?
     WHERE id = ?
       AND (checkout_lock_until IS NULL OR checkout_lock_until <= ?)`
  )
    .bind(isoSecondsFromNow(CHECKOUT_LOCK_SECONDS), fixRequestId, new Date().toISOString())
    .run();
  return Number(result?.meta?.changes || 0) === 1;
}

/** @param {Env} env @param {string} fixRequestId @param {object} offer @param {string} now */
export async function paidDuringCheckoutResponse(env, fixRequestId, offer, now) {
  await releaseFixRequestCheckoutLock(env, fixRequestId);
  const current = await fixRequestById(env, fixRequestId);
  return jsonNoStore({
    ok: true,
    mode: current?.status || "paid",
    checkoutAvailable: false,
    request: fixRequestResponse(current || { id: fixRequestId }, now),
    offer,
    selectedRepair: null
  });
}

/** @param {Env} env @param {string} fixRequestId */
export async function releaseFixRequestCheckoutLock(env, fixRequestId) {
  await env.WAITLIST_DB.prepare("UPDATE fix_requests SET checkout_lock_until = NULL WHERE id = ?")
    .bind(fixRequestId)
    .run();
}

/** @param {Record<string, unknown>} [extra] */
export function checkoutInProgressResponse(extra = {}) {
  return jsonNoStore(
    {
      ok: false,
      code: "CHECKOUT_IN_PROGRESS",
      error: "Checkout is already being opened for this report. Wait a few seconds and try again.",
      checkoutAvailable: false,
      ...extra
    },
    409
  );
}
