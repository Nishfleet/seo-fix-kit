import { PROVIDER_LABELS } from "../../shared/ai-visibility.js";
import { performanceSnapshot } from "../../shared/gbp-performance.js";
import {
  gridSnapshot,
  localAiPrompts,
  namedInAnswer,
  profileSnapshot,
  reviewCounts
} from "../../shared/local-depth.js";
import { pickListing } from "../../shared/google-listing-rules.js";
import { cityOf } from "../../shared/local-seo-pack.js";
import { cleanText } from "../../shared/text.js";
import { answerUnitCosts, askEngine, configuredEngines, recentAnswerCosts } from "./ai-answer-engines.js";
import { monthlyAllowance, jobScope, paidPlanKey, recordSpend } from "./spend-budget.js";
import { parseJson, safeHostname } from "./text.js";

export const LOCAL_AI_PROMPT_CAPS = Object.freeze({
  founder: 3,
  agency_workspace: 3,
  proof_monitoring: 2,
  fix_pack: 1
});
const KEEP_SNAPSHOTS = 60;

/** @param {{ business?: { checked?: boolean, locations?: import("../../shared/local-depth.js").DepthListing[] } } | null | undefined} googleListings
 * @param {{ owner_email?: string, target_url?: string, access_mode?: string }} job */
