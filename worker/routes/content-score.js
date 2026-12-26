import { siteMarket } from "../lib/site-market.js";
import { BRIEF_OVERRIDE_FIELDS, customiseBrief, pickOverrides } from "../../shared/brief-overrides.js";
import { draftAltChecks } from "../../shared/draft-alt-checks.js";
import { readTextLimited } from "../../shared/audit-engine.js";
import { AI_FIX_LIMITS, titlePixels } from "../../shared/ai-page-fixes.js";
import {
  CONTENT_SCORE_MAX_COMPETITORS,
  buildContentBenchmark,
  buildContentScore,
  extractContentFacts,
  keywordPlacement,
  scoreDraft
} from "../../shared/content-score.js";
import { KEYWORD_MARKETS } from "../../shared/keyword-volume.js";
import { registrableDomain } from "../../shared/link-graph.js";
import { fetchPublicUrl, publicUrlStatus, resolvesToPrivateAddress, safeFetch } from "../../shared/url-safety.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { MCP_TOOL_HEADER } from "../lib/product-events.js";
import { PLAN_REQUIRED_MESSAGE, hasFullReportAccess } from "../lib/plan-access.js";
import { json, jsonNoStore } from "../lib/http.js";
import { BudgetSpentError, googleSerp, serpProvider, storedOverviewText } from "../lib/rank-tracking.js";
import { ownerReportRow, reportJsonForRow } from "../lib/report-data.js";
import { keywordMetrics, researchOn } from "../lib/paid-research.js";
import { parseJson } from "../lib/text.js";
import { buildBriefPlan, secondaryCandidates } from "../../shared/content-brief.js";
import { monthlyAllowance, paidPlanKey, recordSpend } from "../lib/spend-budget.js";
import {
  apiBriefEntry,
  briefIdFor,
  carryBriefDraft,
  cleanBriefId,
  cleanDraftClient,
  cleanKeyword,
  contentBriefKey,
  putJson,
  readBriefDraft,
  readDraftHistory,
  readDraftVersion,
  findBriefEntry,
  readBriefIndex,
  readJson,
  removeBrief,
  saveBriefDraft,
  saveBriefOverrides,
  setBriefStatus,
  upsertBriefEntry
} from "../lib/content-briefs.js";

/** @typedef {{ keyword?: unknown, competitorUrls?: unknown, country?: unknown, market?: unknown, refresh?: unknown, plannedId?: unknown, replaces?: unknown, pageUrl?: string }} BriefInput What a brief is asked for with */

/** @typedef {Extract<Awaited<ReturnType<typeof betaAccessStatus>>, { ok: true }>} SignedInAccess */
/** @typedef {import("../lib/content-briefs.js").BriefDraft} BriefDraft */
/** @typedef {Awaited<ReturnType<typeof pageFacts>> & { failed?: string }} PageResult A fetched page, or the address that could not be read and why */
/** @typedef {{ now?: number, fetcher?: Parameters<typeof fetchPublicUrl>[0], vendorFetcher?: typeof fetch, privateAddressResolver?: typeof resolvesToPrivateAddress }} ScoreOptions */
/** @typedef {NonNullable<ReturnType<typeof buildContentBenchmark>>} Benchmark */
/** @typedef {{ id: string, keyword: string, market: string, site: string | null, source?: string, checkedAt: string, cached?: boolean, benchmark: Benchmark, plan?: unknown, unreadable?: unknown[], overrides?: Record<string, unknown> }} Brief A brief as saved in R2 */
/** @typedef {{ title?: unknown, html?: unknown, text?: unknown, body?: unknown, url?: unknown, client?: string }} DraftInput */

const PAGE_BYTES = 1_000_000;
const FETCH_TIMEOUT_MS = 12_000;
const KEEP = 20;

export const contentScoresKey = (/** @type {string} */ reportId) => `content-scores/${reportId}.json`;

const reportIdFrom = (/** @type {Request} */ request) => {
  const match = new URL(request.url).pathname.match(/^\/api\/reports\/([^/]+)\/content-score$/);
  return match ? decodeURIComponent(match[1]) : "";
};

