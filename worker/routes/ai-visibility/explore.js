import {
  AI_VISIBILITY_LIMITS,
  brandFromHost,
  analyzeAnswer,
  cleanSiteSettings,
  citationHost,
  hostMatches,
  engineKey,
  normalizeHost
} from "../../../shared/ai-visibility.js";
import { EXPLORE_DAILY_ANSWERS, exploreEstimate } from "../../../shared/ai-visibility-depth.js";
import {
  answerUnitCosts,
  askEngine,
  configuredEngines,
  recentAnswerCosts,
  engineFailureText
} from "../../lib/ai-answer-engines.js";
import { askMarket } from "../../../shared/ai-visibility-market.js";
import { siteMarket } from "../../lib/site-market.js";
import { dataAllowanceForOwner, monthlyAllowance, paidPlanKey, recordSpend } from "../../lib/spend-budget.js";
import { ResearchError, aiSearchVolumes, llmMentions, researchOn } from "../../lib/paid-research.js";
import {
  AI_VOLUME_MAX_KEYWORDS,
  LLM_MENTIONS_COST_USD,
  LLM_PLATFORMS,
  aiVolumeCostUsd,
  mentionMarket,
  mentionPlatform,
  mentionTarget,
  withAiVolumes
} from "../../../shared/ai-prompt-demand.js";
import { aiVisibilityPlan, siteFromRow } from "../../lib/ai-visibility.js";
import { json, jsonNoStore } from "../../lib/http.js";
import { signedIn, planLocked, siteIdFrom, NOT_TRACKED, ownedSite, readBody } from "./common.js";

const EXPLORE_PROMPT_LENGTH = 400;

/** @typedef {{ prompt?: unknown, engines?: unknown, host?: unknown, brand?: unknown, competitors?: unknown, country?: unknown }} ExploreBody */

/** @param {ExploreBody} input @param {ReturnType<typeof configuredEngines>} on */
function exploreInput(input, on) {
  const prompt = String(input.prompt || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, EXPLORE_PROMPT_LENGTH);
  const wanted =
    Array.isArray(input.engines) && input.engines.length
      ? input.engines.map((/** @type {unknown} */ value) => engineKey(value) || String(value))
      : on.map((e) => e.key);
  const engines = on.filter((engine) => wanted.includes(engine.key));
  const host = normalizeHost(input.host || "");
  const settings = cleanSiteSettings({
    host,
    brand: input.brand || (host ? brandFromHost(host) : ""),
    competitors: Array.isArray(input.competitors) ? input.competitors : []
  });
  const country = String(input.country || "")
    .trim()
    .toUpperCase();
  return { prompt, engines, unknown: wanted.filter((key) => !on.some((e) => e.key === key)), settings, host, country };
}