export function listingForJob(googleListings, job) {
  const business = googleListings?.business;
  if (!business?.checked) return null;
  return pickListing(business.locations || [], safeHostname(job.target_url)).listing || null;
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {string} site */
async function localSnapshots(env, ownerEmail, site) {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT checked_at, profile_json, grid_json FROM local_snapshots WHERE owner_email = ? AND site = ?
     ORDER BY checked_at DESC LIMIT ?`
  )
    .bind(ownerEmail, site, KEEP_SNAPSHOTS)
    .all()
    .catch(() => null);
  return (rows?.results || []).map((row) => ({
    checkedAt: row.checked_at,
    profile: parseJson(row.profile_json, null),
    grid: parseJson(row.grid_json, null)
  }));
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {string} site
 * @param {unknown} profile
 * @param {unknown} grid
 * @param {number} now */
async function saveLocalSnapshot(env, ownerEmail, site, profile, grid, now) {
  const stamp = new Date(now).toISOString();
  await env.WAITLIST_DB.prepare(
    `INSERT OR REPLACE INTO local_snapshots (owner_email, site, checked_at, profile_json, grid_json) VALUES (?, ?, ?, ?, ?)`
  )
    .bind(ownerEmail, site, stamp, profile ? JSON.stringify(profile) : null, grid ? JSON.stringify(grid) : null)
    .run();
  await env.WAITLIST_DB.prepare(
    `DELETE FROM local_snapshots WHERE owner_email = ? AND site = ? AND checked_at NOT IN
     (SELECT checked_at FROM local_snapshots WHERE owner_email = ? AND site = ? ORDER BY checked_at DESC LIMIT ?)`
  )
    .bind(ownerEmail, site, ownerEmail, site, KEEP_SNAPSHOTS)
    .run();
}

/** @typedef {import("../../shared/local-depth.js").RankGrid} DepthGrid The map grid */

/** @param {Env} env
 * @param {{ owner_email?: string, target_url?: string, access_mode?: string }} job
 * @param {{ localSeo: { businessName?: string, address?: string, localKeywords?: string[], enabled?: boolean } | null | undefined, grid: DepthGrid | null | undefined, plan: string, fetcher?: typeof import("../../shared/url-safety.js").safeFetch, now: number }} input2 */
async function localAiAnswers(env, job, { localSeo, grid, plan, fetcher, now }) {
  const engines = configuredEngines(env);
  const name = localSeo?.businessName || grid?.business?.name || "";
  if (!engines.length || !name) return null;
  const city = cityOf(localSeo?.address || grid?.business?.address || "");
  const keywords =
    grid?.status === "ready"
      ? /** @type {NonNullable<DepthGrid["keywords"]>} */ (grid.keywords).map((row) => row.keyword)
      : localSeo?.localKeywords || [];
  const prompts = localAiPrompts(
    keywords,
    city,
    LOCAL_AI_PROMPT_CAPS[/** @type {keyof typeof LOCAL_AI_PROMPT_CAPS} */ (plan)] || 0
  );
  if (!prompts.length) return null;
  const costs = answerUnitCosts(env, { measured: await recentAnswerCosts(env, now) });
  const engine = engines.sort((a, b) => (costs[a.key] ?? 1) - (costs[b.key] ?? 1))[0];
  const ownerEmail = String(job.owner_email || "");
  const allowance = await monthlyAllowance(env, ownerEmail, plan, now);
  const rivals = /** @type {string[]} empty names filtered out */ (
    /** @type {{ name?: string }[]} */ (grid?.rivals || []).map((rival) => rival.name).filter(Boolean)
  );
  const host = safeHostname(job.target_url).replace(/^www\./, "");
  const rows = [];
  try {
    for (const prompt of prompts) {
      if (!(await allowance.take(costs[engine.key] ?? 0.05))) break;
      const answer = await askEngine(env, engine, prompt, fetcher, { charged: true }).catch(() => null);
      if (!answer) continue;
      rows.push({
        prompt,
        engine: PROVIDER_LABELS[engine.key] || engine.key,
        named: namedInAnswer(answer.text, name),
        citesSite: (answer.citations || []).some(
          (/** @type {{ url?: string }} */ item) => safeHostname(item.url).replace(/^www\./, "") === host
        ),
        rivalsNamed: rivals.filter((/** @type {string} */ rival) => namedInAnswer(answer.text, rival)).slice(0, 5),
        excerpt: cleanText(answer.text, 400)
      });
    }
  } finally {
    await recordSpend(env, ownerEmail, "ai-local-answers", allowance, now);
  }
  return rows.length ? { checkedAt: new Date(now).toISOString(), prompts: rows } : null;
}

/** @param {Env} env
 * @param {{ owner_email?: string, target_url?: string, access_mode?: string }} job
 * @param {{ localSeo?: Parameters<typeof localAiAnswers>[2]["localSeo"], localRankGrid?: DepthGrid | null, googleListings?: Parameters<typeof listingForJob>[0], fetcher?: typeof import("../../shared/url-safety.js").safeFetch, now?: number }} [options] */
export async function localDepthForAudit(
  env,
  job,
  { localSeo, localRankGrid, googleListings, fetcher, now = Date.now() } = {}
) {
  const ownerEmail = String(job?.owner_email || "");
  const site = safeHostname(job?.target_url || "").replace(/^www\./, "");
  if (!ownerEmail || !site || !env?.WAITLIST_DB) return null;
  const listing = listingForJob(googleListings, job);
  const gridReady = localRankGrid?.status === "ready";
  if (!listing && !gridReady && !localSeo?.enabled) return null;
  try {
    const plan = await paidPlanKey(env, ownerEmail, String(job.access_mode || ""), jobScope(job));
    if (!plan) return null;
    const snapshots = await localSnapshots(env, ownerEmail, site);
    const previous = snapshots[0] || null;
    const history = snapshots.map((row) => ({
      checkedAt: row.checkedAt,
      reviews: row.profile?.reviews || null,
      performance: row.profile?.performance || null,
      grid: row.grid?.keywords
        ? {
            keywords: row.grid.keywords.map((/** @type {{ top3?: unknown, points?: unknown }} */ item) => ({
              top3: item.top3,
              points: item.points
            }))
          }
        : null
    }));
    const reviews = reviewCounts({ grid: localRankGrid, listing });
    const base = profileSnapshot({ listing, business: gridReady ? localRankGrid.business : null });
    const performance = performanceSnapshot(listing?.performance);
    const profile = base ? { ...base, ...(reviews ? { reviews } : {}), ...(performance ? { performance } : {}) } : null;
    const grid = gridReady ? gridSnapshot(localRankGrid) : null;
    const aiAnswers = await localAiAnswers(env, job, {
      localSeo,
      grid: localRankGrid,
      plan,
      fetcher,
      now
    }).catch(() => null);
    if (profile || grid) await saveLocalSnapshot(env, ownerEmail, site, profile, grid, now).catch(() => {});
    return { previous, history, aiAnswers };
  } catch {
    return null;
  }
}