async function load(/** @type {Request} */ request, /** @type {Env} */ env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { response: betaAccessResponse(access) };
  const reportId = reportIdFrom(request);
  const row = await ownerReportRow(env, reportId, access);
  if (!row?.target_host) return { response: json({ error: "Report not found." }, 404) };
  return { access, row, reportId, host: row.target_host.toLowerCase() };
}

async function stored(/** @type {Env} */ env, /** @type {string} */ reportId) {
  const object = await env.REPORTS?.get(contentScoresKey(reportId));
  const body = object ? await object.json().catch(() => null) : null;
  return Array.isArray(body?.scores) ? body.scores : [];
}

export async function getContentScores(/** @type {Request} */ request, /** @type {Env} */ env) {
  const loaded = await load(request, env);
  if (loaded.response) return loaded.response;
  return jsonNoStore({
    ok: true,
    scores: await stored(env, loaded.reportId),
    serpAvailable: Boolean(serpProvider(env))
  });
}

/** @param {string} url
 * @param {Parameters<typeof fetchPublicUrl>[0]} fetcher */
export async function pageFacts(url, fetcher, privateAddressResolver = resolvesToPrivateAddress) {
  const { response, finalUrl } = await fetchPublicUrl(
    fetcher,
    url,
    {
      headers: { "user-agent": "SEOFixKit/1.0 (+https://seofixkit.com/bot)", accept: "text/html" },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
    },
    { privateAddressResolver }
  );
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const { text } = await readTextLimited(response, PAGE_BYTES);
  return /** @type {ReturnType<typeof extractContentFacts> & { failed?: undefined }} @description callers add failed to unread pages */ (
    extractContentFacts(text, finalUrl)
  );
}

function cleanUrls(/** @type {unknown} */ values, /** @type {string} */ pageUrl) {
  const seen = new Set([pageUrl]);
  const urls = [];
  for (const value of Array.isArray(values) ? values : String(values || "").split(/\s+/)) {
    const status = publicUrlStatus(String(value || "").trim());
    if (!status.ok || seen.has(status.url)) continue;
    seen.add(status.url);
    urls.push(status.url);
  }
  return urls.slice(0, CONTENT_SCORE_MAX_COMPETITORS);
}

/** @param {Env} env
 * @param {{ ownerEmail: string, accessMode: string, keyword: string, market: string, ownDomain?: string, scope?: Parameters<typeof paidPlanKey>[3] }} search
 * @param {{ now?: number, vendorFetcher?: typeof fetch }} options */
export async function competitorsFromSerp(env, { ownerEmail, accessMode, keyword, market, ownDomain, scope }, options) {
  const plan = await paidPlanKey(env, ownerEmail, accessMode, scope);
  if (!plan || !serpProvider(env)) return { urls: [], note: "no-serp" };
  const allowance = await monthlyAllowance(env, ownerEmail, plan, options.now);
  try {
    const serp = await googleSerp(env, keyword, market, options.vendorFetcher || safeFetch, options.now, allowance);
    return {
      urls: serp.organic
        .filter((row) => !ownDomain || row.domain !== ownDomain)
        .map((row) => row.url)
        .slice(0, CONTENT_SCORE_MAX_COMPETITORS),
      overview: serp.aiOverview?.shown ? String(serp.aiOverview.fullText || serp.aiOverview.text || "") : "",
      questions: (serp.features?.questions || []).map((row) => row.q).filter(Boolean),
      note: serp.cached ? "serp-cached" : "serp"
    };
  } catch (error) {
    if (error instanceof BudgetSpentError) return { urls: [], note: "budget" };
    return { urls: [], note: "serp-failed" };
  } finally {
    await recordSpend(env, ownerEmail, `${serpProvider(env)}-content-score`, allowance, options.now);
  }
}

const competitorError = (/** @type {string} */ note) =>
  note === "budget"
    ? "This month's search data allowance is used up. Paste the URLs of the pages that outrank you instead."
    : "Paste the URLs of up to 5 pages that outrank you for this search.";

