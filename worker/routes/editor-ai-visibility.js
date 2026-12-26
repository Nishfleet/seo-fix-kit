import { editorAiVisibility } from "../../shared/editor-ai-visibility.js";
import { siteKey } from "../../shared/chart-notes.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { runSamples } from "../lib/ai-visibility.js";
import { json, jsonNoStore } from "../lib/http.js";
import { ownerReportRow } from "../lib/report-data.js";
import { parseJson } from "../lib/text.js";

/** @typedef {{ rankTracking?: { keywords?: Array<{ keyword?: string, checkedAt?: string, aiOverview?: Record<string, unknown> }> } } | null} VisibilityReport */

const MAX_KEYWORD = 120;

function readQuery(/** @type {Request} */ request) {
  const params = new URL(request.url).searchParams;
  const keyword = String(params.get("keyword") || "")
    .trim()
    .slice(0, MAX_KEYWORD);
  let url = String(params.get("url") || "").trim();
  try {
    url = url ? new URL(url).toString() : "";
  } catch {
    url = "";
  }
  return { keyword, url };
}

async function overviewFor(
  /** @type {Env} */ env,
  /** @type {string} */ ownerEmail,
  /** @type {string} */ domain,
  /** @type {string} */ keyword,
  /** @type {VisibilityReport | undefined} */ report
) {
  const wanted = keyword.toLowerCase();
  const row = (report?.rankTracking?.keywords || []).find(
    (item) => String(item.keyword || "").toLowerCase() === wanted
  );
  if (row?.aiOverview) return { ...row.aiOverview, checkedAt: row.checkedAt || "" };
  const snapshot = await env.WAITLIST_DB.prepare(
    `SELECT checked_at, ai_sources_json FROM serp_snapshots WHERE owner_email = ? AND site_domain = ? AND lower(keyword)
      = ? AND ai_sources_json IS NOT NULL ORDER BY checked_at DESC LIMIT 1`
  )
    .bind(ownerEmail, domain, wanted)
    .first()
    .catch(() => null);
  if (!snapshot) return null;
  const sources = parseJson(snapshot.ai_sources_json, []);
  return { shown: sources.length > 0, cited: sources.includes(domain), sources, checkedAt: snapshot.checked_at };
}

export async function editorAiVisibilityView(
  /** @type {Env} */ env,
  /** @type {string} */ ownerEmail,
  /** @type {string} */ host,
  /** @type {{ keyword: string, url: string, report?: VisibilityReport }} */ { keyword, url, report = null }
) {
  const domain = siteKey(host);
  const site = await env.WAITLIST_DB.prepare(
    `SELECT id FROM ai_visibility_sites WHERE owner_email = ? AND target_host IN (?, ?) LIMIT 1`
  )
    .bind(ownerEmail, domain, `www.${domain}`)
    .first()
    .catch(() => null);
  const run = site
    ? await env.WAITLIST_DB.prepare(
        `SELECT id, finished_at, summary_json FROM ai_visibility_runs WHERE site_id = ? AND status = 'done' AND kind =
          'full' ORDER BY started_at DESC LIMIT 1`
      )
        .bind(site.id)
        .first()
    : null;
  const [samples, overview] = await Promise.all([
    run ? runSamples(env, /** @type {string} */ (run.id)) : [],
    overviewFor(env, ownerEmail, domain, keyword, report)
  ]);
  return {
    ok: true,
    tracked: Boolean(site),
    checked: Boolean(run),
    ...editorAiVisibility({
      keyword,
      url,
      host: domain,
      samples,
      lostCitations: parseJson(run?.summary_json, {}).lostCitations || [],
      overview: /** @type {null} editorAiVisibility infers only null from its default */ (
        /** @type {unknown} */ (overview)
      ),
      trackedAt: /** @type {string} */ (run?.finished_at || "")
    })
  };
}

export async function getEditorAiVisibility(/** @type {Request} */ request, /** @type {Env} */ env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const match = new URL(request.url).pathname.match(/^\/api\/reports\/([^/]+)\/content-ai-visibility$/);
  const row = await ownerReportRow(env, match ? decodeURIComponent(match[1]) : "", access);
  if (!row?.target_host) return json({ error: "Report not found." }, 404);
  const query = readQuery(request);
  if (!query.keyword) return jsonNoStore({ error: "Add the search term you're writing for." }, 400);
  const report = parseJson(row.report_json, {});
  return jsonNoStore(
    await editorAiVisibilityView(env, row.owner_email || access.ownerEmail, row.target_host, { ...query, report })
  );
}

export async function apiGetEditorAiVisibility(/** @type {Request} */ request, /** @type {Env} */ env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const site = siteKey(new URL(request.url).searchParams.get("site") || "");
  if (!site) return jsonNoStore({ error: "Pass site as a domain, like example.com." }, 400);
  const query = readQuery(request);
  if (!query.keyword) return jsonNoStore({ error: "Pass keyword, the search term the page is written for." }, 400);
  return jsonNoStore({ site, ...(await editorAiVisibilityView(env, access.ownerEmail, site, query)) });
}
