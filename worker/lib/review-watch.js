import { emailButton } from "../../shared/email-layout.js";
import { escapeHtml } from "../../shared/html.js";
import {
  AUTO_REPLY_DAILY_CAP,
  REVIEW_WATCH_MODES,
  autoReplyBudget,
  lowStarAlertText,
  reviewSourceName,
  sortNewReviews,
  starsOf,
  watchInterval
} from "../../shared/review-watch.js";
import { emailPreferencesFor } from "./audit-emails.js";
import { emailSender, sendWorkerEmail } from "./email.js";
import { checkListingStatus } from "./gbp-status.js";
import { deleteBusinessReviewReply, replyToBusinessReview, unansweredBusinessReviews } from "./google.js";
import { BUSINESS_PROFILE, pausedWriteHold } from "./fix-apply-controls.js";
import { draftReviewReplies } from "./review-replies.js";
import { checkReviewSources } from "./review-sources.js";
import { paidPlanKey } from "./spend-budget.js";
import { parseJson } from "./text.js";
import { deliverApiWebhooks } from "./webhooks.js";

/** @typedef {{ owner_email: string, site: string, mode: string, seen_json: string | null, checked_at: string | null, due_at: string, auto_day: string | null, auto_count: number | null, created_at: string, updated_at: string }} WatchRow A review_watch row */
/** @typedef {{ id: string, source?: string, reviewer?: unknown, comment?: unknown, createTime?: string, starRating?: string, stars?: number, replyState?: string }} WatchedReview A review from Google or another review site */
/** @typedef {import("./review-sources.js").ReviewOptions["fetcher"]} ReviewFetcher */

const SITES_PER_TICK = 10;
/** @type {Set<string | undefined>} */
const WATCH_PLANS = new Set(["agency_workspace", "proof_monitoring", "founder"]);
const INK = "#0b0f0d";
const MUTED = "#6b6f6c";
const BAD = "#b42318";

/** @param {Partial<Env>} env */
const appOriginFor = (env) => String(env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com").replace(/\/+$/, "");
/** @param {unknown} site */
const bareSite = (site) =>
  String(site || "")
    .toLowerCase()
    .replace(/^www\./, "");

/** @param {Env} env @param {string} ownerEmail @param {unknown} site */
export async function getReviewWatch(env, ownerEmail, site) {
  /** @type {WatchRow | null} */
  const row = await env.WAITLIST_DB.prepare(`SELECT * FROM review_watch WHERE owner_email = ? AND site = ?`)
    .bind(ownerEmail, bareSite(site))
    .first();
  return row || null;
}

/** @param {Env} env @param {string} ownerEmail @param {unknown} site @param {string} mode @param {number} [now] */
export async function saveReviewWatch(env, ownerEmail, site, mode, now = Date.now()) {
  if (!Object.hasOwn(REVIEW_WATCH_MODES, mode)) return { error: "Pick one of the listed options." };
  const stamp = new Date(now).toISOString();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO review_watch (owner_email, site, mode, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(owner_email, site) DO UPDATE SET mode = excluded.mode, due_at = '', updated_at = excluded.updated_at`
  )
    .bind(ownerEmail, bareSite(site), mode, stamp, stamp)
    .run();
  return { watch: await getReviewWatch(env, ownerEmail, site) };
}

/** @param {Env} env @param {string} ownerEmail @param {unknown} site @param {number} [now] */
export async function ensureReviewWatch(env, ownerEmail, site, now = Date.now()) {
  const existing = await getReviewWatch(env, ownerEmail, site);
  if (existing) return existing;
  return (await saveReviewWatch(env, ownerEmail, site, "alerts", now)).watch;
}

/** @param {Env} env @param {string} ownerEmail @param {unknown} site @param {number} [limit] */
export async function listAutoReplies(env, ownerEmail, site, limit = 30) {
  /** @type {D1Result<{ review_id: string, stars: number | null, reviewer: string, reply: string, status: string, posted_at: string }>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT review_id, stars, reviewer, reply, status, posted_at FROM review_auto_replies WHERE owner_email = ? AND
      site = ? ORDER BY posted_at DESC LIMIT ?`
  )
    .bind(ownerEmail, bareSite(site), limit)
    .all();
  return (rows.results || []).map((row) => ({
    reviewId: row.review_id,
    stars: Number(row.stars || 0),
    reviewer: row.reviewer,
    reply: row.reply,
    status: row.status,
    postedAt: row.posted_at
  }));
}

/** @param {Env} env @param {string} ownerEmail @param {unknown} site @param {string} reviewId */
export async function undoAutoReply(env, ownerEmail, site, reviewId) {
  /** @type {{ status: string } | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT status FROM review_auto_replies WHERE owner_email = ? AND site = ? AND review_id = ?`
  )
    .bind(ownerEmail, bareSite(site), reviewId)
    .first();
  if (!row) return { ok: false, status: 404, error: "That reply isn't in the log." };
  if (row.status === "removed") return { ok: true };
  const result = await deleteBusinessReviewReply(env, ownerEmail, bareSite(site), reviewId).catch((error) => ({
    ok: false,
    error: String(/** @type {{ message?: unknown } | null} */ (error)?.message || "Google didn't remove the reply.")
  }));
  if (!result.ok) return { ok: false, status: 400, error: result.error };
  await env.WAITLIST_DB.prepare(
    `UPDATE review_auto_replies SET status = 'removed' WHERE owner_email = ? AND site = ? AND review_id = ?`
  )
    .bind(ownerEmail, bareSite(site), reviewId)
    .run();
  return { ok: true };
}