/** @param {Request} request @param {Env} env */
export async function exploreAiVisibility(request, env) {
  const { access, response } = await signedIn(request, env);
  if (response) return response;
  if (!(await aiVisibilityPlan(env, access)).included) return planLocked();
  const on = configuredEngines(env);
  if (!on.length) return json({ error: "AI answer engines aren't switched on yet.", code: "ENGINES_OFF" }, 503);
  const input = await readBody(request);
  const { prompt, engines, unknown, settings, host, country } = exploreInput(input, on);
  if (prompt.length < 3) return json({ error: "Send the question to ask as prompt.", field: "prompt" }, 400);
  if (country && !askMarket(country))
    return json({ error: "Send country as a two-letter code we cover, like GB or DE.", field: "country" }, 400);
  if (!engines.length)
    return json(
      { error: `None of those engines are on. On now: ${on.map((e) => e.key).join(", ")}.`, field: "engines" },
      400
    );
  const market = askMarket(country || (host ? await siteMarket(env, access.ownerEmail, host) : ""));
  const tier = await paidPlanKey(env, access.ownerEmail, access.accessMode);
  const cap = EXPLORE_DAILY_ANSWERS[/** @type {keyof typeof EXPLORE_DAILY_ANSWERS} */ (tier)] || 0;
  const day = new Date().toISOString().slice(0, 10);
  const used = Number(
    (
      await env.WAITLIST_DB.prepare(`SELECT answers FROM ai_visibility_explores WHERE owner_email = ? AND day = ?`)
        .bind(access.ownerEmail, day)
        .first()
    )?.answers || 0
  );
  const estimate = {
    ...exploreEstimate(
      engines.map((engine) => engine.key),
      answerUnitCosts(env, { measured: await recentAnswerCosts(env) })
    ),
    engines: engines.map((engine) => engine.key),
    askedFrom: market?.country || null,
    skipped: unknown,
    includedInPlan: true,
    dailyCap: cap,
    usedToday: used,
    leftToday: Math.max(0, cap - used)
  };
  if (input.confirm !== true)
    return jsonNoStore({
      ok: true,
      confirmRequired: true,
      estimate,
      message: `Asks ${estimate.answers} engine${estimate.answers === 1 ? "" : "s"} once each, about $${estimate.costUsd.toFixed(3)} of provider cost, included in the plan (${estimate.leftToday} of ${cap} answers left today). Send confirm: true to ask.`
    });
  const reserved = await env.WAITLIST_DB.prepare(
    `INSERT INTO ai_visibility_explores (owner_email, day, answers) VALUES (?, ?, ?) ON CONFLICT (owner_email, day)
      DO UPDATE SET answers = answers + excluded.answers WHERE answers + excluded.answers <= ?`
  )
    .bind(access.ownerEmail, day, engines.length, cap)
    .run();
  if (!reserved.meta?.changes)
    return json(
      {
        error: `That would pass today's ${cap} explore answers on this plan. ${Math.max(0, cap - used)} left; it resets at midnight UTC.`,
        code: "EXPLORE_CAP",
        estimate
      },
      429
    );
  const allowance = await monthlyAllowance(env, access.ownerEmail, tier);
  const billing = { owner: access.ownerEmail, plan: tier, allowance };
  const answers = await Promise.all(
    engines.map(async (engine) => {
      try {
        const answer = await askEngine(env, engine, prompt, undefined, { market, location: "", ...billing });
        const scored = settings.brand.name || host ? analyzeAnswer(answer, settings) : null;
        return {
          engine: engine.key,
          model: answer.model || engine.model,
          text: answer.text.slice(0, AI_VISIBILITY_LIMITS.answerExcerpt),
          citations: (answer.citations || []).slice(0, AI_VISIBILITY_LIMITS.citations),
          ...(answer.fanOut ? { fanOut: answer.fanOut } : {}),
          ...(answer.retrieved
            ? {
                retrieved: answer.retrieved.map(
                  (/** @type {NonNullable<Parameters<typeof citationHost>[0]>} */ page) =>
                    host ? { ...page, own: hostMatches(citationHost(page), host) } : page
                )
              }
            : {}),
          ...(answer.brands ? { brands: answer.brands } : {}),
          ...(scored
            ? {
                mentioned: scored.mentioned,
                cited: scored.cited,
                position: scored.position ?? null,
                competitors: (scored.competitors || []).filter((row) => row.mentioned).map((row) => row.name)
              }
            : {})
        };
      } catch (caught) {
        console.warn(
          "AI explore answer failed",
          engine.key,
          String(/** @type {{ message?: string }} */ (caught)?.message || "").slice(0, 300)
        );
        return { engine: engine.key, error: engineFailureText(caught) };
      }
    })
  );
  await recordSpend(env, access.ownerEmail, "explore-ai-answers", allowance);
  const failed = answers.filter((answer) => answer.error).length;
  if (failed)
    await env.WAITLIST_DB.prepare(
      `UPDATE ai_visibility_explores SET answers = MAX(0, answers - ?) WHERE owner_email = ? AND day = ?`
    )
      .bind(failed, access.ownerEmail, day)
      .run();
  const usedToday = used + engines.length - failed;
  return jsonNoStore({
    ok: true,
    prompt,
    estimate: { ...estimate, usedToday, leftToday: Math.max(0, cap - usedToday) },
    answers
  });
}

/** @param {unknown} error */
function demandFailure(error) {
  if (error instanceof ResearchError) return jsonNoStore({ error: error.message }, error.status);
  console.error("AI prompt data call failed", error);
  return jsonNoStore({ error: "The data provider didn't answer. Try again in a minute." }, 502);
}

