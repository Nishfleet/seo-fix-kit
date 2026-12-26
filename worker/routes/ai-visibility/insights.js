import { AI_VISIBILITY_LIMITS } from "../../../shared/ai-visibility.js";
import { DEPTH_LIMITS, promptIdeas, brandCategory, brandedPromptIdeas } from "../../../shared/ai-visibility-depth.js";
import { registrableDomain } from "../../../shared/link-graph.js";
import { unpackFeatures } from "../../../shared/serp-features.js";
import { latestByKeyword, topicClusters } from "../../../shared/serp-insights.js";
import { topicComparison } from "../../../shared/ai-visibility-topics.js";
import { PAID_POST_ESTIMATE_USD, TIME_COST_USD } from "../../../shared/cited-source-value.js";
import { consensusCheck, extractClaims } from "../../../shared/ai-consensus.js";
import { cachedMentions } from "../../lib/link-outreach.js";
import { readSerpSnapshots, readTags } from "../../lib/serp-snapshots.js";
import { paidPlanKey } from "../../lib/spend-budget.js";
import { runSamples, siteFromRow } from "../../lib/ai-visibility.js";
import { listFollowUps, trackFollowUp } from "../../lib/ai-follow-ups.js";
import { autoTrackLimit } from "../../../shared/ai-follow-ups.js";
import { json, jsonNoStore } from "../../lib/http.js";
import { latestSavedReportForDelta } from "../../lib/report-data.js";
import { parseJson } from "../../lib/text.js";
import { TREND_RUNS, TOPIC_DAYS, siteAccess, latestReport, recentRuns, readBody } from "./common.js";
import { siteView } from "./sites.js";

/** @typedef {{ seed?: string, questions?: { query: string }[] }} FanOutPage A stored report fan-out page */
/** @typedef {{ query?: string, normalizedQuery?: string, impressions?: number | string }} RankEntry */
/** @typedef {{ status: string, finishedAt: string | null, summary: { sentiment?: unknown, objections?: unknown[], aspects?: unknown, citedSources?: unknown[] } | null }} DoneRun A run as recentRuns returns it */

/** @param {Env} env @param {string} ownerEmail @param {string} host */
async function peopleAlsoAsk(env, ownerEmail, host) {
  const domain = registrableDomain(host);
  if (!domain) return [];
  const rows = /** @type {{ results?: { keyword: string, features_json: string }[] }} */ (
    await env.WAITLIST_DB.prepare(
      `SELECT keyword, features_json FROM serp_snapshots WHERE owner_email = ? AND site_domain = ? AND features_json IS
      NOT NULL ORDER BY checked_at DESC LIMIT 300`
    )
      .bind(ownerEmail, domain)
      .all()
      .catch(() => ({ results: [] }))
  );
  const seen = new Set();
  return (rows.results || []).flatMap((row) => {
    if (seen.has(row.keyword)) return [];
    seen.add(row.keyword);
    return (unpackFeatures(row.features_json)?.questions || []).map((question) => ({
      text: question.q,
      keyword: row.keyword
    }));
  });
}