/** @param {string} site @param {WatchedReview[]} reviews @param {{ appOrigin: string, unsubscribeUrl: string }} links */
export function buildLowStarEmail(site, reviews, { appOrigin, unsubscribeUrl }) {
  const { subject, lines } = lowStarAlertText(site, reviews);
  const intro =
    "Answer within a day. A calm, specific reply often matters more to the next customer than the review itself.";
  const link = `${appOrigin}/beta/sites`;
  const why = "You get this because review alerts are on for this site.";
  const html = [
    `<p style="color:${BAD};font-size:12px;font-weight:650;letter-spacing:0.04em;margin:0 0 8px;text-transform:uppercase">${escapeHtml(reviewSourceName(reviews[0]?.source))} reviews</p>`,
    `<p style="color:${INK};font-size:20px;font-weight:650;letter-spacing:-0.015em;line-height:28px;margin:0 0 12px">${escapeHtml(subject)}</p>`,
    `<p style="color:${INK};font-size:14px;line-height:21px;margin:0">${escapeHtml(intro)}</p>`,
    `<ul style="color:${INK};font-size:14px;line-height:21px;margin:16px 0 0;padding-left:18px">${lines
      .map((/** @type {string} */ line) => `<li>${escapeHtml(line)}</li>`)
      .join("")}</ul>`,
    emailButton(link, "Draft a reply"),
    `<p style="color:${MUTED};font-size:12px;line-height:18px;margin:16px 0 0">${escapeHtml(why)}` +
      ` <a href="${escapeHtml(unsubscribeUrl)}" style="color:${MUTED};text-decoration:underline">Stop audit emails</a>.` +
      "</p>"
  ].join("");
  const text = [
    subject,
    "",
    intro,
    "",
    ...lines.map((/** @type {string} */ line) => `- ${line}`),
    "",
    `Draft a reply: ${link}`,
    "",
    why,
    `Stop audit emails: ${unsubscribeUrl}`
  ].join("\n");
  return { subject, html, text, preheader: lines[0] || subject, tag: "review-low-star" };
}

/** @param {Env} env @param {string} ownerEmail @param {string} site @param {WatchedReview[]} reviews */
async function alertLowStars(env, ownerEmail, site, reviews) {
  const appOrigin = appOriginFor(env);
  await deliverApiWebhooks(env, ownerEmail, "review.low_star", {
    site: { host: site },
    source: reviews[0]?.source || "google",
    reviews: reviews.slice(0, 10).map((review) => ({
      id: review.id,
      stars: starsOf(review),
      reviewer: String(review.reviewer || ""),
      comment: String(review.comment || "").slice(0, 1000),
      created_at: review.createTime || ""
    })),
    dashboard_url: `${appOrigin}/beta/sites`
  }).catch((error) => console.error("Review alert webhook failed", error));
  if (!env.EMAIL || !emailSender(env)) return;
  try {
    const preferences = await emailPreferencesFor(env, ownerEmail);
    if (!preferences?.auditEmails) return;
    const unsubscribeUrl = `${appOrigin}/email/unsubscribe/${preferences.unsubscribeToken}`;
    const message = buildLowStarEmail(site, reviews, { appOrigin, unsubscribeUrl });
    await sendWorkerEmail(env, { to: preferences.ownerEmail, ...message, unsubscribeUrl });
  } catch (error) {
    console.error("Review alert email failed", error);
  }
}

