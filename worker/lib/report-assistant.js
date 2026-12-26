import { ASSISTANT_SCHEMA, assistantAnswer, assistantPrompt } from "../../shared/report-assistant.js";
import { cleanText } from "../../shared/text.js";
import { AiFixError, aiFixesConfigured, callModel, refundIfPaused } from "./ai-page-fixes.js";
import { monthlyAllowance, paidPlanKey, recordSpend } from "./spend-budget.js";
import { safeFetch } from "../../shared/url-safety.js";

export const ASSISTANT_CALL_USD = 0.05;

/** @param {Env} env @param {{ ownerEmail: string, accessMode: unknown, report: { id?: string } & import("../../shared/report-assistant.js").AssistantReport, question: string, history?: { question: string, answer: string }[] }} input
 * @param {{ fetcher?: import("./ai-page-fixes.js").AiFetcher, now?: number }} [options] */
export async function askReport(
  env,
  { ownerEmail, accessMode, report, question, history = [] },
  { fetcher = safeFetch, now = Date.now() } = {}
) {
  if (!aiFixesConfigured(env)) throw new AiFixError("The report assistant isn't switched on yet.", 503, "AI_OFF");
  const plan = await paidPlanKey(env, ownerEmail, accessMode, { reportId: report?.id });
  if (!plan)
    throw new AiFixError(
      "The report assistant comes with the Fix Pack and the Pro and Agency Workspace plans.",
      402,
      "PAID_FEATURE_LOCKED"
    );
  const allowance = await monthlyAllowance(env, ownerEmail, plan, now);
  if (!(await allowance.take(ASSISTANT_CALL_USD)))
    throw new AiFixError(
      "This month's AI and data allowance for your plan is used up. It resets on the 1st.",
      429,
      "ALLOWANCE_USED"
    );
  const model = cleanText(env.AI_VISIBILITY_ANTHROPIC_MODEL || "", 80) || "claude-opus-5-5";
  let payload;
  try {
    payload = await callModel(env, fetcher, model, ASSISTANT_SCHEMA, [
      { type: "text", text: assistantPrompt(report, question, history) }
    ]).catch(refundIfPaused(allowance, ASSISTANT_CALL_USD));
  } finally {
    await recordSpend(env, ownerEmail, "anthropic-assistant", allowance, now);
  }
  const answer = assistantAnswer(payload, report);
  if (!answer) throw new AiFixError("The assistant didn't answer. Try again.", 502, "AI_NO_ANSWER");
  return answer;
}
