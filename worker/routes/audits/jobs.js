/** @description Audit job rows: finding an active job for a site, counting active jobs, creating a job with its imported rows, and reading a job for the app. */
import { clampPageLimit, competitorUrlsKey, normalizeCompetitorUrlsList } from "../../../shared/audit-engine.js";
import { backlinkRowsKey, parseBacklinkRows } from "../../../shared/backlink-audit.js";
import { extractionRulesKey } from "../../../shared/custom-extraction.js";
import { crawlSettingsActive, crawlSettingsKey } from "../../../shared/crawl-settings.js";
import { sealJson } from "../../lib/secret-box.js";
import { keywordRowsKey, parseKeywordRows } from "../../../shared/keyword-rank-audit.js";
import { localSeoInputKey, parseLocalSeoInput } from "../../../shared/local-seo-audit.js";
import { normalizeRenderedCrawlTarget } from "../../../shared/rendered-crawl-scale.js";
import { betaAccessResponse, betaAccessStatus } from "../../lib/auth.js";
import { runD1BatchChunks } from "../../lib/db.js";
import { json, jsonNoStore } from "../../lib/http.js";
import { auditTemplateKey } from "../../../shared/agency-kit.js";
import { reportRetentionDaysFor } from "../../lib/report-data.js";
import { workerLargeCrawlId } from "../../lib/security.js";
import { auditJobResponse } from "../../lib/serializers.js";
import { isSafeUuid, isoDaysFromNow, isoSecondsFromNow, parseJson, safeHostname } from "../../lib/text.js";
import { crawlAuthAad, AUDIT_JOB_RUNNING_STALE_MINUTES } from "./common.js";
import { failStaleRunningAuditJobs } from "./stale.js";

