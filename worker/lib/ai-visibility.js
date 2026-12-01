import {
  AI_VISIBILITY_LIMITS,
  aiVisibilityRecommendations,
  analyzeAnswer,
  summarizeRun
} from "../../shared/ai-visibility.js";
import { cleanText } from "../../shared/text.js";
import { askEngine, configuredEngines } from "./ai-answer-engines.js";
import { runBounded } from "./bounded.js";
import { parseJson } from "./text.js";

export const AI_VISIBILITY_OFFERS = Object.freeze({ proof_monitoring: 3, agency_workspace: 25 });
const FOUNDER_SITE_LIMIT = 25;
const STARTS_PER_TICK = 10;
const CLAIM_SIZE = 8;
const SAMPLES_PER_TICK = 64;
const SAMPLE_CONCURRENCY = 6;
const LOST_CLAIM_MINUTES = 30;
const SAMPLE_RETENTION_DAYS = 180;
const DAY_MS = 86_400_000;
const SAMPLE_WINDOW_MS = 180_000;

const OFFER_LIST = Object.keys(AI_VISIBILITY_OFFERS)
  .map((key) => `'${key}'`)
  .join(", ");

const PLAN_SQL = (site) => `(${site}.access_mode = 'founder-override' OR EXISTS (
  SELECT 1 FROM offer_entitlements e
  WHERE e.owner_email = ${site}.owner_email AND e.offer_key IN (${OFFER_LIST})
    AND e.status = 'active' AND e.revoked_at IS NULL))`;

export async function aiVisibilityPlan(env, access) {
  if (access?.accessMode === "founder-override") return { included: true, siteLimit: FOUNDER_SITE_LIMIT };
  if (!env.WAITLIST_DB || !access?.ownerEmail) return { included: false, siteLimit: 0 };
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT offer_key FROM offer_entitlements
     WHERE owner_email = ? AND offer_key IN (${OFFER_LIST}) AND status = 'active' AND revoked_at IS NULL`
  )
    .bind(access.ownerEmail)
    .all();
  const siteLimit = Math.max(0, ...(rows.results || []).map((row) => AI_VISIBILITY_OFFERS[row.offer_key] || 0));
  return { included: siteLimit > 0, siteLimit };
}

/** @param {Record<string, any>} row */
export function siteFromRow(row) {
  const brand = parseJson(row.brand_json, {});
  return {
    id: row.id,
    host: row.target_host,
    brand: { name: brand.name || "", aliases: brand.aliases || [], host: row.target_host },
    competitors: parseJson(row.competitors_json, []),
    prompts: parseJson(row.prompts_json, []),
    status: row.status,
    cadenceDays: row.cadence_days,
    nextRunAt: row.next_run_at,
    lastRunId: row.last_run_id || null,
    createdAt: row.created_at
  };
}

function addDays(iso, days) {
  return new Date(Date.parse(iso) + days * DAY_MS).toISOString();
}

async function startDueRuns(env, engines, now, newId) {
  const db = env.WAITLIST_DB;
  const due = await db
    .prepare(
      `SELECT * FROM ai_visibility_sites s
       WHERE s.status = 'active' AND s.next_run_at <= ? AND ${PLAN_SQL("s")}
         AND NOT EXISTS (SELECT 1 FROM ai_visibility_runs r WHERE r.site_id = s.id AND r.status = 'running')
       ORDER BY s.next_run_at ASC
       LIMIT ?`
    )
    .bind(now, STARTS_PER_TICK)
    .all();
  let started = 0;
  for (const row of due.results || []) {
    const site = siteFromRow(row);
    const prompts = site.prompts.map((prompt) => prompt.text).filter(Boolean);
    const next = addDays(now, Math.max(1, Number(row.cadence_days) || 7));
    const id = newId();
    const moved = await db
      .prepare(
        `UPDATE ai_visibility_sites SET next_run_at = ?, last_run_id = ?, updated_at = ?
         WHERE id = ? AND next_run_at = ? AND status = 'active'`
      )
      .bind(next, prompts.length ? id : row.last_run_id, now, row.id, row.next_run_at)
      .run();
    if (!moved.meta?.changes || !prompts.length) continue;
    const plan = { prompts, engines, brand: site.brand, competitors: site.competitors };
    await db
      .prepare(
        `INSERT INTO ai_visibility_runs (id, site_id, owner_email, status, plan_json, total, cursor, started_at)
         VALUES (?, ?, ?, 'running', ?, ?, 0, ?)`
      )
      .bind(id, row.id, row.owner_email, JSON.stringify(plan), prompts.length * engines.length, now)
      .run();
    started += 1;
  }
  return started;
}

export function planItem(plan, index) {
  const width = plan.engines.length;
  return { prompt: plan.prompts[Math.floor(index / width)], engine: plan.engines[index % width] };
}

async function sampleOne(env, run, plan, index, fetcher, now) {
  const { prompt, engine } = planItem(plan, index);
  let answer = null;
  let error = null;
  try {
    answer = await askEngine(env, engine, prompt, fetcher);
  } catch (caught) {
    error = cleanText(
      caught?.name === "TimeoutError"
        ? "The engine did not answer within 60 seconds."
        : caught?.message || "The engine call failed.",
      200
    );
  }
  const scored = answer ? analyzeAnswer(answer, plan) : null;
  await env.WAITLIST_DB.prepare(
    `INSERT OR IGNORE INTO ai_visibility_samples
       (run_id, item_index, site_id, provider, model, prompt, answer_excerpt, citations_json,
        mentioned, cited, position, competitors_json, cited_hosts_json, error, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      run.id,
      index,
      run.site_id,
      engine.key,
      engine.model,
      prompt,
      answer ? answer.text.slice(0, AI_VISIBILITY_LIMITS.answerExcerpt) : "",
      JSON.stringify(answer?.citations || []),
      scored?.mentioned ? 1 : 0,
      scored?.cited ? 1 : 0,
      scored?.position ?? null,
      JSON.stringify(scored?.competitors || []),
      JSON.stringify(scored?.citedHosts || []),
      error,
      now
    )
    .run();
  return error ? "error" : "ok";
}

