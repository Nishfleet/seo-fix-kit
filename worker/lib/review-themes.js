import {
  REVIEW_THEMES_COST_USD,
  REVIEW_THEMES_SCHEMA,
  REVIEW_THEME_LIMITS,
  cleanThemeReviews,
  compareThemes,
  parseThemeTags,
  reviewThemeFindings,
  reviewThemesPrompt,
  themeProfile
} from "../../shared/review-themes.js";
import { MAPS_COST_USD } from "../../shared/local-rank-grid.js";
import { vendorCallBilled } from "../../shared/spend-budget.js";
import { cleanText } from "../../shared/text.js";
import * as googleApi from "./google.js";
import { meteredAiFetch, monthlyAllowance, paidPlanKey, recordSpend } from "./spend-budget.js";
import { parseJson } from "./text.js";
import { safeFetch } from "../../shared/url-safety.js";

const REVIEWS_URL = "https://google.serper.dev/reviews";
const RIVAL_PAGES = 2;
const TIMEOUT_MS = 120_000;
const STALE_MS = 7 * 86_400_000;

export class ReviewThemesError extends Error {
  /** @param {string} message
   * @param {number} status
   * @param {string} code */
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** @param {string} site */
const bare = (site) =>
  String(site || "")
    .toLowerCase()
    .replace(/^www\./, "");

/** @param {Env} env
 * @param {{ cid?: string, name?: string }} rival
 * @param {{ gl: string, fetcher: typeof import("../../shared/url-safety.js").safeFetch, allowance: { take: (usd: number) => Promise<boolean>, refund: (usd: number) => void } }} input2 */
async function rivalReviews(env, rival, { gl, fetcher, allowance }) {
  const reviews = [];
  let nextPageToken = "";
  for (let page = 0; page < RIVAL_PAGES && reviews.length < REVIEW_THEME_LIMITS.perRival; page += 1) {
    if (!(await allowance.take(MAPS_COST_USD))) break;
    let payload;
    try {
      const response = await fetcher(REVIEWS_URL, {
        method: "POST",
        headers: { "x-api-key": String(env.SERPER_API_KEY), "content-type": "application/json" },
        body: JSON.stringify({ cid: rival.cid, gl, ...(nextPageToken ? { nextPageToken } : {}) }),
        signal: AbortSignal.timeout(20_000)
      });
      if (!response.ok) throw new Error(`Google reviews API answered ${response.status}`);
      payload = await response.json();
    } catch (error) {
      if (!vendorCallBilled(error)) allowance.refund(MAPS_COST_USD);
      break;
    }
    for (const [index, row] of (payload?.reviews || []).entries())
      reviews.push({
        id: `${rival.cid}-${page}-${index}`,
        stars: Number(row?.rating) || 0,
        text: String(row?.snippet || row?.text || "")
      });
    nextPageToken = String(payload?.nextPageToken || "");
    if (!nextPageToken) break;
  }
  return reviews;
}

/** @param {Env} env
 * @param {{ ownerEmail: string, accessMode: unknown, host: string, report: { id?: string, localRankGrid?: { rivals?: { name?: string, cid?: string }[], market?: unknown } | null } | null | undefined }} input1 */
export async function runReviewThemes(
  env,
  { ownerEmail, accessMode, host, report },
  { fetcher = safeFetch, google = googleApi, now = Date.now() } = {}
) {
  if (!env?.AI_VISIBILITY_ANTHROPIC_API_KEY)
    throw new ReviewThemesError("Review themes aren't switched on yet.", 503, "REVIEW_THEMES_OFF");
  const plan = await paidPlanKey(env, ownerEmail, accessMode, { reportId: report?.id || "" });
  if (!plan)
    throw new ReviewThemesError(
      "Review themes come with the Fix Pack and the Pro and Agency Workspace plans.",
      402,
      "PAID_FEATURE_LOCKED"
    );
  const own = await google.businessReviewTexts(env, ownerEmail, host, REVIEW_THEME_LIMITS.own).catch(() => null);
  if (!own?.connected)
    throw new ReviewThemesError("Connect your Google Business Profile to read your reviews.", 409, "NOT_CONNECTED");
  const allowance = await monthlyAllowance(env, ownerEmail, plan, now);
  if (!(await allowance.take(REVIEW_THEMES_COST_USD)))
    throw new ReviewThemesError(
      "This month's AI and data allowance for your plan is used up. It resets on the 1st.",
      429,
      "ALLOWANCE_USED"
    );
  try {
    const groups = [
      { name: own.business || host, own: true, reviews: cleanThemeReviews(own.reviews, REVIEW_THEME_LIMITS.own) }
    ];
    if (groups[0].reviews.length < 5) {
      allowance.refund(REVIEW_THEMES_COST_USD);
      throw new ReviewThemesError("We need at least 5 reviews with text to find themes.", 409, "TOO_FEW_REVIEWS");
    }
    const rivals = (report?.localRankGrid?.rivals || [])
      .filter((/** @type {{ cid?: string, name?: string }} */ rival) => rival?.cid && rival.name)
      .slice(0, REVIEW_THEME_LIMITS.rivals);
    if (String(env.SERPER_API_KEY || "").trim()) {
      const gl = String(report?.localRankGrid?.market || "us").toLowerCase();
      for (const rival of rivals) {
        const list = await rivalReviews(env, rival, { gl, fetcher, allowance });
        groups.push({
          name: cleanText(rival.name, 160),
          own: false,
          reviews: cleanThemeReviews(
            list.map((row) => ({ ...row, id: `${rival.cid}:${row.id}` })),
            REVIEW_THEME_LIMITS.perRival
          )
        });
      }
    }
    const model = cleanText(env.AI_VISIBILITY_ANTHROPIC_MODEL || "", 80) || "claude-opus-5-5";
    let payload;
    try {
      const response = await meteredAiFetch(env, "review-themes", fetcher, { charged: true })(
        "https://api.anthropic.com/v1/messages",
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-api-key": env.AI_VISIBILITY_ANTHROPIC_API_KEY,
            "anthropic-version": "2023-06-01"
          },
          body: JSON.stringify({
            model,
            max_tokens: 16000,
            output_config: { effort: "low", format: { type: "json_schema", schema: REVIEW_THEMES_SCHEMA } },
            messages: [{ role: "user", content: reviewThemesPrompt(groups) }]
          }),
          signal: AbortSignal.timeout(TIMEOUT_MS)
        }
      );
      if (!response.ok) allowance.refund(REVIEW_THEMES_COST_USD);
      payload = response.ok ? await response.json().catch(() => null) : null;
    } catch (error) {
      if (!vendorCallBilled(error)) allowance.refund(REVIEW_THEMES_COST_USD);
      throw error;
    }
    const text =
      (payload?.content || []).find((/** @type {{ type?: string, text?: string }} */ block) => block.type === "text")
        ?.text || "";
    const ids = new Set(groups.flatMap((group) => group.reviews.map((review) => review.id)));
    const tags = parseThemeTags(parseJson(text, null), ids);
    if (!tags.size)
      throw new ReviewThemesError("The theme reader didn't return usable results. Try again.", 502, "THEMES_FAILED");
    const compared = compareThemes(groups.map((group) => themeProfile(group, tags)));
    const result =
      /** @type {{ checkedAt: string, findings?: ReturnType<typeof reviewThemeFindings> } & typeof compared} */ ({
        checkedAt: new Date(now).toISOString(),
        ...compared
      });
    result.findings = reviewThemeFindings(result);
    await env.WAITLIST_DB.prepare(
      `INSERT OR REPLACE INTO review_themes (owner_email, site, checked_at, result_json) VALUES (?, ?, ?, ?)`
    )
      .bind(ownerEmail, bare(host), result.checkedAt, JSON.stringify(result))
      .run();
    return result;
  } finally {
    await recordSpend(env, ownerEmail, "review-themes", allowance, now);
  }
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {string} host */
export async function latestReviewThemes(env, ownerEmail, host, now = Date.now()) {
  const row = await env.WAITLIST_DB.prepare(
    `SELECT result_json FROM review_themes WHERE owner_email = ? AND site = ? ORDER BY checked_at DESC LIMIT 1`
  )
    .bind(ownerEmail, bare(host))
    .first()
    .catch(() => null);
  const result = parseJson(row?.result_json, null);
  return result ? { ...result, stale: now - Date.parse(result.checkedAt) > STALE_MS } : null;
}
