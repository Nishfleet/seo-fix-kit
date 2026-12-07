import { siteMarket } from "../lib/site-market.js";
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
import { fetchPublicUrl, publicUrlStatus, resolvesToPrivateAddress } from "../../shared/url-safety.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { PLAN_REQUIRED_MESSAGE, hasFullReportAccess } from "../lib/plan-access.js";
import { json, jsonNoStore } from "../lib/http.js";
import { BudgetSpentError, googleSerp, serpProvider, storedOverviewText } from "../lib/rank-tracking.js";
import { ownerReportRow, reportJsonForRow } from "../lib/report-data.js";
import { keywordMetrics, researchOn } from "../lib/paid-research.js";
import { parseJson } from "../lib/text.js";
import { buildBriefPlan, secondaryCandidates } from "../../shared/content-brief.js";
import { monthlyAllowance, paidPlanKey, recordSpend } from "../lib/spend-budget.js";

const PAGE_BYTES = 1_000_000;
const FETCH_TIMEOUT_MS = 12_000;
const KEEP = 20;

export const contentScoresKey = (reportId) => `content-scores/${reportId}.json`;

const reportIdFrom = (request) => {
  const match = new URL(request.url).pathname.match(/^\/api\/reports\/([^/]+)\/content-score$/);
  return match ? decodeURIComponent(match[1]) : "";
};

async function load(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { response: betaAccessResponse(access) };
  const reportId = reportIdFrom(request);
  const row = await ownerReportRow(env, reportId, access);
  if (!row?.target_host) return { response: json({ error: "Report not found." }, 404) };
  return { access, row, reportId, host: row.target_host.toLowerCase() };
}

async function stored(env, reportId) {
  const object = await env.REPORTS?.get(contentScoresKey(reportId));
  const body = object ? await object.json().catch(() => null) : null;
  return Array.isArray(body?.scores) ? body.scores : [];
}

export async function getContentScores(request, env) {
  const loaded = await load(request, env);
  if (loaded.response) return loaded.response;
  return jsonNoStore({
    ok: true,
    scores: await stored(env, loaded.reportId),
    serpAvailable: Boolean(serpProvider(env))
  });
}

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
  return extractContentFacts(text, finalUrl);
}