async function sampleRuns(env, fetcher, now, clock) {
  const db = env.WAITLIST_DB;
  const stopAt = clock() + SAMPLE_WINDOW_MS;
  let budget = SAMPLES_PER_TICK;
  let sampled = 0;
  while (budget > 0 && clock() < stopAt) {
    const runs = await db
      .prepare(
        `SELECT r.* FROM ai_visibility_runs r JOIN ai_visibility_sites s ON s.id = r.site_id
         WHERE r.status = 'running' AND r.cursor < r.total AND ${PLAN_SQL("s")}
         ORDER BY r.started_at ASC LIMIT 4`
      )
      .all();
    const claims = [];
    for (const run of runs.results || []) {
      if (budget <= 0) break;
      const take = Math.min(CLAIM_SIZE, budget, run.total - run.cursor);
      const claimed = await db
        .prepare(
          `UPDATE ai_visibility_runs SET cursor = ?, claimed_at = ? WHERE id = ? AND cursor = ? AND status = 'running'`
        )
        .bind(run.cursor + take, now, run.id, run.cursor)
        .run();
      if (!claimed.meta?.changes) continue;
      budget -= take;
      const plan = parseJson(run.plan_json, null);
      for (let index = run.cursor; index < run.cursor + take; index += 1) claims.push({ run, plan, index });
    }
    if (!claims.length) break;
    await runBounded(claims, SAMPLE_CONCURRENCY, (claim) =>
      sampleOne(env, claim.run, claim.plan, claim.index, fetcher, now)
    );
    sampled += claims.length;
  }
  return sampled;
}

async function finishRuns(env, now) {
  const db = env.WAITLIST_DB;
  const lostBefore = new Date(Date.parse(now) - LOST_CLAIM_MINUTES * 60_000).toISOString();
  const ready = await db
    .prepare(
      `SELECT r.*, (SELECT COUNT(*) FROM ai_visibility_samples x WHERE x.run_id = r.id) AS answered
       FROM ai_visibility_runs r
       WHERE r.status = 'running' AND r.cursor >= r.total
       LIMIT 20`
    )
    .all();
  let finished = 0;
  for (const run of ready.results || []) {
    if (Number(run.answered) < run.total && !(run.claimed_at && run.claimed_at <= lostBefore)) continue;
    const plan = parseJson(run.plan_json, {});
    const samples = await runSamples(env, run.id);
    const summary = summarizeRun(samples, plan);
    summary.errors += Math.max(0, run.total - samples.length);
    summary.engines = (plan.engines || []).map((engine) => engine.key);
    summary.recommendations = aiVisibilityRecommendations(summary, plan);
    const done = await db
      .prepare(
        `UPDATE ai_visibility_runs SET status = 'done', summary_json = ?, finished_at = ? WHERE id = ? AND status = 'running'`
      )
      .bind(JSON.stringify(summary), now, run.id)
      .run();
    if (done.meta?.changes) finished += 1;
  }
  return finished;
}

/** @param {Env} env @param {string} runId */
export async function runSamples(env, runId) {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM ai_visibility_samples WHERE run_id = ? ORDER BY item_index ASC`
  )
    .bind(runId)
    .all();
  return (rows.results || []).map(sampleFromRow);
}

export function sampleFromRow(row) {
  return {
    index: row.item_index,
    provider: row.provider,
    model: row.model,
    prompt: row.prompt,
    error: row.error || null,
    mentioned: Boolean(row.mentioned),
    cited: Boolean(row.cited),
    position: row.position ?? null,
    competitors: parseJson(row.competitors_json, []),
    citedHosts: parseJson(row.cited_hosts_json, []),
    citations: parseJson(row.citations_json, []),
    excerpt: row.answer_excerpt || ""
  };
}

export async function runAiVisibility(
  env,
  { fetcher, now = new Date().toISOString(), newId = () => crypto.randomUUID(), clock = Date.now } = {}
) {
  const engines = configuredEngines(env);
  if (!engines.length || !env.WAITLIST_DB) return { started: 0, sampled: 0, finished: 0 };
  const started = await startDueRuns(env, engines, now, newId);
  const sampled = await sampleRuns(env, fetcher, now, clock);
  const finished = await finishRuns(env, now);
  await env.WAITLIST_DB.prepare(`DELETE FROM ai_visibility_samples WHERE created_at < ?`)
    .bind(addDays(now, -SAMPLE_RETENTION_DAYS))
    .run();
  await env.WAITLIST_DB.prepare(
    `DELETE FROM ai_visibility_runs
     WHERE started_at < ? AND NOT EXISTS (SELECT 1 FROM ai_visibility_sites s WHERE s.id = ai_visibility_runs.site_id)`
  )
    .bind(addDays(now, -1))
    .run();
  return { started, sampled, finished };
}
