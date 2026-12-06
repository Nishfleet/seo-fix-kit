import { measureGoldenPage } from "../../shared/golden-pages.js";
import { pageKey } from "../../shared/search-data.js";
import { proofSearchData } from "./google.js";
import { parseJson } from "./text.js";

const DAY_MS = 86_400_000;
const REPLACE_AFTER_DAYS = 90;
const META_KEYS = new Set(["title", "description"]);
const BASELINE_LIMIT = 60;

export function goldenFromReport(report) {
  const golden = report?.searchOpportunities?.goldenPages;
  if (!golden?.pages) return null;
  return {
    range: report.searchOpportunities.range || null,
    curve: golden.curve || null,
    pages: golden.pages,
    blocked: golden.blocked || [],
    candidates: golden.candidates || golden.pages.length
  };
}

export async function saveGoldenBaselines(env, { ownerEmail, siteHost, reportId, report, pageUrls, now = Date.now() }) {
  const golden = goldenFromReport(report);
  const range = golden?.range;
  if (!golden || !range?.startDate || !range?.endDate) return 0;
  const wanted = new Set(pageUrls.map(pageKey));
  const picked = golden.pages.filter((page) => wanted.has(pageKey(page.pageUrl || page.url)));
  if (!picked.length) return 0;
  const created = new Date(now).toISOString();
  const stale = new Date(now - REPLACE_AFTER_DAYS * DAY_MS).toISOString();
  await env.WAITLIST_DB.batch(
    picked.map((page) =>
      env.WAITLIST_DB.prepare(
        `INSERT INTO golden_page_baselines (owner_email, site_host, page_key, page_url, report_id, start_day, end_day,
          impressions, clicks, position, expected_ctr, queries_json, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT (owner_email, site_host, page_key) DO UPDATE SET page_url = excluded.page_url,
          report_id = excluded.report_id, start_day = excluded.start_day, end_day = excluded.end_day,
          impressions = excluded.impressions, clicks = excluded.clicks, position = excluded.position,
          expected_ctr = excluded.expected_ctr, queries_json = excluded.queries_json, created_at = excluded.created_at
          WHERE golden_page_baselines.created_at < ?`
      ).bind(
        ownerEmail,
        siteHost,
        pageKey(page.url),
        page.url,
        reportId,
        range.startDate,
        range.endDate,
        Math.round(page.impressions),
        Math.round(page.clicks),
        Number(page.position) || 0,
        Number(page.expectedCtr) || 0,
        JSON.stringify((page.queries || []).map((query) => query.query)),
        created,
        stale
      )
    )
  );
  return picked.length;
}

async function loadBaselines(env, ownerEmail, siteHost) {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM golden_page_baselines WHERE owner_email = ? AND site_host = ? ORDER BY created_at DESC LIMIT ?`
  )
    .bind(ownerEmail, siteHost, BASELINE_LIMIT)
    .all();
  return rows.results || [];
}

async function metaApplications(env, ownerEmail, siteHost, since) {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT changes_json, applied_at FROM fix_applications WHERE owner_email = ? AND site_host IN (?, ?)
      AND applied_at IS NOT NULL AND rolled_back_at IS NULL AND applied_at >= ? ORDER BY applied_at ASC LIMIT 500`
  )
    .bind(ownerEmail, siteHost, `www.${siteHost}`, since)
    .all();
  return (rows.results || []).map((row) => ({
    appliedAt: row.applied_at,
    keys: new Set(
      (parseJson(row.changes_json, []) || [])
        .filter((change) => META_KEYS.has(change?.key))
        .map((change) => pageKey(change.pageUrl))
    )
  }));
}

export function firstMetaApply(baseline, applications) {
  return applications.find((item) => item.appliedAt >= baseline.created_at && item.keys.has(baseline.page_key))
    ?.appliedAt;
}

export async function goldenPagesStatus(
  env,
  { ownerEmail, siteHost, now = Date.now() },
  { searchData = proofSearchData } = {}
) {
  const baselines = await loadBaselines(env, ownerEmail, siteHost);
  if (!baselines.length) return { connected: null, baselines: [] };
  const since = baselines.reduce((min, row) => (row.created_at < min ? row.created_at : min), baselines[0].created_at);
  const applications = await metaApplications(env, ownerEmail, siteHost, since);
  const withApply = baselines.map((row) => ({ row, appliedAt: firstMetaApply(row, applications) || null }));
  const applied = withApply.filter((item) => item.appliedAt);
  let data = { connected: null, daily: [] };
  if (applied.length) {
    const earliest = Math.min(...applied.map((item) => Date.parse(item.appliedAt)));
    data = await searchData(env, ownerEmail, siteHost, {
      pages: applied.map((item) => item.row.page_url),
      startDate: new Date(earliest).toISOString().slice(0, 10),
      endDate: new Date(now).toISOString().slice(0, 10)
    }).catch(() => ({ connected: false, daily: [] }));
  }
  return {
    connected: data.connected,
    baselines: withApply.map(({ row, appliedAt }) => ({
      pageUrl: row.page_url,
      queries: parseJson(row.queries_json, []),
      baselineRange: { startDate: row.start_day, endDate: row.end_day },
      savedAt: row.created_at,
      appliedAt,
      position: Number(row.position),
      expectedCtr: Number(row.expected_ctr),
      ...measureGoldenPage(
        { pageUrl: row.page_url, clicks: row.clicks, impressions: row.impressions },
        { appliedAt, daily: data.daily || [], now }
      )
    }))
  };
}
