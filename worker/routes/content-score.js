import { readTextLimited } from "../../shared/audit-engine.js";
import { AI_FIX_LIMITS, titlePixels } from "../../shared/ai-page-fixes.js";
import {
  CONTENT_SCORE_MAX_COMPETITORS,
  buildContentScore,
  extractContentFacts,
  keywordPlacement
} from "../../shared/content-score.js";
import { marketFor } from "../../shared/keyword-volume.js";
import { registrableDomain } from "../../shared/link-graph.js";
import { fetchPublicUrl, publicUrlStatus, resolvesToPrivateAddress } from "../../shared/url-safety.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { PLAN_REQUIRED_MESSAGE, hasFullReportAccess } from "../lib/plan-access.js";
import { json, jsonNoStore } from "../lib/http.js";
import { BudgetSpentError, googleSerp, serpProvider } from "../lib/rank-tracking.js";
import { ownerReportRow } from "../lib/report-data.js";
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

async function pageFacts(url, fetcher, privateAddressResolver = resolvesToPrivateAddress) {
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

async function competitorsFromSerp(env, loaded, keyword, options) {
  const ownerEmail = loaded.row.owner_email || loaded.access.ownerEmail;
  const plan = await paidPlanKey(env, ownerEmail, loaded.access.accessMode, { reportId: loaded.row.id });
  if (!plan || !serpProvider(env)) return { urls: [], note: "no-serp" };
  const allowance = await monthlyAllowance(env, ownerEmail, plan, options.now);
  try {
    const serp = await googleSerp(
      env,
      keyword,
      marketFor(loaded.host, env.KEYWORD_VOLUME_COUNTRY),
      options.vendorFetcher || vendorFetch,
      options.now,
      allowance
    );
    const own = registrableDomain(`https://${loaded.host}/`);
    return {
      urls: serp.organic
        .filter((row) => row.domain !== own)
        .map((row) => row.url)
        .slice(0, CONTENT_SCORE_MAX_COMPETITORS),
      note: serp.cached ? "serp-cached" : "serp"
    };
  } catch (error) {
    if (error instanceof BudgetSpentError) return { urls: [], note: "budget" };
    return { urls: [], note: "serp-failed" };
  } finally {
    await recordSpend(env, ownerEmail, `${serpProvider(env)}-content-score`, allowance, options.now);
  }
}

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
  if (!urls.length) {
    const found = await competitorsFromSerp(env, loaded, keyword, { now: Date.now(), ...options });
    if (!found.urls.length)
      return jsonNoStore(
        {
          error:
            found.note === "budget"
              ? "This month's search data allowance is used up. Paste the URLs of the pages that outrank you instead."
              : "Paste the URLs of up to 5 pages that outrank you for this search."
        },
        422
      );
    urls = cleanUrls(found.urls, page.url);
    source = "google-top-results";
  }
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
  const result = buildContentScore({ keyword, page: own, competitors: rivals.filter((facts) => !facts.failed) });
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

const DRAFT_HTML_MAX = 400_000;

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
    placement: keyword ? keywordPlacement(draft, keyword) : null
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
