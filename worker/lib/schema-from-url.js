import {
  SCHEMA_FROM_URL_USD,
  SCHEMA_REMIX_SCHEMA,
  checkRemixedSchema,
  schemaRemixPrompt,
  sourceSchema
} from "../../shared/schema-from-url.js";
import { cleanText } from "../../shared/text.js";
import { AiFixError, aiFixesConfigured, callModel, refundIfPaused } from "./ai-page-fixes.js";
import { customerSiteRequest } from "./fix-connections.js";
import { monthlyAllowance, paidPlanKey, recordSpend } from "./spend-budget.js";
import { safeFetch } from "../../shared/url-safety.js";

/** @param {Env} env
 * @param {{ ownerEmail: string, accessMode: unknown, report: NonNullable<Parameters<typeof schemaRemixPrompt>[1]> & { id?: string }, pageUrl: string, sourceUrl: string }} input1 */
export async function schemaFromUrl(
  env,
  { ownerEmail, accessMode, report, pageUrl, sourceUrl },
  { fetcher = safeFetch, siteRequest = customerSiteRequest, now = Date.now() } = {}
) {
  if (!aiFixesConfigured(env)) throw new AiFixError("AI-written fixes aren't switched on yet.", 503, "AI_OFF");
  const plan = await paidPlanKey(env, ownerEmail, accessMode, { reportId: report?.id });
  if (!plan)
    throw new AiFixError(
      "This comes with the Fix Pack and the Pro and Agency Workspace plans.",
      402,
      "PAID_FEATURE_LOCKED"
    );
  let html;
  try {
    const response = await siteRequest(
      sourceUrl,
      { headers: { accept: "text/html", "user-agent": "SEOFixKitVerifier/1.0 (+https://seofixkit.com/bot)" } },
      { followRedirects: true }
    );
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    html = (await response.text()).slice(0, 3_000_000);
  } catch (error) {
    throw new AiFixError(
      `That page didn't load: ${cleanText(String(/** @type {Error} */ (error)?.message || error), 160)}`,
      422,
      "SOURCE_UNREADABLE"
    );
  }
  const source = sourceSchema(html);
  if (!source) throw new AiFixError("That page has no JSON-LD or microdata to start from.", 422, "SOURCE_NO_SCHEMA");
  const allowance = await monthlyAllowance(env, ownerEmail, plan, now);
  if (!(await allowance.take(SCHEMA_FROM_URL_USD)))
    throw new AiFixError(
      "This month's AI and data allowance for your plan is used up. It resets on the 1st.",
      429,
      "ALLOWANCE_USED"
    );
  const model = cleanText(env.AI_VISIBILITY_ANTHROPIC_MODEL || "", 80) || "claude-opus-5-5";
  let payload;
  try {
    payload = await callModel(env, fetcher, model, SCHEMA_REMIX_SCHEMA, [
      { type: "text", text: schemaRemixPrompt(source.template, report, pageUrl) }
    ]).catch(refundIfPaused(allowance, SCHEMA_FROM_URL_USD));
  } finally {
    await recordSpend(env, ownerEmail, "anthropic-schema-from-url", allowance, now);
  }
  const checked = checkRemixedSchema(payload, { pageUrl, sourceUrl });
  if (!checked.ok)
    throw new AiFixError(
      /** @type {string} checkRemixedSchema sets error on each result that is not ok */ (checked.error),
      422,
      "SCHEMA_REJECTED"
    );
  return { ...checked, types: source.types };
}
