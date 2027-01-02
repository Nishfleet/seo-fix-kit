import { holdsTerm } from "../../shared/quoted-value.js";
import {
  PAGE_SEARCH_LIMIT,
  PAGE_SEARCH_MIN,
  PAGE_SEARCH_SITES,
  matchReportPages,
  pageSearchWords
} from "../../shared/page-search.js";
import { bareSiteHost } from "../../shared/team-access.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { jsonNoStore } from "../lib/http.js";
import { parseReportRow } from "../lib/report-store.js";
import { hostInClause } from "../lib/team-sites.js";

const RECENT_ROWS = 200;

/** @param {{ id: string, target_host: string }[]} rows @param {string[]} words */
function latestPerSite(rows, words) {
  const latest = new Map();
  for (const row of rows) {
    const host = bareSiteHost(row.target_host);
    if (host && !latest.has(host)) latest.set(host, row.id);
  }
  const sites = [...latest.entries()].map(([host, id]) => ({ host, id }));
  const named = sites.filter((site) => words.some((word) => holdsTerm(site.host, word)));
  return [...named, ...sites.filter((site) => !named.includes(site))].slice(0, PAGE_SEARCH_SITES);
}

export async function searchPages(/** @type {Request} */ request, /** @type {Env} */ env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const params = new URL(request.url).searchParams;
  const query = String(params.get("q") || "");
  const words = pageSearchWords(query);
  if (words.join(" ").length < PAGE_SEARCH_MIN) return jsonNoStore({ ok: true, pages: [] });
  const limit = Math.max(1, Math.min(PAGE_SEARCH_LIMIT, Number(params.get("limit")) || PAGE_SEARCH_LIMIT));
  const scope = hostInClause(access, "target_host");
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT id, target_host FROM audit_reports WHERE owner_email = ? AND target_host IS NOT NULL
      AND served_error IS NULL AND (expires_at IS NULL OR expires_at > ?)${scope.sql}
      ORDER BY created_at DESC, id DESC LIMIT ?`
  )
    .bind(access.ownerEmail, new Date().toISOString(), ...scope.binds, RECENT_ROWS)
    .all();
  const sites = latestPerSite(/** @type {{ id: string, target_host: string }[]} */ (rows.results || []), words);
  if (!sites.length) return jsonNoStore({ ok: true, pages: [] });
  const full = await env.WAITLIST_DB.prepare(
    `SELECT id, report_json FROM audit_reports WHERE owner_email = ? AND id IN (SELECT value FROM json_each(?))`
  )
    .bind(access.ownerEmail, JSON.stringify(sites.map((site) => site.id)))
    .all();
  const byId = new Map((full.results || []).map((row) => [row.id, row]));
  const reports = await Promise.all(
    sites.map(async (site) => ({ ...site, report: await parseReportRow(env, byId.get(site.id)) }))
  );
  return jsonNoStore({ ok: true, pages: matchReportPages(reports, query, limit) });
}