export async function activeAuditJobForTarget(
  env,
  access,
  targetUrl,
  competitorUrls = [],
  backlinkRows = [],
  localSeo = {},
  keywordRows = [],
  renderedCrawlTarget = 0,
  maxPages = 10,
  extractionRules = [],
  crawlSettings = null
) {
  const crawlKey = crawlSettingsKey(crawlSettings || undefined);
  const competitorKey = competitorUrlsKey(competitorUrls);
  const backlinkKey = backlinkRowsKey(backlinkRows);
  const localSeoKey = localSeoInputKey(localSeo);
  const keywordKey = keywordRowsKey(keywordRows);
  const extractionKey = extractionRulesKey(extractionRules);
  const renderedTarget = normalizeRenderedCrawlTarget(renderedCrawlTarget);
  const pageLimit = clampPageLimit(maxPages || 10);
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT *
     FROM audit_jobs
     WHERE owner_email = ?
       AND target_url = ?
       AND status IN ('queued', 'running')
       AND (expires_at IS NULL OR expires_at > ?)
     ORDER BY created_at DESC
     LIMIT 10`
  )
    .bind(access.ownerEmail, targetUrl, new Date().toISOString())
    .all();
  const row = rows.results.find(
    (item) =>
      competitorUrlsKey(parseJson(item.competitor_urls_json, [])) === competitorKey &&
      backlinkRowsKey(parseJson(item.backlink_rows_json, [])) === backlinkKey &&
      localSeoInputKey(parseJson(item.local_seo_input_json, { enabled: false })) === localSeoKey &&
      keywordRowsKey(parseJson(item.keyword_rows_json, [])) === keywordKey &&
      extractionRulesKey(parseJson(item.extraction_rules_json, [])) === extractionKey &&
      crawlSettingsKey(parseJson(item.crawl_settings_json, undefined)) === crawlKey &&
      normalizeRenderedCrawlTarget(item.rendered_crawl_target || 0) === renderedTarget &&
      clampPageLimit(item.max_pages || 10) === pageLimit
  );
  return row?.id ? row : null;
}

export async function activeAuditJobCount(env, access) {
  const row = await env.WAITLIST_DB.prepare(
    `SELECT COUNT(*) AS count
     FROM audit_jobs
     WHERE owner_email = ?
       AND status IN ('queued', 'running')
       AND (expires_at IS NULL OR expires_at > ?)`
  )
    .bind(access.ownerEmail, new Date().toISOString())
    .first();
  return Number(row?.count || 0);
}

export async function createAuditJob(env, access, targetUrl, maxPages, options = {}) {
  const now = new Date().toISOString();
  const job = {
    id: crypto.randomUUID(),
    owner_email: access.ownerEmail,
    owner_session_hash: access.sessionHash || "",
    owner_invite_id: access.inviteId || "",
    access_mode: access.accessMode || "invite",
    target_url: targetUrl,
    target_host: safeHostname(targetUrl),
    competitor_urls_json: JSON.stringify(normalizeCompetitorUrlsList(options.competitorUrls || [], targetUrl)),
    backlink_rows_json: JSON.stringify(
      parseBacklinkRows({ backlinkRows: options.backlinkRows || [] }, targetUrl, { allowPrivate: false }).rows || []
    ),
    local_seo_input_json: JSON.stringify(
      parseLocalSeoInput({ localSeo: options.localSeo || {} }, targetUrl, { allowPrivate: false }).input || {
        enabled: false
      }
    ),
    keyword_rows_json: JSON.stringify(
      parseKeywordRows({ keywordRows: options.keywordRows || [] }, targetUrl, { allowPrivate: false }).rows || []
    ),
    extraction_rules_json: extractionRulesKey(options.extractionRules || []),
    crawl_settings_json: crawlSettingsActive(options.crawlSettings) ? crawlSettingsKey(options.crawlSettings) : "",
    crawl_auth_sealed: "",
    rendered_crawl_target: normalizeRenderedCrawlTarget(options.renderedCrawlTarget || 0),
    max_pages: maxPages,
    status: "queued",
    report_id: "",
    schedule_id: options.scheduleId || "",
    audit_template: auditTemplateKey(options.template) || null,
    error: "",
    created_at: now,
    updated_at: now,
    started_at: "",
    completed_at: "",
    expires_at: isoDaysFromNow(await reportRetentionDaysFor(env, access.ownerEmail))
  };

  if (options.crawlAuthSealed) job.crawl_auth_sealed = options.crawlAuthSealed;
  else if (options.crawlAuth) job.crawl_auth_sealed = await sealJson(env, options.crawlAuth, crawlAuthAad(job));
  await env.WAITLIST_DB.prepare(
    `INSERT INTO audit_jobs
      (id, owner_email, owner_session_hash, owner_invite_id, access_mode, target_url, target_host, competitor_urls_json, backlink_rows_json, local_seo_input_json, keyword_rows_json, extraction_rules_json, crawl_settings_json, crawl_auth_sealed, rendered_crawl_target, max_pages, status, report_id, schedule_id, error, created_at, updated_at, started_at, completed_at, expires_at, audit_template)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      job.id,
      job.owner_email,
      job.owner_session_hash,
      job.owner_invite_id || null,
      job.access_mode,
      job.target_url,
      job.target_host,
      job.competitor_urls_json,
      job.backlink_rows_json,
      job.local_seo_input_json,
      job.keyword_rows_json,
      job.extraction_rules_json,
      job.crawl_settings_json,
      job.crawl_auth_sealed,
      job.rendered_crawl_target,
      job.max_pages,
      job.status,
      null,
      job.schedule_id || null,
      null,
      job.created_at,
      job.updated_at,
      null,
      null,
      job.expires_at,
      job.audit_template
    )
    .run();

  await persistBacklinkImportHistory(env, access, targetUrl, parseJson(job.backlink_rows_json, []));
  await persistKeywordImportHistory(env, access, targetUrl, parseJson(job.keyword_rows_json, []));

  return job;
}

