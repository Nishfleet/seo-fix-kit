import { blockedDomains, recentlyContactedDomains } from "./do-not-contact.js";
import { registrableDomain } from "../../shared/link-graph.js";
import { brokenProspects } from "./broken-backlinks.js";
import { buildLinkOpportunities, outreachStatus, serpMovement } from "../../shared/link-opportunities.js";
import { cleanText } from "../../shared/text.js";
import { runBounded } from "./bounded.js";
import { lookupDomain } from "./link-graph.js";
import { parseJson } from "./text.js";

const DAY_MS = 86_400_000;
const SERP_HISTORY_DAYS = 180;
const SERP_LATEST_DAYS = 90;
const AI_CITATION_DAYS = 45;
const AUTHORITY_LOOKUPS = 60;

/** @typedef {{ keyword: string, market: string, checked_at: string, position: number | null, url: string | null, results_json: string | null, ai_sources_json: string | null }} SerpDbRow */
/** @typedef {{ host: string, provider: string, prompt: string, listUrl?: string, listTitle?: string }} AiCitation */
/** @typedef {{ domain?: unknown, status?: unknown, linkUrl?: unknown, link_url?: unknown, note?: unknown }} OutreachInput */
/** @typedef {{ prospect_domain: string, status: string, note: string, link_url: string, contacted_at: string | null, replied_at: string | null, won_at: string | null, updated_at: string }} OutreachDbRow */
/** @typedef {{ domain: string, status: string, note: string, linkUrl: string, contactedAt: string | null, repliedAt: string | null, wonAt: string | null, updatedAt: string }} SavedOutreach */
/** @typedef {{ signals_json: string | null, log_from: string, log_to: string, analyzed_at: string }} LogDbRow */
/** @typedef {{ url?: string, origin?: string, linkProfile?: { target?: { topReferringDomains?: { domain: string }[] } | null, backlinks?: { links?: { source: string }[] } | null, competitors?: { domain: string }[], linkGap?: { domain: string, authority?: number | null, linksTo?: string[] | null }[] } | null, backlinkAudit?: { rows?: { live?: boolean, sourceUrl?: string }[] } | null, rankTracking?: { competitors?: string[] } | null, pages?: { url?: string, title?: string }[], serviceCity?: { cities?: string[] } | null } | null | undefined} LinkReport */

