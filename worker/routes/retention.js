import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { OFFER_KEYS } from "../../shared/offers.js";
import { jsonNoStore } from "../lib/http.js";
import { CANCEL_REASONS as REASON_LABELS } from "./feedback.js";
import { buildCancelScheduled, claimAndSend } from "../lib/lifecycle-emails.js";
import { formatMinorCurrency } from "../lib/plan-pricing.js";
import {
  addMonths,
  CANCEL_REASONS,
  cancelDodoNow,
  changeDodoPlan,
  createDodoPercentDiscount,
  currentPlanRow,
  dodoRetentionReady,
  fetchDodoSubscription,
  intervalForProduct,
  lifecycleStateFromEvents,
  openPause,
  ownerLifecycleEvents,
  PAUSE_MONTHS,
  pauseDodoSubscription,
  pauseOfferOn,
  pickSaveOffer,
  planForProduct,
  planName,
  matchingProductId,
  READ_ONLY_GRACE_DAYS,
  recordRetentionAction,
  resolveOpenPauses,
  resumeDodoSubscription,
  saveDiscountPercent,
  scheduleDodoCancel,
  undoDodoCancel,
  usedSaveOffers
} from "../lib/retention.js";
import { body, parseJsonBody, text, z } from "../lib/validation.js";

const DAY = 86_400_000;

const CancelBody = body({
  reason: z.enum(/** @type {[string, ...string[]]} */ (CANCEL_REASONS)).nullish(),
  comment: text(1000),
  offerShown: text(20)
});

const SaveBody = body({
  offer: z.enum(["pause", "yearly", "downgrade", "discount"]),
  reason: z.enum(/** @type {[string, ...string[]]} */ (CANCEL_REASONS)),
  months: z.coerce.number().int().nullish()
});

async function signedIn(request, env) {
  const access = await betaAccessStatus(request, env);
  return access.ok ? { access } : { denied: betaAccessResponse(access) };
}

function saveOffersFor(env, row, used = new Set()) {
  const interval = intervalForProduct(env, row.offer_key, row.product_id);
  const input = {
    offerKey: row.offer_key,
    interval,
    yearlyAvailable: Boolean(matchingProductId(env, row.offer_key, "year", row.product_id)),
    downgradeAvailable: Boolean(matchingProductId(env, OFFER_KEYS.MONITORING, interval, row.product_id)),
    pauseOn: pauseOfferOn(env),
    discountPercent: saveDiscountPercent(env)
  };
  return Object.fromEntries(
    CANCEL_REASONS.map((reason) => {
      const offer = pickSaveOffer({ ...input, reason });
      return [reason, offer && used.has(offer.kind) ? null : offer];
    })
  );
}

async function liveSubscription(env, row) {
  if (!dodoRetentionReady(env)) return null;
  try {
    return await fetchDodoSubscription(env, row.subscription_id);
  } catch (error) {
    console.error("Dodo subscription lookup failed", error?.message);
    return null;
  }
}

function scheduledChangeFor(env, row, live) {
  const change = live?.scheduledChange;
  if (!change?.productId) return null;
  const offerKey = planForProduct(env, change.productId);
  if (!offerKey) return null;
  return {
    name: planName(offerKey),
    interval: intervalForProduct(env, offerKey, change.productId),
    effectiveAt: change.effectiveAt || row.current_period_end || ""
  };
}

