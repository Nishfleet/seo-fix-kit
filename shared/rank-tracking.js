import { registrableDomain } from "./link-graph.js";
import { rankPlan } from "./rank-plan.js";

export const RANK_TRACKING_CAPS = Object.freeze(
  Object.fromEntries(
    ["founder", "agency_workspace", "proof_monitoring", "fix_pack"].map((plan) => [plan, rankPlan(plan).keywords])
  )
);

/** @type {Record<string, string | undefined>} */
const LANGUAGE_CODES = {
  English: "en",
  German: "de",
  French: "fr",
  Spanish: "es",
  Italian: "it",
  Dutch: "nl",
  Portuguese: "pt",
  Swedish: "sv",
  Danish: "da",
  Norwegian: "no",
  Finnish: "fi"
};

/** @param {string | null | undefined} language */
export function languageCode(language) {
  return LANGUAGE_CODES[String(language)] || "en";
}

/** @typedef {{ position: number, url: string, domain: string, title: string }} OrganicResult */

/** @param {{ organic?: unknown } | null | undefined} payload @returns {OrganicResult[]} */
export function parseOrganic(payload) {
  /** @type {({ position?: unknown, link?: unknown, title?: unknown } | null)[]} */
  const rows = Array.isArray(payload?.organic) ? payload.organic : [];
  return rows
    .map((row, index) => ({
      position: Number(row?.position) || index + 1,
      url: String(row?.link || ""),
      domain: registrableDomain(row?.link),
      title: String(row?.title || "").slice(0, 200)
    }))
    .filter((row) => row.domain)
    .sort((a, b) => a.position - b.position)
    .slice(0, 10);
}

/** @param {{ position: number, url: string, domain: string }[]} organic @param {string} domain */
export function positionOf(organic, domain) {
  const hit = organic.find((row) => row.domain === domain);
  return hit ? { position: hit.position, url: hit.url } : { position: 0, url: "" };
}

/** @param {unknown[]} authorities */
export function keywordDifficulty(authorities) {
  let total = 0;
  let weights = 0;
  authorities.slice(0, 10).forEach((authority, index) => {
    if (authority === null || authority === undefined) return;
    const weight = 1 / Math.sqrt(index + 1);
    total += weight * Math.max(0, Math.min(100, Number(authority) || 0));
    weights += weight;
  });
  return weights ? Math.round(total / weights) : null;
}

/** @param {{ position: number, difficulty: number | null }[]} rows */
export function rankSummary(rows) {
  const ranked = rows.filter((row) => row.position > 0);
  const known = rows.filter((row) => row.difficulty !== null);
  return {
    tracked: rows.length,
    top3: ranked.filter((row) => row.position <= 3).length,
    top10: ranked.length,
    notInTop10: rows.length - ranked.length,
    averageDifficulty: known.length
      ? Math.round(known.reduce((sum, row) => sum + Number(row.difficulty), 0) / known.length)
      : null
  };
}

/** @param {{ status?: string, summary: { tracked: number, top3: number, top10: number }, aiOverviews?: { shown: number, cited: number } | null } | null | undefined} tracking */
export function rankTrackingTeaser(tracking) {
  if (tracking?.status !== "ready") return null;
  const { tracked, top3, top10 } = tracking.summary;
  const overviews = tracking.aiOverviews;
  return {
    status: "locked",
    tracked,
    top3,
    top10,
    aiOverviews: overviews ? { shown: overviews.shown, cited: overviews.cited } : null
  };
}