/** @param {Env} env @param {string} ownerEmail @param {string} siteDomain @param {number} now @returns {Promise<SerpDbRow[]>} */
async function serpRows(env, ownerEmail, siteDomain, now) {
  const since = new Date(now - SERP_HISTORY_DAYS * DAY_MS).toISOString();
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT keyword, market, checked_at, position, url, results_json, ai_sources_json FROM serp_snapshots
      WHERE owner_email = ? AND site_domain = ? AND checked_at >= ? ORDER BY checked_at DESC LIMIT 3000`
  )
    .bind(ownerEmail, siteDomain, since)
    .all();
  return /** @type {SerpDbRow[]} */ (rows.results || []);
}

/** @param {SerpDbRow[]} rows @param {number} now */
function latestSerps(rows, now) {
  const since = new Date(now - SERP_LATEST_DAYS * DAY_MS).toISOString();
  /** @type {Map<string, { keyword: string, position: number, url: string, results: { position: number, url: string }[], aiSources: unknown[] | null }>} */
  const latest = new Map();
  for (const row of rows) {
    if (row.checked_at < since || latest.has(row.keyword)) continue;
    latest.set(row.keyword, {
      keyword: row.keyword,
      position: Number(row.position) || 0,
      url: row.url || "",
      results: parseJson(row.results_json, []).map(
        (/** @type {[number, string]} stored [position, url] pairs */ [position, url]) => ({ position, url })
      ),
      aiSources: row.ai_sources_json === null ? null : parseJson(row.ai_sources_json, [])
    });
  }
  return [...latest.values()];
}

/** @param {Partial<Env> | null | undefined} env @param {string} ownerEmail @param {string} siteDomain
 * @param {{ summary?: { from?: string, to?: string } | null, links?: unknown } | null | undefined} analysis @param {string} [now] */
export async function saveLogSignals(env, ownerEmail, siteDomain, analysis, now = new Date().toISOString()) {
  if (!env?.WAITLIST_DB || !ownerEmail || !siteDomain || !analysis?.links) return;
  try {
    await env.WAITLIST_DB.prepare(
      `INSERT INTO log_signals (owner_email, site_domain, log_from, log_to, signals_json, analyzed_at)
        VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (owner_email, site_domain) DO UPDATE SET log_from = excluded.log_from,
        log_to = excluded.log_to, signals_json = excluded.signals_json, analyzed_at = excluded.analyzed_at`
    )
      .bind(
        ownerEmail,
        siteDomain,
        analysis.summary?.from || "",
        analysis.summary?.to || "",
        JSON.stringify(analysis.links),
        now
      )
      .run();
  } catch (error) {
    console.error("Log signals could not be saved", error);
  }
}

/** @param {Env} env @param {string} ownerEmail @param {string} siteDomain @param {OutreachInput | null | undefined} input @param {string} [now]
 * @returns {Promise<{ ok: false, error: string, outreach?: undefined } | { ok: true, outreach: SavedOutreach, error?: undefined }>} */
export async function saveOutreach(env, ownerEmail, siteDomain, input, now = new Date().toISOString()) {
  const prospect = registrableDomain(input?.domain);
  const status = outreachStatus(input?.status);
  if (!prospect || prospect === siteDomain) return { ok: false, error: "Pass the prospect's domain, like blog.com." };
  if (!status) return { ok: false, error: "Status must be contacted, replied, won, lost or skipped." };
  const linkUrl = String(input?.linkUrl || input?.link_url || "").trim();
  if (linkUrl && !/^https?:\/\/[^\s]+$/i.test(linkUrl)) {
    return { ok: false, error: "The link URL must start with http:// or https://." };
  }
  const stamp = (/** @type {number} */ step) => (["contacted", "replied", "won"].indexOf(status) >= step ? now : null);
  await env.WAITLIST_DB.prepare(
    `INSERT INTO outreach_prospects (owner_email, site_domain, prospect_domain, status, note, link_url, contacted_at,
      replied_at, won_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (owner_email, site_domain, prospect_domain) DO UPDATE SET status = excluded.status,
      note = CASE WHEN excluded.note = '' THEN outreach_prospects.note ELSE excluded.note END,
      link_url = CASE WHEN excluded.link_url = '' THEN outreach_prospects.link_url ELSE excluded.link_url END,
      contacted_at = COALESCE(outreach_prospects.contacted_at, excluded.contacted_at),
      replied_at = COALESCE(outreach_prospects.replied_at, excluded.replied_at),
      won_at = COALESCE(outreach_prospects.won_at, excluded.won_at),
      updated_at = excluded.updated_at`
  )
    .bind(
      ownerEmail,
      siteDomain,
      prospect,
      status,
      cleanText(input?.note || "", 500),
      linkUrl.slice(0, 500),
      stamp(0),
      stamp(1),
      stamp(2),
      now,
      now
    )
    .run();
  const row = /** @type {OutreachDbRow} the row was just upserted */ (
    await env.WAITLIST_DB.prepare(
      `SELECT * FROM outreach_prospects WHERE owner_email = ? AND site_domain = ? AND prospect_domain = ?`
    )
      .bind(ownerEmail, siteDomain, prospect)
      .first()
  );
  return {
    ok: true,
    outreach: {
      domain: row.prospect_domain,
      status: row.status,
      note: row.note,
      linkUrl: row.link_url,
      contactedAt: row.contacted_at,
      repliedAt: row.replied_at,
      wonAt: row.won_at,
      updatedAt: row.updated_at
    }
  };
}

/** @param {Env} env @param {string} ownerEmail @param {string} siteDomain @param {number} now
 * @returns {Promise<{ citations: AiCitation[], rivals: string[] }>} who the site's AI answers cite, and the rivals its AI
 * visibility tracking names, so a rival cited in those answers is never offered as a link prospect */
async function aiCitations(env, ownerEmail, siteDomain, now) {
  const sites = await env.WAITLIST_DB.prepare(
    `SELECT id, target_host, competitors_json FROM ai_visibility_sites WHERE owner_email = ?`
  )
    .bind(ownerEmail)
    .all();
  const tracked = /** @type {{ id: string, target_host: string, competitors_json: string | null }[]} */ (
    sites.results || []
  ).filter((row) => registrableDomain(row.target_host) === siteDomain);
  const ids = tracked.map((row) => row.id);
  const rivals = tracked.flatMap((row) =>
    parseJson(row.competitors_json, [])
      .map((/** @type {string | { url?: string, domain?: string } | null} */ rival) =>
        typeof rival === "string" ? rival : rival?.url || rival?.domain || ""
      )
      .filter(Boolean)
  );
  if (!ids.length) return { citations: [], rivals };
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT provider, prompt, cited_hosts_json FROM ai_visibility_samples WHERE site_id IN
      (${ids.map(() => "?").join(", ")}) AND created_at >= ? AND error IS NULL AND cited_hosts_json != '[]'
      ORDER BY created_at DESC LIMIT 2000`
  )
    .bind(...ids, new Date(now - AI_CITATION_DAYS * DAY_MS).toISOString())
    .all();
  const cited = /** @type {{ provider: string, prompt: string, cited_hosts_json: string }[]} */ (
    rows.results || []
  ).flatMap((row) =>
    parseJson(row.cited_hosts_json, []).map((/** @type {string} */ host) => ({
      host,
      provider: row.provider,
      prompt: row.prompt
    }))
  );
  return { citations: [...cited, ...(await aiListsWithoutYou(env, ids))], rivals };
}