/** @param {string} site @param {string} reviewUrl @param {{ unsubscribeUrl: string }} links */
export function buildReplyRejectedEmail(site, reviewUrl, { unsubscribeUrl }) {
  const subject = `Automatic review replies paused for ${site}`;
  const intro = `Google rejected an automatic reply on ${site}, so we paused automatic replies.`;
  const next = "Rewrite it and turn them back on when you're ready.";
  const why = "You get this because automatic review replies were on for this site.";
  const html = [
    `<p style="color:${BAD};font-size:12px;font-weight:650;letter-spacing:0.04em;margin:0 0 8px;text-transform:uppercase">Google reviews</p>`,
    `<p style="color:${INK};font-size:20px;font-weight:650;letter-spacing:-0.015em;line-height:28px;margin:0 0 12px">${escapeHtml(subject)}</p>`,
    `<p style="color:${INK};font-size:14px;line-height:21px;margin:0">${escapeHtml(intro)} ${escapeHtml(next)}</p>`,
    emailButton(reviewUrl, "Rewrite the reply"),
    `<p style="color:${MUTED};font-size:12px;line-height:18px;margin:16px 0 0">${escapeHtml(why)}` +
      ` <a href="${escapeHtml(unsubscribeUrl)}" style="color:${MUTED};text-decoration:underline">Stop audit emails</a>.` +
      "</p>"
  ].join("");
  const text = [
    subject,
    "",
    intro,
    `Rewrite it and turn them back on: ${reviewUrl}`,
    "",
    why,
    `Stop audit emails: ${unsubscribeUrl}`
  ].join("\n");
  return { subject, html, text, preheader: intro, tag: "review-reply-rejected" };
}

/** @param {Env} env @param {string} ownerEmail @param {string} site */
async function reviewsUrlFor(env, ownerEmail, site) {
  const appOrigin = appOriginFor(env);
  const row = /** @type {{ id: string } | null} */ (
    await env.WAITLIST_DB.prepare(
      `SELECT id FROM audit_reports WHERE owner_email = ? AND target_host IN (?, ?) ORDER BY created_at DESC LIMIT 1`
    )
      .bind(ownerEmail, site, `www.${site}`)
      .first()
      .catch(() => null)
  );
  return row?.id ? `${appOrigin}/beta/reports/${encodeURIComponent(row.id)}#insights` : `${appOrigin}/beta/sites`;
}

/** @param {Env} env @param {string} ownerEmail @param {string} site @param {string[]} reviewIds */
async function alertRejectedReply(env, ownerEmail, site, reviewIds) {
  const appOrigin = appOriginFor(env);
  const reviewUrl = await reviewsUrlFor(env, ownerEmail, site);
  await deliverApiWebhooks(env, ownerEmail, "review.reply_rejected", {
    site: { host: site },
    source: "google",
    review_ids: reviewIds.slice(0, 10).map(String),
    mode: "alerts",
    dashboard_url: reviewUrl
  }).catch((error) => console.error("Rejected reply webhook failed", error));
  if (!env.EMAIL || !emailSender(env)) return;
  try {
    const preferences = await emailPreferencesFor(env, ownerEmail);
    if (!preferences?.auditEmails) return;
    const unsubscribeUrl = `${appOrigin}/email/unsubscribe/${preferences.unsubscribeToken}`;
    const message = buildReplyRejectedEmail(site, reviewUrl, { unsubscribeUrl });
    await sendWorkerEmail(env, { to: preferences.ownerEmail, ...message, unsubscribeUrl });
  } catch (error) {
    console.error("Rejected reply email failed", error);
  }
}