export async function scoreContent(
  /** @type {Request} */ request,
  /** @type {Env} */ env,
  /** @type {ScoreOptions} */ options = {}
) {
  const loaded = await load(request, env);
  if (loaded.response) return loaded.response;
  const body = await request.json().catch(() => ({}));
  const keyword = String(body?.keyword || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  const page = publicUrlStatus(String(body?.pageUrl || "").trim());
  if (!keyword) return jsonNoStore({ error: "Enter the search term this page should rank for." }, 400);
  if (!page.ok || registrableDomain(page.url) !== registrableDomain(`https://${loaded.host}/`))
    return jsonNoStore({ error: `Enter a page on ${loaded.host}.` }, 400);
  let urls = cleanUrls(body?.competitorUrls, page.url);
  /** @type {string} */
  let source = "pasted";
  const market = await siteMarket(env, loaded.row.owner_email || loaded.access.ownerEmail, loaded.host);
  let overview = "";
  if (!urls.length) {
    const found = await competitorsFromSerp(
      env,
      {
        ownerEmail: loaded.row.owner_email || loaded.access.ownerEmail,
        accessMode: loaded.access.accessMode,
        keyword,
        market,
        ownDomain: registrableDomain(`https://${loaded.host}/`),
        scope: { reportId: loaded.row.id }
      },
      { now: Date.now(), ...options }
    );
    if (!found.urls.length) return jsonNoStore({ error: competitorError(found.note) }, 422);
    urls = cleanUrls(found.urls, page.url);
    overview = /** @type {string} */ (found.overview);
    source = "google-top-results";
  }
  if (!overview) overview = await storedOverviewText(env, keyword, market).catch(() => "");
  const fetcher = options.fetcher;
  const [own, ...rivals] = await Promise.all(
    [page.url, ...urls].map((url) =>
      pageFacts(url, fetcher, options.privateAddressResolver).catch((error) => ({
        url,
        failed: String(error?.message || "fetch failed").slice(0, 120)
      }))
    )
  );
  if (own.failed) return jsonNoStore({ error: `Couldn't read your page: ${own.failed}.` }, 422);
  const result = buildContentScore({
    keyword,
    page: /** @type {Awaited<ReturnType<typeof pageFacts>>} @description a failed read returned above */ (own),
    competitors: rivals.filter((facts) => !facts.failed),
    overview
  });
  if (result.status !== "ready")
    return jsonNoStore({ error: "None of the competing pages could be read. Try other URLs." }, 422);
  const score = {
    ...result,
    source,
    checkedAt: new Date().toISOString(),
    unreadable: rivals.filter((facts) => facts.failed).map((facts) => ({ url: facts.url, reason: facts.failed }))
  };
  const previous = await stored(env, loaded.reportId);
  const scores = [
    score,
    ...previous.filter(
      (/** @type {{ keyword?: string, page?: { url?: string } }} */ item) =>
        !(item.keyword === keyword && item.page?.url === /** @type {{ url: string }} */ (score.page).url)
    )
  ].slice(0, KEEP);
  await env.REPORTS?.put(contentScoresKey(loaded.reportId), JSON.stringify({ scores }), {
    httpMetadata: { contentType: "application/json" }
  });
  return jsonNoStore({ ok: true, score });
}

const BRIEF_CACHE_MS = 7 * 86_400_000;
export async function briefMarket(
  /** @type {Env} */ env,
  /** @type {string} */ ownerEmail,
  /** @type {BriefInput | undefined} */ input,
  /** @type {string} */ host
) {
  const asked = String(input?.country || input?.market || "")
    .trim()
    .toUpperCase();
  if (KEYWORD_MARKETS[/** @type {keyof typeof KEYWORD_MARKETS} */ (asked)]) return asked;
  return siteMarket(env, ownerEmail, host);
}

function siteHost(/** @type {unknown} */ value) {
  const text = String(value || "").trim();
  if (!text) return "";
  const status = publicUrlStatus(/^https?:\/\//i.test(text) ? text : `https://${text}/`);
  return status.ok ? new URL(status.url).hostname.toLowerCase() : "";
}

async function sitePages(
  /** @type {Env} */ env,
  /** @type {string} */ ownerEmail,
  /** @type {string} */ host,
  /** @type {string} */ reportId
) {
  const row = await env.WAITLIST_DB?.prepare(
    reportId
      ? `SELECT report_json FROM audit_reports WHERE id = ? AND owner_email = ? LIMIT 1`
      : `SELECT report_json FROM audit_reports WHERE target_host = ? AND owner_email = ? ORDER BY created_at DESC LIMIT 1`
  )
    .bind(reportId || host, ownerEmail)
    .first()
    .catch(() => null);
  const report = row ? parseJson(await reportJsonForRow(env, row), null) : null;
  return Array.isArray(report?.pages) ? report.pages : [];
}

/** @typedef {{ id: string, keyword: string, market: string, site: string | null, source: string, checkedAt: string,
 *   cached: boolean, plan?: unknown, benchmark: Benchmark, unreadable?: unknown[], overrides?: Record<string, unknown> }} BriefReply */

/** @returns {Promise<{ brief: BriefReply, status?: undefined, error?: undefined }
 *   | { brief?: undefined, status: number, error: string }>} */
export async function createContentBrief(
  /** @type {Env} */ env,
  /** @type {{ ownerEmail: string, accessMode?: string, input?: BriefInput, host?: string, reportId?: string }} */ {
    ownerEmail,
    accessMode,
    input,
    host = "",
    reportId = ""
  },
  /** @type {ScoreOptions} */ options = {}
) {
  const keyword = cleanKeyword(input?.keyword);
  if (!keyword) return { status: 400, error: "Enter the search term the page should rank for." };
  if (!ownerEmail) return { status: 401, error: "Sign in first." };
  const now = options.now ?? Date.now();
  const market = await briefMarket(env, ownerEmail, input, host);
  const ownDomain = host ? registrableDomain(`https://${host}/`) : "";
  let urls = cleanUrls(input?.competitorUrls, "");
  const pasted = urls.length > 0;
  let overview = "";
  const id = await briefIdFor(ownerEmail, market, keyword, urls);
  const key = await contentBriefKey(ownerEmail, id);
  const cached = input?.refresh ? null : await readJson(env, key);
  if (cached?.benchmark && now - Date.parse(cached.checkedAt) < BRIEF_CACHE_MS) {
    await indexBrief(env, ownerEmail, cached, reportId, now);
    await dropPlannedStandIn(env, ownerEmail, input?.plannedId, id);
    const replacing = await replacedBrief(env, ownerEmail, input?.replaces, id);
    if (replacing) {
      if (!cached.overrides && replacing.overrides) {
        cached.overrides = replacing.overrides;
        await putJson(env, key, cached);
      }
      await carryBriefDraft(env, ownerEmail, replacing.id, id, now, { customised: Boolean(cached.overrides) });
    }
    const saved = /** @type {BriefReply} @description a brief saved by an earlier call */ (customiseBrief(cached));
    return { brief: { ...saved, cached: true } };
  }
  let source = "pasted";
  /** @type {string[]} */
  let questions = [];
  const scope = reportId ? { reportId } : host ? { host } : null;
  if (!pasted) {
    const found = await competitorsFromSerp(
      env,
      { ownerEmail, accessMode: /** @type {string} */ (accessMode), keyword, market, ownDomain, scope },
      { now, ...options }
    );
    if (!found.urls.length) return { status: 422, error: competitorError(found.note) };
    urls = cleanUrls(found.urls, "");
    overview = /** @type {string} */ (found.overview);
    questions = found.questions || [];
    source = "google-top-results";
  }
  if (!overview) overview = await storedOverviewText(env, keyword, market).catch(() => "");
  const rivals = await Promise.all(
    urls.map((url) =>
      pageFacts(url, options.fetcher, options.privateAddressResolver).catch((error) => ({
        url,
        failed: String(error?.message || "fetch failed").slice(0, 120)
      }))
    )
  );
  const benchmark = buildContentBenchmark({
    keyword,
    competitors: rivals.filter((facts) => !facts.failed),
    overview
  });
  if (!benchmark) return { status: 422, error: "None of the competing pages could be read. Try other URLs." };
  const who = { ownerEmail, accessMode, scope };
  const candidates = [keyword, ...secondaryCandidates(benchmark, keyword)];
  const [metrics, pages] = await Promise.all([
    researchOn(env)
      ? keywordMetrics(env, who, { keywords: candidates, market }, { fetcher: options.vendorFetcher, now }).catch(
          () => null
        )
      : null,
    host ? sitePages(env, ownerEmail, host, reportId) : []
  ]);
  const plan = buildBriefPlan({
    keyword,
    benchmark,
    rivals: rivals.filter((facts) => !facts.failed),
    questions,
    metrics:
      /** @type {Parameters<typeof buildBriefPlan>[0]["metrics"]} shared/content-brief.js infers null from its default */ (
        metrics
      ),
    pages,
    exclude: input?.pageUrl || ""
  });
  const previous = cached || (await readJson(env, key));
  const replaced = await replacedBrief(env, ownerEmail, input?.replaces, id);
  const overrides = previous?.overrides || replaced?.overrides;
  const brief = {
    id,
    keyword,
    market,
    site: host || null,
    source,
    checkedAt: new Date(now).toISOString(),
    plan,
    benchmark,
    unreadable: rivals.filter((facts) => facts.failed).map((facts) => ({ url: facts.url, reason: facts.failed })),
    ...(overrides ? { overrides } : {})
  };
  await putJson(env, key, brief);
  await indexBrief(env, ownerEmail, brief, reportId, now);
  await dropPlannedStandIn(env, ownerEmail, input?.plannedId, id);
  if (replaced) await carryBriefDraft(env, ownerEmail, replaced.id, id, now, { customised: Boolean(overrides) });
  return { brief: { ...customiseBrief(brief), cached: false } };
}

async function replacedBrief(
  /** @type {Env} */ env,
  /** @type {string} */ ownerEmail,
  /** @type {unknown} */ replaces,
  /** @type {string} */ id
) {
  const old = cleanBriefId(replaces);
  if (!old || old === id) return null;
  return readJson(env, await contentBriefKey(ownerEmail, old));
}

async function dropPlannedStandIn(
  /** @type {Env} */ env,
  /** @type {string} */ ownerEmail,
  /** @type {unknown} */ plannedId,
  /** @type {string} */ id
) {
  const stale = cleanBriefId(plannedId);
  if (!stale || stale === id) return;
  const entry = await findBriefEntry(env, ownerEmail, stale);
  if (entry && !entry.checkedAt) await removeBrief(env, ownerEmail, stale);
}

export async function indexBrief(
  /** @type {Env} */ env,
  /** @type {string} */ ownerEmail,
  /** @type {Parameters<typeof upsertBriefEntry>[2] & { cached?: boolean }} */ brief,
  reportId = "",
  now = Date.now()
) {
  const before = await findBriefEntry(env, ownerEmail, brief.id);
  await upsertBriefEntry(
    env,
    ownerEmail,
    {
      id: brief.id,
      keyword: brief.keyword,
      market: brief.market,
      site: brief.site,
      checkedAt: brief.checkedAt,
      status: before?.status === "done" ? "done" : "writing",
      ...(reportId ? { reportId } : {})
    },
    now
  );
}

export async function readContentBrief(
  /** @type {Env} */ env,
  /** @type {string} */ ownerEmail,
  /** @type {string} */ id
) {
  const clean = cleanBriefId(id);
  if (!clean || !ownerEmail) return null;
  const brief = await readJson(env, await contentBriefKey(ownerEmail, clean));
  return brief?.benchmark ? customiseBrief(brief) : null;
}

const DRAFT_HTML_MAX = 400_000;

export function scoreBriefDraft(
  /** @type {{ keyword?: string, benchmark: Benchmark }} */ brief,
  /** @type {DraftInput | undefined} */ input
) {
  const draft = {
    title: String(input?.title || "").slice(0, 300),
    body: String(input?.html ?? input?.text ?? input?.body ?? "").slice(0, DRAFT_HTML_MAX),
    url: String(input?.url || "").slice(0, 500)
  };
  const score = scoreDraft(brief.benchmark, draft);
  return score?.status === "ready"
    ? { ...score, images: draftAltChecks(draft.body, brief.keyword || brief.benchmark?.keyword || "") }
    : score;
}

export async function postReportContentBrief(
  /** @type {Request} */ request,
  /** @type {Env} */ env,
  /** @type {ScoreOptions} */ options = {}
) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const reportId = decodeURIComponent(new URL(request.url).pathname.match(/^\/api\/reports\/([^/]+)\//)?.[1] || "");
  const row = await ownerReportRow(env, reportId, access);
  if (!row?.target_host) return json({ error: "Report not found." }, 404);
  const input = await request.json().catch(() => ({}));
  const made = await createContentBrief(
    env,
    {
      ownerEmail: row.owner_email || access.ownerEmail,
      accessMode: access.accessMode,
      input,
      host: row.target_host.toLowerCase(),
      reportId: row.id
    },
    options
  );
  if (made.error) return jsonNoStore({ error: made.error }, made.status);
  const draft = await readBriefDraft(
    env,
    row.owner_email || access.ownerEmail,
    /** @type {BriefReply} @description no error means a brief */ (made.brief).id
  );
  return jsonNoStore({ ok: true, brief: made.brief, draft });
}

const briefSummary = (/** @type {Brief} */ brief) => ({
  id: brief.id,
  keyword: brief.keyword,
  market: brief.market,
  site: brief.site,
  source: brief.source,
  checkedAt: brief.checkedAt,
  cached: Boolean(brief.cached),
  wordCount: brief.benchmark.wordCount,
  competitors: brief.benchmark.competitors,
  terms: brief.benchmark.terms.slice(0, 60).map(({ term, competitors, typical }) => ({ term, competitors, typical })),
  sections: brief.benchmark.sections.slice(0, 20),
  overview: Boolean(brief.benchmark.overview),
  facts: (brief.benchmark.facts || []).map(({ text, competitors, overview }) => ({ text, competitors, overview })),
  unreadable: brief.unreadable || [],
  notes: brief.overrides?.notes || "",
  customised: brief.overrides || null
});

export async function apiCreateContentBrief(
  /** @type {Request} */ request,
  /** @type {Env} */ env,
  /** @type {ScoreOptions} */ options = {}
) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const input = await request.json().catch(() => ({}));
  const made = await createContentBrief(
    env,
    { ownerEmail: access.ownerEmail, accessMode: access.accessMode, input, host: siteHost(input?.site) },
    options
  );
  if (made.error) return jsonNoStore({ error: made.error }, made.status);
  let brief = /** @type {BriefReply} @description no error means a brief */ (made.brief);
  const customise = pickOverrides(input);
  if (Object.keys(customise).length) {
    const changed = await saveBriefOverrides(env, access.ownerEmail, brief.id, customise);
    if (changed.error) return jsonNoStore({ error: changed.error }, changed.status);
    const saved = /** @type {BriefReply} @description saved just above */ (changed.brief);
    brief = { ...saved, cached: brief.cached };
  }
  const draft = input?.html ?? input?.text;
  const score = draft !== undefined ? scoreBriefDraft(brief, input) : null;
  if (score && input?.saveDraft === true)
    await saveBriefDraft(
      env,
      access.ownerEmail,
      brief.id,
      { ...input, keepPrevious: (input?.keepPrevious ?? input?.keep_previous) === true, score: score.score },
      { by: "api", client: apiClient(request, input) }
    );
  if (input?.status !== undefined) {
    const set = await setBriefStatus(env, access.ownerEmail, brief.id, input.status);
    if (set.error) return jsonNoStore({ error: set.error }, set.status);
  }
  const entry = await findBriefEntry(env, access.ownerEmail, brief.id);
  return jsonNoStore({
    ok: true,
    brief: { ...briefSummary(brief), status: entry ? apiBriefEntry(entry).status : "writing" },
    ...(score ? { score } : {})
  });
}

const bareHost = (/** @type {string | null | string | null | undefined} */ value) =>
  String(value || "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/[/:].*$/, "")
    .replace(/^www\./, "");

export async function apiListContentBriefs(/** @type {Request} */ request, /** @type {Env} */ env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const index = await readBriefIndex(env, access.ownerEmail);
  const site = bareHost(new URL(request.url).searchParams.get("site"));
  const listed = site ? index.filter((entry) => bareHost(entry.site) === site) : index;
  return jsonNoStore({ ok: true, briefs: listed.map(apiBriefEntry) });
}

const briefIdFrom = (/** @type {Request} */ request) =>
  new URL(request.url).pathname.match(/^\/v1\/content-briefs\/([^/]+)/)?.[1] || "";

export async function apiGetContentBrief(/** @type {Request} */ request, /** @type {Env} */ env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const id = briefIdFrom(request);
  const brief = await readContentBrief(env, access.ownerEmail, id);
  if (!brief) return jsonNoStore({ error: "Brief not found." }, 404);
  const [entry, draft] = await Promise.all([
    findBriefEntry(env, access.ownerEmail, brief.id),
    readBriefDraft(env, access.ownerEmail, id)
  ]);
  return jsonNoStore({
    ok: true,
    brief: {
      ...briefSummary(brief),
      plan: brief.plan || null,
      status: entry ? apiBriefEntry(entry).status : "writing",
      score: entry?.score ?? null
    },
    draft: draft ? apiDraft(draft) : null
  });
}

const apiClient = (/** @type {Request} */ request, /** @type {DraftInput} */ input) =>
  request.headers.get(MCP_TOOL_HEADER)
    ? "mcp"
    : cleanDraftClient(
        input?.client ||
          request.headers.get("x-seofixkit-client") ||
          String(request.headers.get("user-agent") || "").split(/[\s/]/)[0]
      ) || "api";

const apiDraft = (/** @type {BriefDraft} */ draft) => ({
  title: draft.title,
  body: draft.body,
  updatedAt: draft.updatedAt,
  by: draft.by || "owner",
  ...(draft.client ? { client: draft.client } : {})
});

export async function apiContentDraftHistory(/** @type {Request} */ request, /** @type {Env} */ env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const id = briefIdFrom(request);
  if (!(await findBriefEntry(env, access.ownerEmail, id))) return jsonNoStore({ error: "Brief not found." }, 404);
  const at = new URL(request.url).searchParams.get("at");
  if (at) {
    const draft = await readDraftVersion(env, access.ownerEmail, id, at);
    return draft
      ? jsonNoStore({ ok: true, draft: apiDraft(draft) })
      : jsonNoStore({ error: "That version is no longer kept." }, 404);
  }
  const [versions, current] = await Promise.all([
    readDraftHistory(env, access.ownerEmail, id),
    readBriefDraft(env, access.ownerEmail, id)
  ]);
  return jsonNoStore({
    ok: true,
    draft: current ? apiDraft(current) : null,
    versions: versions.map((version) => ({
      at: version.at,
      updatedAt: version.updatedAt,
      by: version.by,
      ...(version.client ? { client: version.client } : {}),
      title: version.title,
      words: version.words
    }))
  });
}

export async function apiSaveContentDraft(/** @type {Request} */ request, /** @type {Env} */ env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const id = briefIdFrom(request);
  const brief = await readContentBrief(env, access.ownerEmail, id);
  if (!brief) return jsonNoStore({ error: "Brief not found. Create one with POST /v1/content-briefs." }, 404);
  if (!(await findBriefEntry(env, access.ownerEmail, brief.id))) await indexBrief(env, access.ownerEmail, brief);
  const sent = await request.json().catch(() => ({}));
  const restoreAt = sent?.restore_at ?? sent?.restoreAt;
  const version =
    restoreAt !== undefined && restoreAt !== null
      ? await readDraftVersion(env, access.ownerEmail, id, restoreAt)
      : null;
  if (restoreAt !== undefined && restoreAt !== null && !version)
    return jsonNoStore({ error: "That version is no longer kept. List versions with GET .../drafts." }, 404);
  const input = version
    ? { ...sent, title: version.title || "", html: undefined, text: undefined, body: version.body, keepPrevious: true }
    : { ...sent, keepPrevious: (sent?.keepPrevious ?? sent?.keep_previous) === true };
  let score = null;
  let draftUpdatedAt = null;
  if (input.html !== undefined || input.text !== undefined || input.body !== undefined) {
    score = scoreBriefDraft(brief, input);
    const base = input.baseUpdatedAt ?? input.base_updated_at;
    const saved = await saveBriefDraft(
      env,
      access.ownerEmail,
      id,
      { ...input, baseUpdatedAt: base, score: score?.score },
      { by: "api", client: apiClient(request, input) }
    );
    if (saved.status === 409)
      return jsonNoStore(
        {
          error: saved.error,
          draft: { title: saved.draft.title, html: saved.draft.body, updated_at: saved.draft.updatedAt }
        },
        409
      );
    if (saved.error) return jsonNoStore({ error: saved.error }, saved.status);
    draftUpdatedAt = saved.draft.updatedAt;
  }
  if (input.status !== undefined) {
    const set = await setBriefStatus(env, access.ownerEmail, id, input.status);
    if (set.error) return jsonNoStore({ error: set.error }, set.status);
  }
  if (score === null && input.status === undefined)
    return jsonNoStore({ error: "Send html (the draft) or status (planned, writing or done)." }, 400);
  const entry = await findBriefEntry(env, access.ownerEmail, id);
  return jsonNoStore({
    ok: true,
    brief: entry ? apiBriefEntry(entry) : null,
    ...(draftUpdatedAt ? { draft_updated_at: draftUpdatedAt } : {}),
    ...(score ? { score } : {})
  });
}

export async function apiCustomiseContentBrief(/** @type {Request} */ request, /** @type {Env} */ env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const id = briefIdFrom(request);
  const input = pickOverrides(await request.json().catch(() => ({})));
  if (!Object.keys(input).length)
    return jsonNoStore({ error: `Send any of ${BRIEF_OVERRIDE_FIELDS.join(", ")}.` }, 400);
  const changed = await saveBriefOverrides(env, access.ownerEmail, id, input);
  if (changed.error) return jsonNoStore({ error: changed.error }, changed.status);
  const saved = /** @type {Parameters<typeof briefSummary>[0] & { plan?: unknown }} @description saved just above */ (
    changed.brief
  );
  return jsonNoStore({ ok: true, brief: { ...briefSummary(saved), plan: saved.plan || null } });
}

export async function apiScoreContentDraft(/** @type {Request} */ request, /** @type {Env} */ env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const brief = await readContentBrief(env, access.ownerEmail, briefIdFrom(request));
  if (!brief) return jsonNoStore({ error: "Brief not found. Create one with POST /v1/content-briefs." }, 404);
  const input = await request.json().catch(() => ({}));
  return jsonNoStore({ ok: true, score: scoreBriefDraft(brief, input) });
}

export async function apiDraftCheck(
  /** @type {Request} */ request,
  /** @type {Env} */ env,
  /** @type {ScoreOptions} */ options = {}
) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  if (!(await hasFullReportAccess(env, access)))
    return jsonNoStore(
      { error: PLAN_REQUIRED_MESSAGE, code: "PLAN_REQUIRED", upgrade_url: `${new URL(request.url).origin}/pricing` },
      402
    );
  const body = await request.json().catch(() => ({}));
  const html = String(body?.html || "").slice(0, DRAFT_HTML_MAX);
  const title = String(body?.title || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
  const keyword = String(body?.keyword || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  if (!html.trim()) return jsonNoStore({ error: "Send the draft as html." }, 400);
  const escapedTitle = title.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const draft = extractContentFacts(`<title>${escapedTitle}</title>${html}`, "draft");
  const pixels = titlePixels(title);
  const checks = {
    wordCount: draft.wordCount,
    headings: draft.headings.length,
    questions: draft.questions,
    title: { text: title, pixels, fits: Boolean(title) && pixels <= AI_FIX_LIMITS.titlePx },
    placement: keyword ? keywordPlacement(draft, keyword) : null,
    images: draftAltChecks(html, keyword)
  };
  const urls = cleanUrls(body?.competitor_urls, "");
  if (!urls.length) return jsonNoStore({ ok: true, keyword, checks, score: null });
  const rivals = await Promise.all(
    urls.map((url) =>
      pageFacts(url, options.fetcher, options.privateAddressResolver).catch((error) => ({
        url,
        failed: String(error?.message || "fetch failed").slice(0, 120)
      }))
    )
  );
  const result = buildContentScore({ keyword, page: draft, competitors: rivals.filter((facts) => !facts.failed) });
  return jsonNoStore({
    ok: true,
    keyword,
    checks,
    score: result.status === "ready" ? result : null,
    unreadable: rivals.filter((facts) => facts.failed).map((facts) => ({ url: facts.url, reason: facts.failed }))
  });
}