async function billingLifecycle(request, env) {
  const { access, denied } = await signedIn(request, env);
  if (denied) return denied;
  const ownerEmail = access.ownerEmail;
  const now = new Date();
  const [row, events, pause, used] = await Promise.all([
    currentPlanRow(env, ownerEmail),
    ownerLifecycleEvents(env, ownerEmail, new Date(now.getTime() - 120 * DAY).toISOString()),
    openPause(env, ownerEmail),
    usedSaveOffers(env, ownerEmail, now)
  ]);
  const state = lifecycleStateFromEvents(events);
  const issue = state.issue ? { ...state.issue, name: planName(state.issue.offerKey) } : null;
  const paused =
    row?.status === "paused"
      ? { offerKey: row.offer_key, name: planName(row.offer_key), resumeAt: pause?.resume_at || "" }
      : null;
  if (!row) return jsonNoStore({ ok: true, plan: null, issue, paused: null, graceDays: READ_ONLY_GRACE_DAYS });

  const wantLive = new URL(request.url).searchParams.get("live") === "1";
  const live = wantLive && ["active", "paused"].includes(row.status) ? await liveSubscription(env, row) : null;
  const ready = dodoRetentionReady(env);
  const plan = {
    offerKey: row.offer_key,
    name: planName(row.offer_key),
    status: row.status,
    interval: intervalForProduct(env, row.offer_key, row.product_id),
    renewsAt: live?.nextBillingDate || row.current_period_end || "",
    cancelAtPeriodEnd: Boolean(live?.cancelAtPeriodEnd),
    scheduledChange: scheduledChangeFor(env, row, live),
    amount: live?.amountMinor && live?.currency ? formatMinorCurrency(live.amountMinor, live.currency) : "",
    cancellable: ready && (row.status === "active" || row.status === "paused") && !live?.cancelAtPeriodEnd,
    resumable: ready && row.status === "paused"
  };
  return jsonNoStore({
    ok: true,
    plan,
    issue,
    paused,
    saveOffers: row.status === "active" ? saveOffersFor(env, row, used) : {},
    reasons: REASON_LABELS.map(([value, label]) => ({ value, label })),
    pauseMonths: PAUSE_MONTHS,
    graceDays: READ_ONLY_GRACE_DAYS
  });
}

async function planForAction(request, env, statuses) {
  const { access, denied } = await signedIn(request, env);
  if (denied) return { response: denied };
  if (!dodoRetentionReady(env)) {
    return {
      response: jsonNoStore(
        { error: "Plan changes aren't open here yet. Use Manage billing, or email support@seofixkit.com." },
        503
      )
    };
  }
  const row = await currentPlanRow(env, access.ownerEmail);
  if (!row || !statuses.includes(row.status)) {
    return { response: jsonNoStore({ error: "There's no plan here to change.", code: "NO_PLAN" }, 404) };
  }
  return { access, row };
}

function dodoFailed(error) {
  console.error("Dodo plan change failed", error?.message);
  return jsonNoStore(
    { error: "Dodo Payments didn't make that change. Nothing was changed. Try again, or email support@seofixkit.com." },
    502
  );
}