/** @param {Env} env @param {string[]} siteIds */
async function aiListsWithoutYou(env, siteIds) {
  /** @type {AiCitation[]} */
  const out = [];
  for (const id of siteIds.slice(0, 5)) {
    const run = await env.WAITLIST_DB.prepare(
      `SELECT summary_json FROM ai_visibility_runs WHERE site_id = ? AND status = 'done' AND summary_json IS NOT NULL
        ORDER BY started_at DESC LIMIT 1`
    )
      .bind(id)
      .first();
    for (const page of parseJson(run?.summary_json, null)?.listPages || []) {
      if (page.includesYou !== false) continue;
      out.push({
        host: page.host,
        provider: page.engines?.[0] || "",
        prompt: page.prompts?.[0] || "",
        listUrl: page.url,
        listTitle: page.title || ""
      });
    }
  }
  return out;
}

/** @param {LinkReport} report */
function existingLinkers(report) {
  const profile = report?.linkProfile;
  return [
    ...(profile?.target?.topReferringDomains || []).map((ref) => ref.domain),
    ...(profile?.backlinks?.links || []).map((link) => link.source),
    ...(report?.backlinkAudit?.rows || []).filter((row) => row.live !== false).map((row) => row.sourceUrl)
  ];
}

/** @param {LinkReport} report */
function competitorDomains(report) {
  return [
    ...(report?.linkProfile?.competitors || []).map((row) => row.domain),
    ...(report?.rankTracking?.competitors || [])
  ];
}

/** @param {Env} env @param {string} ownerEmail @param {LinkReport} report @param {number} [now] */
export async function linkOpportunitiesFor(env, ownerEmail, report, now = Date.now()) {
  const site = registrableDomain(report?.url || report?.origin || "");
  if (!site) return { status: "empty", site: "" };
  const [snapshots, ai, logRow, outreachRows, blocked, elsewhere] = await Promise.all([
    serpRows(env, ownerEmail, site, now),
    aiCitations(env, ownerEmail, site, now),
    /** @type {Promise<LogDbRow | null>} */ (
      env.WAITLIST_DB.prepare(`SELECT * FROM log_signals WHERE owner_email = ? AND site_domain = ?`)
        .bind(ownerEmail, site)
        .first()
    ),
    env.WAITLIST_DB.prepare(
      `SELECT * FROM outreach_prospects WHERE owner_email = ? AND site_domain = ? ORDER BY updated_at DESC LIMIT 1000`
    )
      .bind(ownerEmail, site)
      .all(),
    blockedDomains(env, ownerEmail).catch(() => new Set()),
    recentlyContactedDomains(env, ownerEmail, site, now).catch(() => new Map())
  ]);
  const input = {
    site,
    competitors: [...competitorDomains(report), ...ai.rivals],
    linkGap: report?.linkProfile?.linkGap || [],
    existing: existingLinkers(report),
    serp: latestSerps(snapshots, now),
    aiCitations: ai.citations,
    logSignals: logRow ? parseJson(logRow.signals_json, null) : null,
    outreach: /** @type {OutreachDbRow[]} */ (outreachRows.results || []),
    blocked,
    elsewhere,
    broken: await brokenProspects(env, ownerEmail, site).catch(() => []),
    ownPages: (report?.pages || []).map((page) => ({ url: page.url, title: page.title || "" })),
    cities: report?.serviceCity?.cities || []
  };
  const first = buildLinkOpportunities(input);
  const missing = first.opportunities
    .filter((row) => row.authority === null)
    .slice(0, AUTHORITY_LOOKUPS)
    .map((row) => row.domain);
  /** @type {Map<string, number>} */
  const authority = new Map();
  await runBounded(missing, 8, async (domain) => {
    const row = await lookupDomain(env, domain).catch(() => null);
    if (row) authority.set(domain, row.found ? row.authority : 0);
  });
  const result = authority.size ? buildLinkOpportunities({ ...input, authority }) : first;
  return {
    ...result,
    site,
    logWindow: logRow ? { from: logRow.log_from, to: logRow.log_to, analyzedAt: logRow.analyzed_at } : null,
    serpHistory: serpMovement(
      snapshots.map((row) => ({ keyword: row.keyword, checkedAt: row.checked_at, position: row.position }))
    ).slice(0, 50)
  };
}
