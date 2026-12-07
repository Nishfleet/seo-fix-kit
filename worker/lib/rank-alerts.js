import { hasRankMoves } from "../../shared/serp-insights.js";
import { deliverApiWebhooks } from "./webhooks.js";
import { sendRankDropEmail } from "./rank-drop-email.js";

const CAP = 50;

export async function deliverRankAlerts(
  env,
  ownerEmail,
  { drops = [], moves = null, threshold, email, payload, dropExtra = {} }
) {
  const left = moves?.left || [];
  const improved = [...(moves?.entered || []), ...(moves?.gained || [])];
  const pages = moves?.pageChanged || [];
  if (!drops.length && !hasRankMoves(moves)) return;
  await sendRankDropEmail(env, ownerEmail, { ...email, drops: drops.slice(0, CAP), moves, threshold });
  if (drops.length || left.length) {
    await deliverApiWebhooks(env, ownerEmail, "rank.dropped", {
      ...payload,
      threshold,
      drops: drops.slice(0, CAP),
      left: left.slice(0, CAP),
      ...dropExtra
    });
  }
  if (improved.length) {
    await deliverApiWebhooks(env, ownerEmail, "rank.improved", {
      ...payload,
      entered: (moves.entered || []).slice(0, CAP),
      gained: (moves.gained || []).slice(0, CAP)
    });
  }
  if (pages.length) {
    await deliverApiWebhooks(env, ownerEmail, "rank.page_changed", { ...payload, changes: pages.slice(0, CAP) });
  }
}