/** @param {Request} request @param {Env} env */
export async function getAiVisibilityIdeas(request, env) {
  const { access, row, response } = await siteAccess(request, env);
  if (response) return response;
  const site = siteFromRow(row);
  const report = await latestReport(env, access, site.host);
  const fanOutRow = report?.id
    ? await env.WAITLIST_DB.prepare(
        `SELECT result_json FROM report_fan_outs WHERE report_id = ? AND owner_email = ? AND status = 'ready' LIMIT 1`
      )
        .bind(report.id, access.ownerEmail)
        .first()
    : null;
  const asked = await env.WAITLIST_DB.prepare(
    `SELECT prompt, analysis_json FROM ai_visibility_samples WHERE site_id = ? AND analysis_json LIKE '%"fanOut"%'
      ORDER BY created_at DESC LIMIT 200`
  )
    .bind(row.id)
    .all()
    .catch(() => ({ results: [] }));
  const searched = (asked.results || []).flatMap((sample) =>
    (parseJson(sample.analysis_json, {})?.fanOut || []).map((/** @type {string} */ query) => ({
      query,
      seed: sample.prompt
    }))
  );
  const fanOut = searched.length
    ? searched
    : (parseJson(fanOutRow?.result_json, null)?.pages || []).flatMap((/** @type {FanOutPage} */ page) =>
        (page.questions || []).map((/** @type {{ query: string }} */ question) => ({
          query: question.query,
          seed: page.seed
        }))
      );
  const run = await env.WAITLIST_DB.prepare(
    `SELECT summary_json FROM ai_visibility_runs WHERE site_id = ? AND kind = 'full' AND status = 'done'
      AND summary_json IS NOT NULL ORDER BY started_at DESC LIMIT 1`
  )
    .bind(row.id)
    .first()
    .catch(() => null);
  const summary = parseJson(run?.summary_json, null) || {};
  const ideas = promptIdeas({
    tracked: site.prompts.map((/** @type {{ text: string }} */ prompt) => prompt.text),
    brandNames: [site.brand.name, ...site.brand.aliases, site.host],
    searchQueries: (report?.keywordRankAudit?.rows || []).map((/** @type {RankEntry} */ entry) => ({
      query: entry.query || entry.normalizedQuery || "",
      impressions: Number(entry.impressions || 0)
    })),
    fanOut,
    peopleAlsoAsk: await peopleAlsoAsk(env, access.ownerEmail, site.host),
    forumThreads: summary.forumThreads || []
  });
  const tracked = site.prompts.map((/** @type {{ text: string }} */ prompt) => prompt.text);
  const branded = brandedPromptIdeas({
    brandNames: [site.brand.name, ...site.brand.aliases].filter(Boolean),
    tracked,
    objections: summary.objections || [],
    aspects: summary.aspects || null,
    category: brandCategory({ local: site.local, tracked }),
    pages: Array.isArray(report?.pageSummaries) ? report.pageSummaries : []
  });
  return jsonNoStore({
    ok: true,
    ideas,
    branded,
    room: Math.max(0, AI_VISIBILITY_LIMITS.prompts - site.prompts.length),
    limit: DEPTH_LIMITS.ideas
  });
}

/** @param {Request} request @param {Env} env */
export async function getAiFollowUps(request, env) {
  const { access, row, response } = await siteAccess(request, env);
  if (response) return response;
  const { questions, room } = await listFollowUps(env, row);
  const tier = await paidPlanKey(env, access.ownerEmail, access.accessMode);
  return jsonNoStore({
    ok: true,
    questions,
    room,
    limit: AI_VISIBILITY_LIMITS.prompts,
    autoTrack: Boolean(Number(row.follow_up_auto)),
    autoTrackLimit: autoTrackLimit(tier)
  });
}

/** @param {Request} request @param {Env} env */
export async function trackAiFollowUp(request, env) {
  const { row, response } = await siteAccess(request, env);
  if (response) return response;
  const input = await readBody(request);
  const question = typeof input.question === "string" ? input.question : "";
  if (!question.trim()) return json({ error: "Send the question to track.", field: "question" }, 400);
  const { status, ...result } = await trackFollowUp(env, row, question);
  return result.ok ? jsonNoStore(result) : json({ ...result, field: "question" }, status);
}

/** @param {Request} request @param {Env} env */
export async function getAiVisibilityTopics(request, env) {
  const { access, row, response } = await siteAccess(request, env);
  if (response) return response;
  const domain = registrableDomain(row.target_host);
  const [history, tagRows, run, report] = await Promise.all([
    readSerpSnapshots(env, access.ownerEmail, domain, { days: TOPIC_DAYS }),
    readTags(env, access.ownerEmail, domain),
    env.WAITLIST_DB.prepare(
      `SELECT summary_json, finished_at FROM ai_visibility_runs WHERE site_id = ? AND kind = 'full' AND status = 'done'
        AND summary_json IS NOT NULL ORDER BY started_at DESC LIMIT 1`
    )
      .bind(row.id)
      .first(),
    latestSavedReportForDelta(env, access, row.target_host, new Date().toISOString()).catch(() => null)
  ]);
  const latest = latestByKeyword(history);
  const volumes = report?.keywordVolumes?.keywords || [];
  const comparison = topicComparison({
    latest,
    tagRows,
    clusters: tagRows.length ? [] : topicClusters(latest, { volumes }),
    prompts: parseJson(run?.summary_json, null)?.prompts || [],
    domain
  });
  return jsonNoStore({
    ok: true,
    ranked: latest.length > 0,
    checked: Boolean(run),
    checkedAt: run?.finished_at || null,
    ...comparison
  });
}