async function cancelPlan(request, env, ctx) {
  const { access, row, response } = await planForAction(request, env, ["active", "paused"]);
  if (response) return response;
  const parsed = await parseJsonBody(request, CancelBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const { reason = "", comment, offerShown } = parsed.data;
  const now = new Date();
  try {
    if (row.status === "paused") await cancelDodoNow(env, row.subscription_id, { reason: reason || "", comment });
    else await scheduleDodoCancel(env, row.subscription_id, { reason: reason || "", comment });
  } catch (error) {
    return dodoFailed(error);
  }
  if (row.status === "paused") await resolveOpenPauses(env, access.ownerEmail, now.toISOString());
  const live = row.status === "paused" ? null : await liveSubscription(env, row);
  const endsAt = row.status === "paused" ? now.toISOString() : live?.nextBillingDate || row.current_period_end || "";
  const actionId = await recordRetentionAction(env, {
    ownerEmail: access.ownerEmail,
    offerKey: row.offer_key,
    subscriptionId: row.subscription_id,
    reason: reason || "",
    comment,
    offerShown,
    outcome: "cancel_scheduled",
    now: now.toISOString()
  });
  const confirm = claimAndSend(env, {
    ownerEmail: access.ownerEmail,
    kind: `cancel-confirmed:${actionId}`,
    now,
    marketing: false,
    appOrigin: new URL(request.url).origin,
    build: () =>
      buildCancelScheduled({
        appOrigin: new URL(request.url).origin,
        offerKey: row.offer_key,
        endsAt,
        endedNow: row.status === "paused"
      })
  });
  if (ctx?.waitUntil) ctx.waitUntil(confirm);
  else await confirm;
  return jsonNoStore({ ok: true, endsAt, graceDays: READ_ONLY_GRACE_DAYS });
}

async function acceptSaveOffer(request, env) {
  const { access, row, response } = await planForAction(request, env, ["active"]);
  if (response) return response;
  const parsed = await parseJsonBody(request, SaveBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const { offer, reason, months } = parsed.data;
  const allowed = saveOffersFor(env, row, await usedSaveOffers(env, access.ownerEmail))[reason];
  if (!allowed || allowed.kind !== offer) {
    return jsonNoStore({ error: "That offer isn't available for this plan.", code: "OFFER_UNAVAILABLE" }, 409);
  }
  const now = new Date();
  let resumeAt = "";
  let discountCode = "";
  try {
    if (offer === "pause") {
      if (!PAUSE_MONTHS.includes(Number(months))) {
        return jsonNoStore({ error: "Choose a pause of 1, 2 or 3 months.", field: "months" }, 400);
      }
      await pauseDodoSubscription(env, row.subscription_id);
      resumeAt = addMonths(now.toISOString(), Number(months));
    } else if (offer === "downgrade") {
      const interval = intervalForProduct(env, row.offer_key, row.product_id);
      await changeDodoPlan(env, row.subscription_id, {
        productId: matchingProductId(env, OFFER_KEYS.MONITORING, interval, row.product_id)
      });
    } else if (offer === "yearly") {
      await changeDodoPlan(env, row.subscription_id, {
        productId: matchingProductId(env, row.offer_key, "year", row.product_id)
      });
    } else {
      discountCode = await createDodoPercentDiscount(env, {
        percent: allowed.percent,
        name: "Stay offer",
        productIds: [row.product_id],
        ownerEmail: access.ownerEmail,
        kind: "save"
      });
      await changeDodoPlan(env, row.subscription_id, { productId: row.product_id, discountCodes: [discountCode] });
    }
  } catch (error) {
    return dodoFailed(error);
  }
  await recordRetentionAction(env, {
    ownerEmail: access.ownerEmail,
    offerKey: row.offer_key,
    subscriptionId: row.subscription_id,
    reason,
    offer,
    offerShown: offer,
    outcome: "saved",
    resumeAt,
    discountCode,
    now: now.toISOString()
  });
  return jsonNoStore({ ok: true, offer, resumeAt });
}

async function keepPlan(request, env) {
  const { access, row, response } = await planForAction(request, env, ["active"]);
  if (response) return response;
  try {
    await undoDodoCancel(env, row.subscription_id);
  } catch (error) {
    return dodoFailed(error);
  }
  await recordRetentionAction(env, {
    ownerEmail: access.ownerEmail,
    offerKey: row.offer_key,
    subscriptionId: row.subscription_id,
    outcome: "cancel_undone",
    now: new Date().toISOString()
  });
  return jsonNoStore({ ok: true });
}

async function resumePlan(request, env) {
  const { access, row, response } = await planForAction(request, env, ["paused"]);
  if (response) return response;
  const now = new Date().toISOString();
  try {
    await resumeDodoSubscription(env, row.subscription_id);
  } catch (error) {
    return dodoFailed(error);
  }
  await resolveOpenPauses(env, access.ownerEmail, now);
  await recordRetentionAction(env, {
    ownerEmail: access.ownerEmail,
    offerKey: row.offer_key,
    subscriptionId: row.subscription_id,
    outcome: "resumed",
    now
  });
  return jsonNoStore({ ok: true });
}

async function retentionOutcomes(env, sinceIso) {
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT offer_shown, outcome, COUNT(*) AS n FROM retention_actions
      WHERE created_at >= ? AND outcome IN ('saved', 'cancel_scheduled') AND offer_shown != ''
      GROUP BY offer_shown, outcome`
  )
    .bind(sinceIso)
    .all();
  const byOffer = {};
  for (const row of results) {
    const entry = (byOffer[row.offer_shown] ||= { shown: 0, saved: 0 });
    entry.shown += Number(row.n);
    if (row.outcome === "saved") entry.saved += Number(row.n);
  }
  return byOffer;
}

export { acceptSaveOffer, billingLifecycle, cancelPlan, keepPlan, resumePlan, retentionOutcomes };