function cleanUrls(values, pageUrl) {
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

function vendorFetch(input, init) {
  // eslint-disable-next-line no-restricted-globals -- SERP vendor API hosts only, never a user-supplied URL
  return fetch(input, init);
}

export async function competitorsFromSerp(env, { ownerEmail, accessMode, keyword, market, ownDomain, scope }, options) {
  const plan = await paidPlanKey(env, ownerEmail, accessMode, scope);
  if (!plan || !serpProvider(env)) return { urls: [], note: "no-serp" };
  const allowance = await monthlyAllowance(env, ownerEmail, plan, options.now);
  try {
    const serp = await googleSerp(env, keyword, market, options.vendorFetcher || vendorFetch, options.now, allowance);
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

const competitorError = (note) =>
  note === "budget"
    ? "This month's search data allowance is used up. Paste the URLs of the pages that outrank you instead."
    : "Paste the URLs of up to 5 pages that outrank you for this search.";

export async function scoreContent(request, env, options = {}) {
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
    overview = found.overview;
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
    page: own,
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
    ...previous.filter((item) => !(item.keyword === keyword && item.page?.url === score.page.url))
  ].slice(0, KEEP);
  await env.REPORTS?.put(contentScoresKey(loaded.reportId), JSON.stringify({ scores }), {
    httpMetadata: { contentType: "application/json" }
  });
  return jsonNoStore({ ok: true, score });
}

const BRIEF_CACHE_MS = 7 * 86_400_000;
const BRIEF_INDEX_KEEP = 30;

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

const briefFolder = async (ownerEmail) =>
  `content-briefs/${(await sha256Hex(String(ownerEmail).toLowerCase())).slice(0, 32)}`;
export const contentBriefKey = async (ownerEmail, id) => `${await briefFolder(ownerEmail)}/${id}.json`;
const briefIndexKey = async (ownerEmail) => `${await briefFolder(ownerEmail)}/index.json`;
const cleanBriefId = (value) => (/^[a-f0-9]{20}$/.test(String(value || "")) ? String(value) : "");

async function readJson(env, key) {
  const object = await env.REPORTS?.get(key);
  return object ? object.json().catch(() => null) : null;
}

const putJson = (env, key, body) =>
  env.REPORTS?.put(key, JSON.stringify(body), { httpMetadata: { contentType: "application/json" } });

const cleanKeyword = (value) =>
  String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);

async function briefMarket(env, ownerEmail, input, host) {
  const asked = String(input?.country || input?.market || "")
    .trim()
    .toUpperCase();
  if (KEYWORD_MARKETS[asked]) return asked;
  return siteMarket(env, ownerEmail, host);
}

function siteHost(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  const status = publicUrlStatus(/^https?:\/\//i.test(text) ? text : `https://${text}/`);
  return status.ok ? new URL(status.url).hostname.toLowerCase() : "";
}

async function sitePages(env, ownerEmail, host, reportId) {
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

export async function createContentBrief(
  env,
  { ownerEmail, accessMode, input, host = "", reportId = "" },
  options = {}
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
  const id = (await sha256Hex([ownerEmail.toLowerCase(), market, keyword.toLowerCase(), ...urls].join("\n"))).slice(
    0,
    20
  );
  const key = await contentBriefKey(ownerEmail, id);
  const cached = input?.refresh ? null : await readJson(env, key);
  if (cached?.benchmark && now - Date.parse(cached.checkedAt) < BRIEF_CACHE_MS)
    return { brief: { ...cached, cached: true } };
  let source = "pasted";
  let questions = [];
  const scope = reportId ? { reportId } : host ? { host } : null;
  if (!pasted) {
    const found = await competitorsFromSerp(
      env,
      { ownerEmail, accessMode, keyword, market, ownDomain, scope },
      { now, ...options }
    );
    if (!found.urls.length) return { status: 422, error: competitorError(found.note) };
    urls = cleanUrls(found.urls, "");
    overview = found.overview;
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
    metrics,
    pages,
    exclude: input?.pageUrl || ""
  });
  const brief = {
    id,
    keyword,
    market,
    site: host || null,
    source,
    checkedAt: new Date(now).toISOString(),
    plan,
    benchmark,
    unreadable: rivals.filter((facts) => facts.failed).map((facts) => ({ url: facts.url, reason: facts.failed }))
  };
  const indexKey = await briefIndexKey(ownerEmail);
  const index = (await readJson(env, indexKey))?.briefs || [];
  await Promise.all([
    putJson(env, key, brief),
    putJson(env, indexKey, {
      briefs: [
        { id, keyword, market, site: brief.site, checkedAt: brief.checkedAt },
        ...index.filter((item) => item.id !== id)
      ].slice(0, BRIEF_INDEX_KEEP)
    })
  ]);
  return { brief: { ...brief, cached: false } };
}

export async function readContentBrief(env, ownerEmail, id) {
  const clean = cleanBriefId(id);
  if (!clean || !ownerEmail) return null;
  const brief = await readJson(env, await contentBriefKey(ownerEmail, clean));
  return brief?.benchmark ? brief : null;
}

const DRAFT_HTML_MAX = 400_000;

export function scoreBriefDraft(brief, input) {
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

export async function postReportContentBrief(request, env, options = {}) {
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
  return jsonNoStore({ ok: true, brief: made.brief });
}

const briefSummary = (brief) => ({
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
  unreadable: brief.unreadable || []
});

export async function apiCreateContentBrief(request, env, options = {}) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const input = await request.json().catch(() => ({}));
  const made = await createContentBrief(
    env,
    { ownerEmail: access.ownerEmail, accessMode: access.accessMode, input, host: siteHost(input?.site) },
    options
  );
  if (made.error) return jsonNoStore({ error: made.error }, made.status);
  const brief = made.brief;
  const draft = input?.html ?? input?.text;
  return jsonNoStore({
    ok: true,
    brief: briefSummary(brief),
    ...(draft !== undefined ? { score: scoreBriefDraft(brief, input) } : {})
  });
}

export async function apiListContentBriefs(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const index = (await readJson(env, await briefIndexKey(access.ownerEmail)))?.briefs || [];
  return jsonNoStore({ ok: true, briefs: index });
}

const briefIdFrom = (request) => new URL(request.url).pathname.match(/^\/v1\/content-briefs\/([^/]+)/)?.[1] || "";

export async function apiGetContentBrief(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const brief = await readContentBrief(env, access.ownerEmail, briefIdFrom(request));
  if (!brief) return jsonNoStore({ error: "Brief not found." }, 404);
  return jsonNoStore({ ok: true, brief: briefSummary(brief) });
}

export async function apiScoreContentDraft(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const brief = await readContentBrief(env, access.ownerEmail, briefIdFrom(request));
  if (!brief) return jsonNoStore({ error: "Brief not found. Create one with POST /v1/content-briefs." }, 404);
  const input = await request.json().catch(() => ({}));
  return jsonNoStore({ ok: true, score: scoreBriefDraft(brief, input) });
}

export async function apiDraftCheck(request, env, options = {}) {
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
