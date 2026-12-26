import { vendorCallBilled } from "../../shared/spend-budget.js";
import { cleanText } from "../../shared/text.js";
import { meteredAiFetch, monthlyAllowance, paidPlanKey, recordSpend } from "./spend-budget.js";
import { parseJson } from "./text.js";
import { safeFetch } from "../../shared/url-safety.js";

export const REVIEW_DRAFT_COST_USD = 0.05;
const TIMEOUT_MS = 90_000;
const MAX_REVIEWS = 10;
const STAR_WORDS = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };

const DRAFT_SCHEMA = {
  type: "object",
  properties: {
    replies: {
      type: "array",
      items: {
        type: "object",
        properties: { id: { type: "string" }, reply: { type: "string" } },
        required: ["id", "reply"],
        additionalProperties: false
      }
    }
  },
  required: ["replies"],
  additionalProperties: false
};

/** @typedef {(input: string, init?: RequestInit) => Promise<Response>} ReviewFetcher */
/** @typedef {{ id: string, stars: number, reviewer: string, comment: string }} CleanReview */

export class ReviewDraftError extends Error {
  /** @param {string} message @param {number} status @param {string} code */
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** @param {unknown} list @returns {CleanReview[]} */
export function cleanReviewInput(list) {
  return (Array.isArray(list) ? list : [])
    .map((/** @type {any} client-sent JSON review */ review, index) => ({
      id: cleanText(review?.id || `pasted-${index + 1}`, 200),
      stars:
        /** @type {Readonly<Record<string, number | undefined>>} */ (STAR_WORDS)[review?.starRating] ||
        Math.min(5, Math.max(0, Number(review?.stars) || 0)),
      reviewer: cleanText(review?.reviewer || "", 80),
      comment: cleanText(review?.comment || "", 2000)
    }))
    .filter((review) => review.comment || review.stars)
    .slice(0, MAX_REVIEWS);
}

/** @param {string | null | undefined} business @param {CleanReview[]} reviews */
export function reviewReplyPrompt(business, reviews) {
  return [
    `You write replies from the owner of ${business || "a local business"} to its reviews.`,
    "Rules: 40 to 90 words each; thank the reviewer, mention one specific thing they said, and sound like a person, not a template.",
    "For 3 stars or fewer: apologise once without excuses, say what you will do, and invite them to get in touch directly. Never argue, never reveal private details, never offer money or anything in return for changing the review.",
    "Never invent facts about the business. Don't add links or keywords. Write in the language of the review.",
    'Return JSON {"replies":[{"id","reply"}]} with one reply per review id.',
    "",
    JSON.stringify(reviews.map(({ id, stars, comment }) => ({ id, stars, comment })))
  ].join("\n");
}

/** @param {Env} env
 * @param {{ ownerEmail: string, accessMode: unknown, business?: string | null, reviews: unknown, reportId?: string }} input
 * @param {{ fetcher?: ReviewFetcher, now?: number }} [options] */
export async function draftReviewReplies(
  env,
  { ownerEmail, accessMode, business, reviews, reportId = "" },
  { fetcher = safeFetch, now = Date.now() } = {}
) {
  if (!env?.AI_VISIBILITY_ANTHROPIC_API_KEY)
    throw new ReviewDraftError("AI review replies aren't switched on yet.", 503, "REVIEW_REPLIES_OFF");
  const list = cleanReviewInput(reviews);
  if (!list.length) throw new ReviewDraftError("Add at least one review to answer.", 400, "NO_REVIEWS");
  const plan = await paidPlanKey(env, ownerEmail, accessMode, { reportId });
  if (!plan)
    throw new ReviewDraftError(
      "AI review replies come with the Fix Pack and the Pro and Agency Workspace plans.",
      402,
      "PAID_FEATURE_LOCKED"
    );
  const allowance = await monthlyAllowance(env, ownerEmail, plan, now);
  if (!(await allowance.take(REVIEW_DRAFT_COST_USD)))
    throw new ReviewDraftError(
      "This month's AI and data allowance for your plan is used up. It resets on the 1st.",
      429,
      "ALLOWANCE_USED"
    );
  const model = cleanText(env.AI_VISIBILITY_ANTHROPIC_MODEL || "", 80) || "claude-opus-5-5";
  let payload;
  try {
    const response = await meteredAiFetch(env, "review-replies", fetcher, { charged: true })(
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
          max_tokens: 4000,
          output_config: { effort: "low", format: { type: "json_schema", schema: DRAFT_SCHEMA } },
          messages: [{ role: "user", content: reviewReplyPrompt(business, list) }]
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS)
      }
    );
    if (!response.ok) allowance.refund(REVIEW_DRAFT_COST_USD);
    payload = response.ok ? await response.json().catch(() => null) : null;
  } catch (error) {
    if (!vendorCallBilled(error)) allowance.refund(REVIEW_DRAFT_COST_USD);
    throw error;
  } finally {
    await recordSpend(env, ownerEmail, "anthropic-review-replies", allowance, now);
  }
  const text =
    (payload?.content || []).find((/** @type {any} vendor JSON */ block) => block.type === "text")?.text || "";
  const ids = new Set(list.map((review) => review.id));
  const replies = (parseJson(text, null)?.replies || [])
    .filter(
      (/** @type {any} model JSON */ row) => ids.has(row?.id) && typeof row.reply === "string" && row.reply.trim()
    )
    .map((/** @type {any} model JSON */ row) => ({ id: row.id, reply: cleanText(row.reply, 1500) }));
  if (!replies.length)
    throw new ReviewDraftError("The reply writer didn't return usable drafts. Try again.", 502, "DRAFT_FAILED");
  return replies;
}