const CONSENSUS_BACKLINKS = 500;

/** @param {Request} request @param {Env} env */
export async function getAiVisibilityConsensus(request, env) {
  const { access, row, response } = await siteAccess(request, env);
  if (response) return response;
  const site = siteFromRow(row);
  const [run, report, links] = await Promise.all([
    /** @type {Promise<{ id: string, finished_at: string | null } | null>} */ (
      env.WAITLIST_DB.prepare(
        `SELECT id, finished_at FROM ai_visibility_runs WHERE site_id = ? AND kind = 'full' AND status = 'done'
        ORDER BY started_at DESC LIMIT 1`
      )
        .bind(row.id)
        .first()
    ),
    latestReport(env, access, row.target_host).catch(() => null),
    env.WAITLIST_DB.prepare(
      `SELECT source_url, source_host, anchor_text FROM backlink_edges WHERE owner_email = ? AND target_host IN (?, ?)
        ORDER BY updated_at DESC LIMIT ?`
    )
      .bind(access.ownerEmail, row.target_host, `www.${row.target_host}`, CONSENSUS_BACKLINKS)
      .all()
      .catch(() => ({ results: [] }))
  ]);
  const claims = report ? extractClaims(report, site) : [];
  const [samples, mentions] = await Promise.all([
    run ? runSamples(env, run.id) : [],
    report ? cachedMentions(env, report, [site.brand.name]).catch(() => []) : []
  ]);
  return jsonNoStore({
    ok: true,
    site: { id: site.id, host: site.host, brand: site.brand.name },
    hasReport: Boolean(report),
    checkedAt: run?.finished_at || null,
    ...consensusCheck({
      claims,
      samples,
      mentions,
      backlinks: links.results || [],
      host: site.host,
      brand: site.brand,
      competitors: site.competitors
    })
  });
}

/** @param {Request} request @param {Env} env */
export async function getAiVisibilitySentiment(request, env) {
  const { row, response } = await siteAccess(request, env);
  if (response) return response;
  const [latest] = (await recentRuns(env, row.id, TREND_RUNS)).filter(
    (/** @type {DoneRun} */ run) => run.status === "done"
  );
  const summary = latest?.summary;
  const site = siteFromRow(row);
  return jsonNoStore({
    ok: true,
    site: { id: site.id, host: site.host, brand: site.brand.name },
    checkedAt: latest?.finishedAt || null,
    sentiment: summary?.sentiment || null,
    objections: summary?.objections || [],
    aspects: summary?.aspects || null
  });
}

/** @param {Request} request @param {Env} env */
export async function getAiVisibilityCitedSources(request, env) {
  const { row, response } = await siteAccess(request, env);
  if (response) return response;
  const [latest] = (await recentRuns(env, row.id, TREND_RUNS)).filter(
    (/** @type {DoneRun} */ run) => run.status === "done"
  );
  const site = siteFromRow(row);
  return jsonNoStore({
    ok: true,
    site: { id: site.id, host: site.host, brand: site.brand.name },
    checkedAt: latest?.finishedAt || null,
    sources: latest?.summary?.citedSources || [],
    method: {
      ranking: "Cheapest per citation first; free placements first, then by citations.",
      valueScore: `Citations per $100. Free placements count as $${TIME_COST_USD} of your time.`,
      paidEstimate: `A site that sells posts but shows no price is assumed to charge $${PAID_POST_ESTIMATE_USD}.`
    }
  });
}

/** @param {Request} request @param {Env} env */
export async function getAiVisibilityTrend(request, env) {
  const { row, response } = await siteAccess(request, env);
  if (response) return response;
  const view = await siteView(env, row);
  const summary = view.latest?.summary;
  return jsonNoStore({
    ok: true,
    site: { id: view.id, host: view.host, brand: view.brand.name },
    latest: summary
      ? {
          checkedAt: view.latest?.finishedAt,
          mentionRate: summary.mentionRate,
          citationRate: summary.citationRate,
          share: summary.shareOfVoice?.find((/** @type {{ isBrand?: boolean }} */ entry) => entry.isBrand)?.share ?? 0,
          averagePosition: summary.averagePosition ?? null,
          lostCitations: summary.lostCitations || [],
          forumThreads: summary.forumThreads || [],
          chatgptVerdicts: summary.chatgptVerdicts || null
        }
      : null,
    trend: view.trend,
    daily: view.daily
  });
}