/** @param {Env} env @param {WatchRow} watch @param {string | undefined} business @param {WatchedReview[]} reviews @param {number} budget @param {number} now */
async function autoReply(env, watch, business, reviews, budget, now) {
  const picked = reviews.slice(0, budget);
  if (!picked.length || (await pausedWriteHold(env, BUSINESS_PROFILE.provider, BUSINESS_PROFILE.label))) return 0;
  const drafts = await draftReviewReplies(env, {
    ownerEmail: watch.owner_email,
    accessMode: "",
    business: business || watch.site,
    reviews: picked
  }).catch((error) => {
    console.error("Auto review drafts failed", error?.message || error);
    return [];
  });
  const byId = new Map(drafts.map((/** @type {{ id: string, reply: string }} */ draft) => [draft.id, draft.reply]));
  let posted = 0;
  for (const review of picked) {
    const reply = String(byId.get(review.id) || "").trim();
    if (!reply) continue;
    const result = await replyToBusinessReview(env, watch.owner_email, watch.site, review.id, reply).catch(() => ({
      ok: false
    }));
    if (!result.ok) continue;
    posted += 1;
    await env.WAITLIST_DB.prepare(
      `INSERT OR REPLACE INTO review_auto_replies (owner_email, site, review_id, stars, reviewer, reply, status,
        posted_at) VALUES (?, ?, ?, ?, ?, ?, 'posted', ?)`
    )
      .bind(
        watch.owner_email,
        watch.site,
        review.id,
        starsOf(review),
        String(review.reviewer || "").slice(0, 80),
        reply,
        new Date(now).toISOString()
      )
      .run();
  }
  return posted;
}

/** @param {Env} env @param {WatchRow} watch @param {string[]} reviewIds @param {number} now */
export async function pauseRejectedAutoReplies(env, watch, reviewIds, now) {
  const marks = "?, ".repeat(reviewIds.length).slice(0, -2);
  const result = await env.WAITLIST_DB.prepare(
    `UPDATE review_auto_replies SET status = 'rejected' WHERE owner_email = ? AND site = ? AND status = 'posted' AND
      review_id IN (${marks})`
  )
    .bind(watch.owner_email, watch.site, ...reviewIds)
    .run();
  if (!Number(result?.meta?.changes || 0) || watch.mode !== "auto_positive") return;
  watch.mode = "alerts";
  const paused = await env.WAITLIST_DB.prepare(
    `UPDATE review_watch SET mode = 'alerts', updated_at = ? WHERE owner_email = ? AND site = ? AND mode = 'auto_positive'`
  )
    .bind(new Date(now).toISOString(), watch.owner_email, watch.site)
    .run();
  if (!Number(paused?.meta?.changes || 0)) return;
  await alertRejectedReply(env, watch.owner_email, watch.site, reviewIds);
}

/** @param {Env} env @param {WatchRow} watch @param {{ now?: number, plan?: string }} [options] */
export async function checkReviewWatch(env, watch, { now = Date.now(), plan } = {}) {
  const day = new Date(now).toISOString().slice(0, 10);
  const stamp = new Date(now).toISOString();
  /** @type {Awaited<ReturnType<typeof unansweredBusinessReviews>> | { connected: false, reviews?: undefined, business?: undefined }} */
  const found = await unansweredBusinessReviews(env, watch.owner_email, watch.site).catch(() => ({ connected: false }));
  if (!found.connected) {
    await env.WAITLIST_DB.prepare(`UPDATE review_watch SET checked_at = ? WHERE owner_email = ? AND site = ?`)
      .bind(stamp, watch.owner_email, watch.site)
      .run();
    return { connected: false, low: 0, posted: 0 };
  }
  const rejected = (found.reviews || [])
    .filter((/** @type {WatchedReview} */ review) => review.replyState === "rejected")
    .map((/** @type {WatchedReview} */ review) => review.id);
  if (rejected.length) await pauseRejectedAutoReplies(env, watch, rejected, now);
  const listing = await checkListingStatus(env, watch.owner_email, watch.site, { now }).catch((error) => {
    console.error("Listing status check failed", watch.site, error?.message || error);
    return { paused: false };
  });
  const seen = parseJson(watch.seen_json, []);
  const sorted = sortNewReviews(found.reviews || [], seen, { first: !watch.checked_at || !seen.length });
  if (sorted.low.length)
    await alertLowStars(
      env,
      watch.owner_email,
      watch.site,
      /** @type {WatchedReview[]} the found reviews, which have ids */ (sorted.low)
    );
  let posted = 0;
  const budget = autoReplyBudget(watch, day);
  if (watch.mode === "auto_positive" && !listing.paused && sorted.positive.length && budget && WATCH_PLANS.has(plan)) {
    posted = await autoReply(
      env,
      watch,
      found.business,
      /** @type {WatchedReview[]} the found reviews, which have ids */ (sorted.positive),
      budget,
      now
    );
  }
  const used = (watch.auto_day === day ? Number(watch.auto_count || 0) : 0) + posted;
  await env.WAITLIST_DB.prepare(
    `UPDATE review_watch SET seen_json = ?, checked_at = ?, auto_day = ?, auto_count = ? WHERE owner_email = ? AND
      site = ?`
  )
    .bind(JSON.stringify(sorted.ids), stamp, day, Math.min(used, AUTO_REPLY_DAILY_CAP), watch.owner_email, watch.site)
    .run();
  return { connected: true, low: sorted.low.length, posted };
}