const demandOff = () =>
  json({ error: "AI search volumes and mentions need the data provider to be set up.", code: "DATA_OFF" }, 503);

/** @param {unknown} value */
const cleanQuestion = (value) =>
  String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, EXPLORE_PROMPT_LENGTH);

/** @param {Request} request @param {Env} env */
export async function getAiPromptVolumes(request, env) {
  const { access, response } = await signedIn(request, env);
  if (response) return response;
  if (!(await aiVisibilityPlan(env, access)).included) return planLocked();
  if (!researchOn(env)) return demandOff();
  const row = await ownedSite(env, access, siteIdFrom(request));
  if (!row) return json({ error: NOT_TRACKED }, 404);
  const input = await readBody(request);
  const site = siteFromRow(row);
  const extra = Array.isArray(input.keywords) ? input.keywords.map(cleanQuestion) : [];
  const list = [
    ...new Set(
      [...site.prompts.map((/** @type {{ text?: string }} */ prompt) => cleanQuestion(prompt.text)), ...extra].filter(
        Boolean
      )
    )
  ];
  if (!list.length) return json({ error: "Track a question first, or send keywords.", field: "keywords" }, 400);
  if (list.length > AI_VOLUME_MAX_KEYWORDS)
    return json({ error: `Send at most ${AI_VOLUME_MAX_KEYWORDS} questions at once.`, field: "keywords" }, 400);
  const market = await siteMarket(env, row.owner_email, row.target_host);
  try {
    const result = await aiSearchVolumes(env, access, { keywords: list, market });
    return jsonNoStore({
      ok: true,
      market,
      costUsd: result.cached ? 0 : aiVolumeCostUsd(list.length),
      cached: result.cached,
      checkedAt: result.checkedAt,
      volumes: withAiVolumes(list, result.keywords).sort(
        (a, b) => (b.aiSearchVolume ?? -1) - (a.aiSearchVolume ?? -1) || a.prompt.localeCompare(b.prompt)
      )
    });
  } catch (error) {
    return demandFailure(error);
  }
}

/** @param {Request} request @param {Env} env */
export async function lookupAiMentions(request, env) {
  const { access, response } = await signedIn(request, env);
  if (response) return response;
  if (!(await aiVisibilityPlan(env, access)).included) return planLocked();
  if (!researchOn(env)) return demandOff();
  const input = await readBody(request);
  const target = mentionTarget(input.target);
  if (!target) return json({ error: "Send a domain like rival.com or a brand name as target.", field: "target" }, 400);
  const platform = mentionPlatform(input.platform);
  const country = String(input.country || "")
    .trim()
    .toUpperCase();
  if (country && !askMarket(country))
    return json({ error: "Send country as a two-letter code we cover, like GB or DE.", field: "country" }, 400);
  const host = normalizeHost(input.host || (target.kind === "domain" ? target.value : ""));
  const market = mentionMarket(
    platform,
    country || (host ? await siteMarket(env, access.ownerEmail, host) : "") || "US"
  );
  const allowance = await dataAllowanceForOwner(env, access.ownerEmail, access.accessMode);
  const estimate = {
    calls: 3,
    costUsd: LLM_MENTIONS_COST_USD,
    platform,
    platformLabel: LLM_PLATFORMS[platform],
    askedFrom: market,
    allowanceLeftUsd: Number.isFinite(allowance.leftUsd) ? allowance.leftUsd : null
  };
  if (input.confirm !== true)
    return jsonNoStore({
      ok: true,
      confirmRequired: true,
      estimate,
      message: `Looks up how ${LLM_PLATFORMS[platform]} mentions ${target.value} (${market}): about $${LLM_MENTIONS_COST_USD.toFixed(2)} from this month's data allowance, then free again for 7 days. Send confirm: true to look it up.`
    });
  try {
    const result = await llmMentions(env, access, { target, platform, market });
    return jsonNoStore({
      ok: true,
      estimate: { ...estimate, costUsd: result.cached ? 0 : estimate.costUsd },
      mentions: result
    });
  } catch (error) {
    return demandFailure(error);
  }
}