export async function persistBacklinkImportHistory(env, access, targetUrl, rows = []) {
  if (!rows.length) return;
  const now = new Date().toISOString();
  const targetHost = safeHostname(targetUrl);
  const batchId = workerLargeCrawlId("bli");
  const edges = rows.map((row) => ({
    source_url: row.sourceUrl || "",
    source_host: safeHostname(row.sourceUrl || "")
  }));
  const statements = [
    env.WAITLIST_DB.prepare(
      `INSERT INTO backlink_import_batches
        (id, owner_email, target_host, source, row_count, live_count, lost_count, risky_count, edges_json, imported_at, created_at)
       VALUES (?, ?, ?, 'audit-import', ?, 0, 0, 0, ?, ?, ?)`
    ).bind(batchId, access.ownerEmail, targetHost, rows.length, JSON.stringify(edges), now, now),
    ...rows.map((row) => {
      const sourceUrl = row.sourceUrl || "";
      const target = row.targetUrl || targetUrl;
      return env.WAITLIST_DB.prepare(
        `INSERT OR REPLACE INTO backlink_edges
          (id, owner_email, target_host, import_batch_id, source_url, source_host, target_url, anchor_text, rel, first_seen, last_seen, status, source_status, target_status, live, risky_signals_json, proof_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, 'imported', 0, 0, 0, '[]', ?, ?, ?)`
      ).bind(
        workerLargeCrawlId("ble"),
        access.ownerEmail,
        targetHost,
        batchId,
        sourceUrl,
        safeHostname(sourceUrl),
        target,
        row.anchorText || null,
        row.firstSeen || null,
        row.lastSeen || null,
        JSON.stringify({ source: "audit-import", statusHint: row.statusHint || "" }),
        now,
        now
      );
    })
  ];
  await runD1BatchChunks(env, statements);
}

export async function persistKeywordImportHistory(env, access, targetUrl, rows = []) {
  if (!rows.length) return;
  const now = new Date().toISOString();
  const targetHost = safeHostname(targetUrl);
  const batchId = workerLargeCrawlId("kwi");
  const queryCount = new Set(
    rows.map((row) => row.normalizedQuery || String(row.query || "").toLowerCase()).filter(Boolean)
  ).size;
  const pageCount = new Set(rows.map((row) => row.pageUrl || "").filter(Boolean)).size;
  const statements = [
    env.WAITLIST_DB.prepare(
      `INSERT INTO keyword_import_batches
        (id, owner_email, target_host, source, row_count, query_count, landing_page_count, imported_at, created_at)
       VALUES (?, ?, ?, 'audit-import', ?, ?, ?, ?, ?)`
    ).bind(batchId, access.ownerEmail, targetHost, rows.length, queryCount, pageCount, now, now),
    ...rows.map((row) =>
      env.WAITLIST_DB.prepare(
        `INSERT INTO keyword_rank_observations
          (id, owner_email, target_host, import_batch_id, query, normalized_query, page_url, clicks, impressions, ctr, position, previous_clicks, previous_impressions, previous_ctr, previous_position, source, observed_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        workerLargeCrawlId("kro"),
        access.ownerEmail,
        targetHost,
        batchId,
        row.query || "",
        row.normalizedQuery || String(row.query || "").toLowerCase(),
        row.pageUrl || null,
        Number(row.clicks || 0),
        Number(row.impressions || 0),
        Number(row.ctr || 0),
        Number(row.position || 0),
        Number(row.previousClicks || 0),
        Number(row.previousImpressions || 0),
        Number(row.previousCtr || 0),
        Number(row.previousPosition || 0),
        row.source || "audit-import",
        now,
        now
      )
    )
  ];
  await runD1BatchChunks(env, statements);
}

export async function getAuditJob(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);

  const url = new URL(request.url);
  const id = decodeURIComponent(url.pathname.slice("/api/audit/jobs/".length));
  if (!isSafeUuid(id)) return json({ error: "That audit was not found. It may have expired. Start a new audit." }, 404);

  let row = await env.WAITLIST_DB.prepare(
    `SELECT *
     FROM audit_jobs
     WHERE id = ? AND owner_email = ?
     LIMIT 1`
  )
    .bind(id, access.ownerEmail)
    .first();
  if (!row?.id) return json({ error: "That audit was not found. It may have expired. Start a new audit." }, 404);

  if (
    row.status === "running" &&
    row.started_at &&
    row.started_at < isoSecondsFromNow(-AUDIT_JOB_RUNNING_STALE_MINUTES * 60)
  ) {
    await failStaleRunningAuditJobs(env, access.ownerEmail);
    row = await env.WAITLIST_DB.prepare(`SELECT * FROM audit_jobs WHERE id = ? AND owner_email = ? LIMIT 1`)
      .bind(id, access.ownerEmail)
      .first();
    if (!row?.id) return json({ error: "That audit was not found. It may have expired. Start a new audit." }, 404);
  }

  return jsonNoStore({
    ok: true,
    job: auditJobResponse(row)
  });
}
