import { hasRankMoves } from "../../shared/serp-insights.js";
import { deliverApiWebhooks } from "./webhooks.js";
import { sendRankDropEmail } from "./rank-drop-email.js";
import { loadGoogleUpdates } from "./site-notes.js";
import { updatesDuring, updateSummary } from "../../shared/google-updates.js";

const CAP = 50;

/** @param {Env} env @param {Date} [now] */
export async function rankDropUpdates(env, now = new Date()) {
  const day = now.toISOString().slice(0, 10);
  const from = new Date(now.getTime() - 7 * 86_400_000).toISOString().slice(0, 10);
  const updates = await loadGoogleUpdates(env).catch(() => []);
  return updatesDuring(updates, from, day).slice(0, 3).map(updateSummary);
}

/** @param {Env} env @param {string} ownerEmail @param {{ drops?: import("../../shared/serp-insights.js").RankDrop[], moves?: ReturnType<typeof import("../../shared/serp-insights.js").rankMoves> | null, threshold?: number, email?: Record<string, unknown>, payload?: Record<string, unknown>, dropExtra?: Record<string, unknown>, now?: Date }} alert */
export async function deliverRankAlerts(
  env,
  ownerEmail,
  { drops = [], moves = null, threshold, email, payload, dropExtra = {}, now = new Date() }
) {
  const left = moves?.left || [];
  const improved = [...(moves?.entered || []), ...(moves?.gained || [])];
  const pages = moves?.pageChanged || [];
  if (!drops.length && !hasRankMoves(moves)) return;
  const google = !payload?.engine || payload.engine === "google";
  const googleUpdates = google && (drops.length || left.length) ? await rankDropUpdates(env, now) : [];
  await sendRankDropEmail(env, ownerEmail, {
    ...email,
    drops: drops.slice(0, CAP),
    moves,
    threshold,
    googleUpdates
  });
  if (drops.length || left.length) {
    await deliverApiWebhooks(env, ownerEmail, "rank.dropped", {
      ...payload,
      threshold,
      drops: drops.slice(0, CAP),
      left: left.slice(0, CAP),
      google_update: googleUpdates[0] || null,
      google_updates: googleUpdates,
      ...dropExtra
    });
  }
  if (improved.length) {
    await deliverApiWebhooks(env, ownerEmail, "rank.improved", {
      ...payload,
      entered: (moves?.entered || []).slice(0, CAP),
      gained: (moves?.gained || []).slice(0, CAP)
    });
  }
  if (pages.length) {
    await deliverApiWebhooks(env, ownerEmail, "rank.page_changed", { ...payload, changes: pages.slice(0, CAP) });
  }
}