/** @param {Env} env @param {{ owner_email: string, site: string }} watch @param {{ now?: number, fetcher?: ReviewFetcher, alert?: boolean }} [options] */
export async function checkOtherSources(env, watch, { now = Date.now(), fetcher, alert = true } = {}) {
  const low = await checkReviewSources(env, watch.owner_email, watch.site, {
    now,
    ...(fetcher ? { fetcher } : {})
  }).catch((error) => {
    console.error("Review sources failed", watch.site, error?.message || error);
    return [];
  });
  if (!alert) return low.length;
  for (const source of new Set(low.map((review) => review.source))) {
    await alertLowStars(
      env,
      watch.owner_email,
      watch.site,
      low.filter((review) => review.source === source)
    );
  }
  return low.length;
}

/** @param {Env} env @param {{ now?: number, fetcher?: ReviewFetcher }} [options] */
export async function runReviewWatch(env, { now = Date.now(), fetcher } = {}) {
  if (!env?.WAITLIST_DB) return { checked: 0, others: 0 };
  const stamp = new Date(now).toISOString();
  /** @type {D1Result<WatchRow>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM review_watch WHERE mode != 'off' AND due_at <= ? ORDER BY due_at ASC LIMIT ?`
  )
    .bind(stamp, SITES_PER_TICK * 3)
    .all();
  /** @param {WatchRow} watch @param {number} wait */
  const setDue = (watch, wait) =>
    env.WAITLIST_DB.prepare(`UPDATE review_watch SET due_at = ? WHERE owner_email = ? AND site = ?`)
      .bind(new Date(now + wait).toISOString(), watch.owner_email, watch.site)
      .run();
  let checked = 0;
  for (const watch of rows.results || []) {
    if (checked >= SITES_PER_TICK) break;
    const plan = await paidPlanKey(env, watch.owner_email, "", null).catch(() => "");
    if (!WATCH_PLANS.has(plan)) {
      await setDue(watch, 3_600_000);
      continue;
    }
    const last = Date.parse(watch.checked_at || "") || 0;
    const wait = watchInterval(plan) - 60_000;
    if (now - last < wait) {
      await setDue(watch, wait - (now - last));
      continue;
    }
    checked += 1;
    await setDue(watch, wait);
    try {
      await checkReviewWatch(env, watch, { now, plan });
    } catch (error) {
      console.error(
        "Review watch failed",
        watch.site,
        /** @type {{ message?: unknown } | null} */ (error)?.message || error
      );
    }
  }
  const dayAgo = new Date(now - 86_400_000 + 60_000).toISOString();
  /** @type {D1Result<{ owner_email: string, site: string, mode: string | null }>} */
  const sources = await env.WAITLIST_DB.prepare(
    `SELECT s.owner_email, s.site, w.mode FROM review_sources s LEFT JOIN review_watch w ON w.owner_email = s.owner_email
      AND w.site = s.site WHERE s.checked_at IS NULL OR s.checked_at < ? GROUP BY s.owner_email, s.site
      ORDER BY MIN(COALESCE(s.checked_at, '')) LIMIT ?`
  )
    .bind(dayAgo, SITES_PER_TICK)
    .all();
  let others = 0;
  for (const row of sources.results || []) {
    const plan = await paidPlanKey(env, row.owner_email, "", null).catch(() => "");
    if (!WATCH_PLANS.has(plan)) {
      await env.WAITLIST_DB.prepare(`UPDATE review_sources SET checked_at = ? WHERE owner_email = ? AND site = ?`)
        .bind(stamp, row.owner_email, row.site)
        .run();
      continue;
    }
    others += 1;
    await checkOtherSources(env, row, { now, fetcher, alert: row.mode !== "off" });
  }
  return { checked, others };
}
