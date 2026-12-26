import { vendorCallBilled } from "../../shared/spend-budget.js";
import { AD_COPY_SCHEMA, adCopyFacts, adCopyPrompt, adGroupsCsv, validAdGroups } from "../../shared/ad-copy.js";
import { cleanText } from "../../shared/text.js";
import { meteredAiFetch, monthlyAllowance, paidPlanKey, recordSpend } from "./spend-budget.js";
import { parseJson } from "./text.js";
import { safeFetch } from "../../shared/url-safety.js";

export const AD_COPY_COST_USD = 0.15;
const TIMEOUT_MS = 120_000;

export class AdCopyError extends Error {
  /** @param {string} message @param {number} status @param {string} code */
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** @param {Partial<Env> | null | undefined} env */
export const adCopyConfigured = (env) => Boolean(env?.AI_VISIBILITY_ANTHROPIC_API_KEY);

/** @param {Env} env
 * @param {{ ownerEmail: string, accessMode?: string, report: import("./serializers.js").SavedReport, landingUrl?: string, keywords?: string[] }} input
 * @param {{ fetcher?: typeof safeFetch, now?: number }} [options] */
export async function writeAdCopy(
  env,
  { ownerEmail, accessMode, report, landingUrl = "", keywords = [] },
  { fetcher = safeFetch, now = Date.now() } = {}
) {
  if (!adCopyConfigured(env)) throw new AdCopyError("AI ad writing isn't switched on yet.", 503, "AD_COPY_OFF");
  const plan = await paidPlanKey(env, ownerEmail, accessMode, { reportId: report?.id });
  if (!plan)
    throw new AdCopyError(
      "AI ad writing comes with the Fix Pack and the Pro and Agency Workspace plans.",
      402,
      "PAID_FEATURE_LOCKED"
    );
  const allowance = await monthlyAllowance(env, ownerEmail, plan, now);
  if (!(await allowance.take(AD_COPY_COST_USD)))
    throw new AdCopyError(
      "This month's AI and data allowance for your plan is used up. It resets on the 1st.",
      429,
      "ALLOWANCE_USED"
    );
  const facts = adCopyFacts(/** @type {import("../../shared/ad-copy.js").AdReport} */ (report), {
    landingUrl,
    keywords: /** @type {never[]} shared/ad-copy.js infers this from its empty default */ (
      keywords
        .map((keyword) => cleanText(keyword, 80))
        .filter(Boolean)
        .slice(0, 30)
    )
  });
  const model = cleanText(env.AI_VISIBILITY_ANTHROPIC_MODEL || "", 80) || "claude-opus-5-5";
  const fallbacks = /^claude-(opus-5|fable-5|sonnet-5-5)/.test(model);
  let payload;
  try {
    const response = await meteredAiFetch(env, "ad-copy", fetcher, { charged: true })(
      "https://api.anthropic.com/v1/messages",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": env.AI_VISIBILITY_ANTHROPIC_API_KEY,
          "anthropic-version": "2023-06-01",
          ...(fallbacks ? { "anthropic-beta": "server-side-fallback-2026-07-01" } : {})
        },
        body: JSON.stringify({
          model,
          max_tokens: 8000,
          output_config: { effort: "low", format: { type: "json_schema", schema: AD_COPY_SCHEMA } },
          ...(fallbacks ? { fallbacks: "default" } : {}),
          messages: [{ role: "user", content: adCopyPrompt(facts) }]
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS)
      }
    );
    if (!response.ok) allowance.refund(AD_COPY_COST_USD);
    payload = response.ok ? await response.json().catch(() => null) : null;
  } catch (error) {
    if (!vendorCallBilled(error)) allowance.refund(AD_COPY_COST_USD);
    throw error;
  } finally {
    await recordSpend(env, ownerEmail, "anthropic-ad-copy", allowance, now);
  }
  const text =
    (payload?.content || []).find((/** @type {{ type?: string, text?: string }} */ block) => block.type === "text")
      ?.text || "";
  const adGroups = validAdGroups(parseJson(text, null));
  if (!adGroups.length)
    throw new AdCopyError("The ad writer didn't return usable ads. Try again.", 502, "AD_COPY_FAILED");
  return { finalUrl: facts.url, adGroups, csv: adGroupsCsv(adGroups, facts.url) };
}
