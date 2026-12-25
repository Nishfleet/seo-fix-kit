import { siteMarket } from "../lib/site-market.js";
import { checkpointJson } from "../../shared/crawl-checkpoint.js";
import axeSource from "axe-core/axe.min.js?raw";
import {
  activeRecipients,
  clientRecipients,
  clientTokenStatements,
  mergeRecipients,
  parseClientEmails,
  scheduleClientResponse,
  SUMMARY_MODES,
  summaryReviewMessage,
  suppressedClientEmails
} from "../lib/client-reports.js";
import { publishedClientSummary } from "../lib/client-summary.js";
import { deliverClientReport, holdClientReport, SUMMARY_FALLBACKS } from "../lib/client-send.js";
import { siteProfileFor } from "./site-profile.js";
import { hasAgencyExtras, hasAgencyWorkspace } from "../lib/paid-features.js";
import { sendWorkerEmail } from "../lib/email.js";
import { friendlyCheckError } from "./public-check.js";
import {
  clampPageLimit,
  competitorUrlsKey,
  createAuditEngine,
  normalizeCompetitorUrlsList,
  normalizeUrl,
  parseAuditCompetitorUrls,
  publicAuditUrlStatus
} from "../../shared/audit-engine.js";
import { backlinkRowsKey, parseBacklinkRows } from "../../shared/backlink-audit.js";
import { extractionRulesKey, parseExtractionRules } from "../../shared/custom-extraction.js";
import { contentPolicyFor } from "../lib/content-policy.js";
import { crawlSettingsActive, crawlSettingsKey, parseCrawlSettings } from "../../shared/crawl-settings.js";
import { openJson, sealJson, secretBoxConfigured } from "../lib/secret-box.js";
import { keywordRowsKey, parseKeywordRows } from "../../shared/keyword-rank-audit.js";
import { DEFAULT_CRAWL_PAGES } from "../../shared/crawl-depth.js";
import { localSeoInputKey, parseLocalSeoInput } from "../../shared/local-seo-audit.js";
import { normalizeRenderedCrawlTarget } from "../../shared/rendered-crawl-scale.js";
import { resolvesToPrivateAddress } from "../../shared/url-safety.js";
import { auditAuthorizationStatus, betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { recordAccessEvent } from "../lib/access-events.js";
import { runD1BatchChunks } from "../lib/db.js";
import { json, jsonNoStore } from "../lib/http.js";
import { monitoringAccessForOwner } from "../lib/offers.js";
import { auditTemplateKey, templateSummary } from "../../shared/agency-kit.js";
import { reportRetentionDaysFor, saveAuditReportWithContext } from "../lib/report-data.js";
import { previousPagesForAudit, storePriceHistoryForAudit } from "../lib/verticals.js";
import { checkQuotaSet, quotaTargetKey, workerLargeCrawlId, requestNetworkHash } from "../lib/security.js";
import { hasFullReportAccess } from "../lib/plan-access.js";
import { teaseReport } from "../../shared/report-teaser.js";
import { apiAuditResponse, apiReportResponse, auditJobResponse, auditScheduleResponse } from "../lib/serializers.js";
import {
  clampScheduleInterval,
  cleanText,
  dayWindow,
  hourWindow,
  isSafeUuid,
  isoDaysFromDate,
  isoDaysFromNow,
  isoSecondsFromNow,
  normalizeEmail,
  parseJson,
  safeHostname
} from "../lib/text.js";
import { body, number, parseJsonBody, text, z } from "../lib/validation.js";
import { timedBrowser } from "../lib/spend-budget.js";
import { deliverApiWebhooks } from "../lib/webhooks.js";
import { deliverRankAlerts } from "../lib/rank-alerts.js";
import { hasRankMoves } from "../../shared/serp-insights.js";
import { deployAuditFinished } from "../lib/deploy-hooks.js";
import { autoEnableWeeklyCheck, insertAuditSchedule } from "../lib/audit-schedules.js";
import { nextScheduledRun } from "../lib/workspace-settings.js";
import { deliverFixPacksForReport, rerunPaidFixPacks } from "../lib/fix-pack-delivery.js";
import { sendAuditCompletedEmail } from "../lib/audit-emails.js";
import { isServedErrorReport } from "../../shared/served-error.js";
import { bingBacklinksForAudit, bingOrganicForAudit, submitFixedPagesToBing } from "../lib/bing-webmaster.js";
import { googleListingsForAudit, searchDataForAudit } from "../lib/google.js";
import { googleAdsAccountForAudit } from "../lib/google-ads.js";
import { microsoftAdsAccountForAudit } from "../lib/microsoft-ads.js";
import { openaiAdsAccountForAudit } from "../lib/openai-ads.js";
import { keywordIdeasForAudit, keywordVolumesForAudit } from "../lib/keyword-volumes.js";
import { poolSearchTerms } from "../lib/keyword-library.js";
import { linkProfile } from "../lib/link-graph.js";
import { alertProfileLostLinks, alertProfileNewLinks, linkStateFor } from "../lib/profile-lost-links.js";
import { addPaidBacklinks } from "../lib/backlinks.js";
import { webRiskForAudit } from "../lib/web-risk.js";
import { competitorCitationsForAudit, localCitationsForAudit } from "../lib/local-citations.js";
import { cruxHistoryForAudit } from "../lib/crux-history.js";
import { importHistoryForAudit } from "../lib/import-history.js";
import { localDepthForAudit } from "../lib/local-depth.js";
import { addRivalAuthority, localRankGridForAudit } from "../lib/local-rank-grid.js";
import { rankTrackingForAudit } from "../lib/rank-tracking.js";
import { pushGhlSummaryForHost } from "../lib/gohighlevel.js";
import { filterVisible } from "../lib/team-sites.js";
import { logServerError, runIsolatedSteps } from "../lib/server-errors.js";
import { selfAwareFetch } from "../lib/self-fetch.js";
import { hasFounderAccess, trustedAccessMode } from "../lib/founder-access.js";

const scalarInput = z.union([z.string(), z.number()]).nullish();
const listInput = z.union([z.string(), z.array(z.unknown())]).nullish();
const objectInput = z.record(z.string(), z.unknown()).nullish();

function fieldsOf(keys, schema) {
  return Object.fromEntries(keys.map((key) => [key, schema]));
}

const auditInputFields = {
  ...fieldsOf(["competitorUrls", "competitor_urls", "competitors"], listInput),
  ...fieldsOf(["extractionRules", "extraction_rules"], listInput),
  ...fieldsOf(["crawlSettings", "crawl_settings"], objectInput),
  ...fieldsOf(["backlinks", "backlinkRows", "backlink_rows", "backlinkCsv", "backlink_csv"], listInput),
  ...fieldsOf(["localSeo", "localSEO", "local_seo", "localSeoInput", "location"], objectInput),
  ...fieldsOf(
    [
      "businessName",
      "localBusinessName",
      "business_name",
      "phone",
      "localPhone",
      "phone_number",
      "address",
      "localAddress",
      "business_address",
      "googleBusinessProfileUrl",
      "gbpUrl",
      "gbp_url"
    ],
    scalarInput
  ),
  ...fieldsOf(
    [
      "localKeywords",
      "local_keywords",
      "citations",
      "citationRows",
      "citation_rows",
      "citationUrls",
      "citation_urls",
      "citationCsv",
      "citation_csv"
    ],
    listInput
  ),
  ...fieldsOf(
    [
      "keywordRows",
      "keyword_rows",
      "keywordRankRows",
      "keyword_rank_rows",
      "keywordCsv",
      "keyword_csv",
      "searchConsoleRows",
      "search_console_rows",
      "gscRows",
      "gsc_rows"
    ],
    listInput
  )
};

const AuditRunBody = body({
  url: z.string().nullish(),
  maxPages: number(),
  renderedCrawlTarget: number(),
  rendered_crawl_target: number(),
  crawlScaleTarget: number(),
  funnelKey: text(64),
  landingPath: text(500),
  template: text(20),
  ...auditInputFields
});

const AuditScheduleBody = body({
  url: z.string().nullish(),
  targetUrl: z.string().nullish(),
  maxPages: number(),
  intervalDays: number()
});

async function runPrivateAudit(request, env, ctx) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const parsed = await parseJsonBody(request, AuditRunBody);
  if (parsed.error) return json(parsed.error, 400);
  const body = parsed.data;

  let targetUrl;
  try {
    targetUrl = normalizeUrl(body.url || "");
  } catch {
    return json({ error: "Enter a valid public website URL." }, 400);
  }
  const publicUrlCheck = publicAuditUrlStatus(targetUrl);
  if (!publicUrlCheck.ok) {
    return json({ error: publicUrlCheck.error }, 400);
  }

  const competitorInput = parseAuditCompetitorUrls(body, targetUrl);
  if (!competitorInput.ok) {
    return jsonNoStore({ error: competitorInput.error }, 400);
  }
  const competitorUrls = competitorInput.urls;
  const backlinkInput = parseBacklinkRows(body, targetUrl, { allowPrivate: false });
  if (!backlinkInput.ok) {
    return jsonNoStore({ error: backlinkInput.error }, 400);
  }
  const backlinkRows = backlinkInput.rows;
  const localSeoInput = parseLocalSeoInput(body, targetUrl, { allowPrivate: false });
  if (!localSeoInput.ok) {
    return jsonNoStore({ error: localSeoInput.error }, 400);
  }
  const localSeo = localSeoInput.input;
  const keywordInput = parseKeywordRows(body, targetUrl, { allowPrivate: false });
  if (!keywordInput.ok) {
    return jsonNoStore({ error: keywordInput.error }, 400);
  }
  const keywordRows = keywordInput.rows;
  const extractionInput = parseExtractionRules(body.extractionRules ?? body.extraction_rules ?? []);
  if (!extractionInput.ok) {
    return jsonNoStore({ error: extractionInput.error }, 400);
  }
  const extractionRules = extractionInput.rules;
  const crawlInput = parseCrawlSettings(body.crawlSettings ?? body.crawl_settings ?? null, targetUrl);
  if (!crawlInput.ok) {
    return jsonNoStore({ error: crawlInput.error }, 400);
  }
  if (crawlInput.auth && !secretBoxConfigured(env)) {
    return jsonNoStore(
      { error: "Password-protected sites aren't available yet. Contact support to turn them on." },
      400
    );
  }
  const crawlSettings = crawlInput.settings;
  const reusedAuth =
    !crawlInput.auth && (body.crawlSettings ?? body.crawl_settings)?.reuseAuth === true
      ? await lastCrawlAuthSealed(env, access.ownerEmail, targetUrl)
      : "";
  const renderedCrawlTarget = normalizeRenderedCrawlTarget(
    body.renderedCrawlTarget || body.rendered_crawl_target || body.crawlScaleTarget || 0
  );
  const maxPages = clampPageLimit(body.maxPages || 10);

  const liteEligible =
    maxPages <= DEFAULT_CRAWL_PAGES &&
    !competitorUrls.length &&
    !backlinkRows.length &&
    !keywordRows.length &&
    !extractionRules.length &&
    !crawlSettingsActive(crawlSettings) &&
    !crawlInput.auth &&
    !localSeo?.enabled &&
    !renderedCrawlTarget;
  const authorization = await auditAuthorizationStatus(env, access, targetUrl, { allowLite: liteEligible });
  if (!authorization.ok) {
    return jsonNoStore(
      {
        error: authorization.error,
        code: authorization.code,
        site: authorization.site
      },
      authorization.status || 403
    );
  }
  await failStaleRunningAuditJobs(env, access.ownerEmail);
  const existingJob = await activeAuditJobForTarget(
    env,
    access,
    targetUrl,
    competitorUrls,
    backlinkRows,
    localSeo,
    keywordRows,
    renderedCrawlTarget,
    maxPages,
    extractionRules,
    crawlSettings
  );
  if (existingJob) {
    return jsonNoStore(
      {
        ok: true,
        mode: "queued",
        deduped: true,
        job: auditJobResponse(existingJob),
        jobId: existingJob.id,
        statusUrl: `/api/audit/jobs/${existingJob.id}`
      },
      202
    );
  }

  const activeCount = await activeAuditJobCount(env, access);
  if (activeCount >= 3) {
    return jsonNoStore(
      {
        error: "You already have 3 audits running. Wait for one to finish before starting another.",
        code: "AUDIT_JOBS_ACTIVE_LIMIT"
      },
      429
    );
  }

  const quota = await auditQuotaStatus(request, env, access, targetUrl, { lite: Boolean(authorization.lite) });
  if (!quota.ok) {
    return jsonNoStore({ error: quota.error, resetAt: quota.resetAt }, 429);
  }

  const job = await createAuditJob(env, access, targetUrl, maxPages, {
    competitorUrls,
    backlinkRows,
    localSeo,
    keywordRows,
    renderedCrawlTarget,
    extractionRules,
    crawlSettings,
    crawlAuth: crawlInput.auth,
    crawlAuthSealed: reusedAuth,
    template: auditTemplateKey(body.template)
  });
  await enqueueAuditJob(env, ctx, job.id, new URL(request.url).origin);
  await recordAccessEvent(env, {
    step: "audit_started",
    funnelKey: body.funnelKey || cleanText(request.headers.get("x-seofixkit-funnel-key") || "", 64),
    ownerEmail: access.ownerEmail || job.owner_email,
    source: access.accessMode === "founder-override" ? "founder-override" : "private-beta",
    landingPath: body.landingPath || cleanText(`/${job.target_host || "audit"}`, 500),
    request,
    metadata: { jobId: job.id, targetHost: job.target_host, maxPages: job.max_pages }
  });

  return jsonNoStore(
    {
      ok: true,
      mode: "queued",
      job: auditJobResponse(job),
      jobId: job.id,
      statusUrl: `/api/audit/jobs/${job.id}`
    },
    202
  );
}

async function listAuditSchedules(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);

  const rows = await env.WAITLIST_DB.prepare(
    `SELECT *
     FROM audit_schedules
     WHERE owner_email = ?
       AND status = 'active'
     ORDER BY updated_at DESC
     LIMIT 1000`
  )
    .bind(access.ownerEmail)
    .all();

  return jsonNoStore({
    ok: true,
    schedules: filterVisible(access, rows.results, (row) => row.target_host).map(auditScheduleResponse),
    monitoring: await monitoringAccessForOwner(env, access.ownerEmail, rows.results.length)
  });
}

async function createAuditSchedule(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const parsed = await parseJsonBody(request, AuditScheduleBody);
  if (parsed.error) return json(parsed.error, 400);
  const body = parsed.data;

  let targetUrl;
  try {
    targetUrl = normalizeUrl(body.url || body.targetUrl || "");
  } catch {
    return json({ error: "Enter a valid public website URL." }, 400);
  }
  const publicUrlCheck = publicAuditUrlStatus(targetUrl);
  if (!publicUrlCheck.ok) {
    return json({ error: publicUrlCheck.error }, 400);
  }

  const authorization = await auditAuthorizationStatus(env, access, targetUrl);
  if (!authorization.ok) {
    return jsonNoStore(
      {
        error: authorization.error,
        code: authorization.code,
        site: authorization.site
      },
      authorization.status || 403
    );
  }

  const existing = await env.WAITLIST_DB.prepare(
    `SELECT *
     FROM audit_schedules
     WHERE owner_email = ?
       AND target_url = ?
       AND status = 'active'
     LIMIT 1`
  )
    .bind(access.ownerEmail, targetUrl)
    .first();
  if (existing?.id) {
    return jsonNoStore({ ok: true, schedule: auditScheduleResponse(existing), deduped: true });
  }

  const count = await env.WAITLIST_DB.prepare(
    `SELECT COUNT(*) AS count
     FROM audit_schedules
     WHERE owner_email = ?
       AND status = 'active'`
  )
    .bind(access.ownerEmail)
    .first();
  const activeSchedules = Number(count?.count || 0);
  const monitoring = await monitoringAccessForOwner(env, access.ownerEmail, activeSchedules);
  if (!monitoring.limit) {
    return jsonNoStore(
      {
        error: "Weekly checks come with Pro and Agency Workspace. Choose one under Billing to turn them on.",
        code: "PLAN_REQUIRED",
        monitoring
      },
      402
    );
  }
  if (activeSchedules >= monitoring.limit) {
    return jsonNoStore(
      {
        error: `You already have ${monitoring.limit} active monitors. Pause one before adding another.`,
        code: "MONITORING_ENTITLEMENT_LIMIT",
        monitoring
      },
      429
    );
  }

  const now = new Date().toISOString();
  const intervalDays = clampScheduleInterval(body.intervalDays || 7);
  if (intervalDays < Number(monitoring.cadenceDays || 7)) {
    return jsonNoStore(
      {
        error: `This monitoring entitlement allows audits every ${monitoring.cadenceDays} days or slower.`,
        code: "MONITORING_CADENCE_LIMIT",
        monitoring
      },
      429
    );
  }
  const schedule = {
    id: crypto.randomUUID(),
    owner_email: access.ownerEmail,
    owner_session_hash: access.sessionHash || "",
    owner_invite_id: access.inviteId || "",
    access_mode: access.accessMode || "invite",
    target_url: targetUrl,
    target_host: safeHostname(targetUrl),
    max_pages: clampPageLimit(body.maxPages || 10),
    interval_days: intervalDays,
    status: "active",
    next_run_at: now,
    last_run_at: "",
    last_job_id: "",
    last_report_id: "",
    last_error: "",
    created_at: now,
    updated_at: now,
    paused_at: ""
  };

  await insertAuditSchedule(env, schedule);

  return jsonNoStore({
    ok: true,
    schedule: auditScheduleResponse(schedule),
    monitoring: {
      ...monitoring,
      activeCount: activeSchedules + 1,
      remaining: Math.max(0, monitoring.limit - activeSchedules - 1)
    }
  });
}

async function deleteAuditSchedule(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);

  const url = new URL(request.url);
  const id = decodeURIComponent(url.pathname.slice("/api/audit/schedules/".length));
  if (!isSafeUuid(id))
    return json({ error: "That monitor was not found. Refresh the page to see your current monitors." }, 404);
  const now = new Date().toISOString();
  const updated = await env.WAITLIST_DB.prepare(
    `UPDATE audit_schedules
     SET status = 'paused', paused_at = ?, updated_at = ?
     WHERE id = ?
       AND owner_email = ?
       AND status = 'active'`
  )
    .bind(now, now, id, access.ownerEmail)
    .run();
  if (Number(updated?.meta?.changes || 0) !== 1) {
    return json({ error: "That monitor was not found. Refresh the page to see your current monitors." }, 404);
  }
  return jsonNoStore({ ok: true, status: "paused", id });
}

const ScheduleClientsBody = body({
  clientEmails: z.unknown(),
  clientName: text(120),
  clientSummaryMode: z.enum(SUMMARY_MODES).nullish(),
  clientSummaryFallback: z.enum(SUMMARY_FALLBACKS).nullish()
});

async function updateScheduleClients(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const parsed = await parseJsonBody(request, ScheduleClientsBody);
  if (parsed.error) return json(parsed.error, 400);
  const id = decodeURIComponent(new URL(request.url).pathname.split("/").at(-2) || "");
  const notFound = () =>
    json({ error: "That monitor was not found. Refresh the page to see your current monitors." }, 404);
  if (!isSafeUuid(id)) return notFound();
  const schedule = await env.WAITLIST_DB.prepare(
    `SELECT * FROM audit_schedules WHERE id = ? AND owner_email = ? AND status = 'active' LIMIT 1`
  )
    .bind(id, access.ownerEmail)
    .first();
  if (!schedule) return notFound();
  const emails = parseClientEmails(parsed.data.clientEmails ?? []);
  if (!emails.ok) return jsonNoStore({ error: emails.error }, 400);
  if (emails.emails.length && !(await hasAgencyExtras(env, access.ownerEmail, access))) {
    return jsonNoStore(
      { error: "Sending reports to clients comes with Agency Workspace.", code: "AGENCY_REQUIRED" },
      402
    );
  }
  const summaryMode = parsed.data.clientSummaryMode ?? scheduleClientResponse(schedule).clientSummaryMode;
  const summaryFallback = parsed.data.clientSummaryFallback ?? scheduleClientResponse(schedule).clientSummaryFallback;
  if (summaryMode !== "off" && !(await hasAgencyWorkspace(env, access.ownerEmail, access))) {
    return jsonNoStore({ error: "Client summaries come with Agency Workspace.", code: "AGENCY_REQUIRED" }, 402);
  }
  const suppressed = await suppressedClientEmails(env, access.ownerEmail, emails.emails);
  const existing = clientRecipients(schedule);
  const merged = mergeRecipients(existing, emails.emails, suppressed);
  const recipients = [
    ...merged,
    ...existing.filter((item) => item.unsubscribedAt && !emails.emails.includes(item.email))
  ];
  const now = new Date().toISOString();
  await env.WAITLIST_DB.batch([
    env.WAITLIST_DB.prepare(
      `UPDATE audit_schedules SET client_emails_json = ?, client_name = ?, client_summary_mode = ?,
        client_summary_fallback = ?, updated_at = ? WHERE id = ?`
    ).bind(JSON.stringify(recipients), parsed.data.clientName || "", summaryMode, summaryFallback, now, id),
    ...clientTokenStatements(env, schedule, recipients, now)
  ]);
  return jsonNoStore({
    ok: true,
    schedule: auditScheduleResponse({
      ...schedule,
      client_emails_json: JSON.stringify(recipients),
      client_name: parsed.data.clientName || "",
      client_summary_mode: summaryMode,
      client_summary_fallback: summaryFallback
    })
  });
}

async function activeAuditJobForTarget(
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

function lastCrawlSettingsRow(env, ownerEmail, targetUrl) {
  return env.WAITLIST_DB.prepare(
    `SELECT crawl_settings_json, crawl_auth_sealed FROM audit_jobs
     WHERE owner_email = ? AND target_url = ? AND (crawl_settings_json != '' OR crawl_auth_sealed != '')
     ORDER BY created_at DESC LIMIT 1`
  )
    .bind(ownerEmail, targetUrl)
    .first();
}

async function lastCrawlAuthSealed(env, ownerEmail, targetUrl) {
  return (await lastCrawlSettingsRow(env, ownerEmail, targetUrl))?.crawl_auth_sealed || "";
}

const crawlAuthAad = (row) => `crawl-auth:${row.owner_email}:${row.target_url}`;

async function crawlAuthFor(env, row) {
  if (!row.crawl_auth_sealed) return null;
  try {
    return await openJson(env, row.crawl_auth_sealed, crawlAuthAad(row));
  } catch (error) {
    throw new Error("The saved staging password can't be read any more. Run the audit again with the password.", {
      cause: error
    });
  }
}

async function activeAuditJobCount(env, access) {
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

async function createAuditJob(env, access, targetUrl, maxPages, options = {}) {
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

async function persistBacklinkImportHistory(env, access, targetUrl, rows = []) {
  if (!rows.length) return;
  const now = new Date().toISOString();
  const targetHost = safeHostname(targetUrl);
  const batchId = workerLargeCrawlId("bli");
  const statements = [
    env.WAITLIST_DB.prepare(
      `INSERT INTO backlink_import_batches
        (id, owner_email, target_host, source, row_count, live_count, lost_count, risky_count, imported_at, created_at)
       VALUES (?, ?, ?, 'audit-import', ?, 0, 0, 0, ?, ?)`
    ).bind(batchId, access.ownerEmail, targetHost, rows.length, now, now),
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

async function persistKeywordImportHistory(env, access, targetUrl, rows = []) {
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

async function runDueAuditSchedules(env) {
  const now = new Date().toISOString();
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT *
     FROM audit_schedules
     WHERE status = 'active'
       AND next_run_at <= ?
     ORDER BY next_run_at ASC
     LIMIT ?`
  )
    .bind(now, SCHEDULES_PER_TICK)
    .all();

  const queue = [...rows.results];
  const tick = { queueDown: false };
  const lane = async () => {
    while (queue.length) await runAuditSchedule(env, queue.shift(), { tick });
  };
  await Promise.all(Array.from({ length: Math.min(SCHEDULE_LANES, queue.length) }, lane));
}

const SCHEDULES_PER_TICK = 60;
const SCHEDULE_LANES = 6;

export const SCHEDULE_PLAN_PAUSED =
  "Paused: this site is over your plan's weekly check limit. Upgrade or turn off weekly checks on another site.";

async function scheduleWithinPlan(env, schedule) {
  if (await hasFounderAccess(env, schedule.owner_email, schedule.access_mode)) return true;
  const monitoring = await monitoringAccessForOwner(env, schedule.owner_email);
  const ahead = await env.WAITLIST_DB.prepare(
    `SELECT COUNT(*) AS count FROM audit_schedules WHERE owner_email = ? AND status = 'active' AND
      (created_at < ? OR (created_at = ? AND id < ?))`
  )
    .bind(schedule.owner_email, schedule.created_at, schedule.created_at, schedule.id)
    .first();
  return Number(ahead?.count || 0) < Number(monitoring.limit || 0);
}

async function runAuditSchedule(env, schedule, { tick = null } = {}) {
  if (!schedule?.id) return null;
  const now = new Date().toISOString();
  if (!(await scheduleWithinPlan(env, schedule))) {
    await env.WAITLIST_DB.prepare(
      `UPDATE audit_schedules SET last_error = ?, next_run_at = ?, updated_at = ? WHERE id = ?`
    )
      .bind(SCHEDULE_PLAN_PAUSED, isoDaysFromDate(now, 1), now, schedule.id)
      .run();
    return { skipped: "plan" };
  }
  const access = {
    ownerEmail: schedule.owner_email,
    sessionHash: schedule.owner_session_hash || "",
    inviteId: schedule.owner_invite_id || "",
    accessMode: await trustedAccessMode(env, schedule.owner_email, schedule.access_mode || "schedule")
  };

  const lastRules = await env.WAITLIST_DB.prepare(
    `SELECT extraction_rules_json FROM audit_jobs
     WHERE owner_email = ? AND target_url = ? AND extraction_rules_json != '[]'
     ORDER BY created_at DESC LIMIT 1`
  )
    .bind(access.ownerEmail, schedule.target_url)
    .first();
  const extractionRules = parseJson(lastRules?.extraction_rules_json, []);
  const lastCrawl = await lastCrawlSettingsRow(env, access.ownerEmail, schedule.target_url);
  const crawlSettings = parseJson(lastCrawl?.crawl_settings_json, null);
  const existing = await activeAuditJobForTarget(
    env,
    access,
    schedule.target_url,
    [],
    [],
    {},
    [],
    0,
    schedule.max_pages || 10,
    extractionRules,
    crawlSettings
  );
  if (existing?.id) {
    const retryAt = isoDaysFromDate(now, 1);
    await env.WAITLIST_DB.prepare(
      `UPDATE audit_schedules
       SET last_error = ?, next_run_at = ?, updated_at = ?
       WHERE id = ?`
    )
      .bind("Skipped because an audit is already queued or running for this URL.", retryAt, now, schedule.id)
      .run();
    return null;
  }

  try {
    const job = await createAuditJob(env, access, schedule.target_url, clampPageLimit(schedule.max_pages || 10), {
      scheduleId: schedule.id,
      extractionRules,
      crawlSettings,
      crawlAuthSealed: lastCrawl?.crawl_auth_sealed || ""
    });
    await env.WAITLIST_DB.prepare(
      `UPDATE audit_schedules
       SET last_run_at = ?, last_job_id = ?, last_error = NULL, next_run_at = max(next_run_at, ?), updated_at = ?
       WHERE id = ?`
    )
      .bind(now, job.id, isoDaysFromDate(now, 1), now, schedule.id)
      .run();
    await enqueueAuditJob(env, null, job.id, String(env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com"), { tick });
    return job.id;
  } catch (error) {
    const retryAt = isoDaysFromDate(now, 1);
    await env.WAITLIST_DB.prepare(
      `UPDATE audit_schedules
       SET last_error = ?, next_run_at = ?, updated_at = ?
       WHERE id = ?`
    )
      .bind(cleanText(error?.message || "Scheduled audit failed.", 260), retryAt, new Date().toISOString(), schedule.id)
      .run();
    return null;
  }
}

async function rerunFixPackAudits(env, options = {}) {
  const appOrigin = String(env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com");
  return rerunPaidFixPacks(env, {
    ...options,
    startAudit: async (fixRequest) => {
      const original = await env.WAITLIST_DB.prepare(`SELECT max_pages FROM audit_jobs WHERE report_id = ? LIMIT 1`)
        .bind(fixRequest.report_id)
        .first();
      const job = await createAuditJob(
        env,
        { ownerEmail: fixRequest.owner_email, accessMode: "schedule" },
        fixRequest.target_url,
        clampPageLimit(original?.max_pages || DEFAULT_CRAWL_PAGES)
      );
      await enqueueAuditJob(env, null, job.id, appOrigin);
      return job;
    }
  });
}

const AUDIT_JOB_RUNNING_STALE_MINUTES = 20;

const AUDIT_JOB_QUEUED_STALE_MINUTES = 10;

const BROWSER_BUSY_RETRY_SECONDS = 60;
const BROWSER_BUSY_RAW_AFTER_SECONDS = 10 * 60;
const AUDIT_CHUNK_MS = 8 * 60 * 1000;

/** @param {string} jobId */
function auditCheckpointKey(jobId) {
  return `audit-checkpoints/${jobId}.json`;
}

async function readAuditCheckpoint(env, jobId) {
  if (!env.REPORTS) return null;
  const object = await env.REPORTS.get(auditCheckpointKey(jobId));
  return object ? parseJson(await object.text(), null) : null;
}

async function gatherAuditInputs(env, row, { competitorUrls, importedBacklinkRows, importedKeywordRows }) {
  const [searchData, bingBacklinks, bingOrganic, links, webRisk, googleListings] = await Promise.all([
    searchDataForAudit(env, row),
    importedBacklinkRows.length ? null : bingBacklinksForAudit(env, row),
    bingOrganicForAudit(env, row).catch(() => null),
    linkProfile(env, row.target_url, competitorUrls),
    webRiskForAudit(env, row),
    googleListingsForAudit(env, row).catch(() => null)
  ]);
  const [previous, siteProfile, storePriceHistory] = await Promise.all([
    previousPagesForAudit(env, row).catch(() => ({ verticalPages: [], cacheStates: [] })),
    siteProfileFor(env, row.owner_email, row.target_url),
    storePriceHistoryForAudit(env, row).catch(() => [])
  ]);
  await addPaidBacklinks(env, row, competitorUrls, links, { bingRows: bingBacklinks?.rows || [] });
  const host = safeHostname(row.target_url).replace(/^www\./, "");
  await poolSearchTerms(env, {
    ownerEmail: row.owner_email,
    host,
    market: host ? await siteMarket(env, row.owner_email, host) : "",
    rows: searchData.keywordRows
  }).catch((error) => console.error("Search term pooling failed", error));
  const keywordInput = { keywordRows: importedKeywordRows, searchConsoleRows: searchData.keywordRows };
  const localSeo = parseJson(row.local_seo_input_json, { enabled: false });
  const adsKeywordRows = importedKeywordRows.length ? importedKeywordRows : searchData.keywordRows;
  const [
    keywordVolumes,
    keywordIdeas,
    rankTracking,
    localRankGrid,
    localCitations,
    adsAccount,
    microsoftAdsAccount,
    openaiAdsAccount,
    cruxHistory,
    importHistory
  ] = await Promise.all([
    keywordVolumesForAudit(env, row, keywordInput),
    keywordIdeasForAudit(env, row, keywordInput),
    rankTrackingForAudit(env, row, { ...keywordInput, competitorUrls }),
    localRankGridForAudit(env, row, { ...keywordInput, localSeo }),
    localCitationsForAudit(env, row, { localSeo }),
    googleAdsAccountForAudit(env, row, { keywordRows: adsKeywordRows }).catch(() => null),
    microsoftAdsAccountForAudit(env, row, { keywordRows: adsKeywordRows }).catch(() => null),
    openaiAdsAccountForAudit(env, row).catch(() => null),
    cruxHistoryForAudit(env, row, { competitorUrls }).catch(() => null),
    importHistoryForAudit(env, row, {
      backlinks: importedBacklinkRows.length > 0,
      keywords: importedKeywordRows.length > 0
    })
  ]);
  const citationGap = await competitorCitationsForAudit(env, row, { localSeo, localRankGrid, localCitations }).catch(
    () => null
  );
  if (citationGap) {
    localCitations.gap = citationGap.status === "ready" ? citationGap : null;
    localCitations.warnings = [...(localCitations.warnings || []), ...(citationGap.warnings || [])];
  }
  const localDepth = await localDepthForAudit(env, row, { localSeo, localRankGrid, googleListings }).catch(() => null);
  if (localRankGrid?.status === "ready") await addRivalAuthority(env, localRankGrid).catch(() => {});
  return {
    searchData,
    bingBacklinks,
    bingOrganic: bingOrganic?.bingOrganic || null,
    links,
    localDepth,
    keywordVolumes,
    keywordIdeas,
    rankTracking,
    localRankGrid,
    localCitations,
    adsAccount,
    microsoftAdsAccount,
    openaiAdsAccount,
    cruxHistory,
    importHistory,
    webRisk,
    googleListings,
    previousVerticalPages: previous.verticalPages,
    previousCacheStates: previous.cacheStates,
    siteProfile,
    storePriceHistory
  };
}
function auditOptionsFromInputs(inputs, row, { importedBacklinkRows, importedKeywordRows }) {
  const { searchData, bingBacklinks, links, keywordVolumes, keywordIdeas, rankTracking, localRankGrid } = inputs;
  return {
    linkProfile: links,
    webRisk: inputs.webRisk || null,
    rankTracking,
    localRankGrid,
    localCitations: inputs.localCitations,
    backlinkRows: importedBacklinkRows.length ? importedBacklinkRows : bingBacklinks?.rows || [],
    backlinkSource: importedBacklinkRows.length || !bingBacklinks?.rows.length ? "self-serve-import" : "bing-webmaster",
    localSeo: parseJson(row.local_seo_input_json, { enabled: false }),
    googleListings: inputs.googleListings,
    localDepth: inputs.localDepth || null,
    keywordRows: importedKeywordRows.length ? importedKeywordRows : searchData.keywordRows,
    searchPerformance: searchData.searchPerformance,
    bingOrganic: inputs.bingOrganic || null,
    searchOpportunities: searchData.searchOpportunities,
    searchConsolePageKeys: searchData.searchConsolePageKeys,
    searchQualityPages: searchData.searchQualityPages || null,
    consentGapData: searchData.consentGapData || null,
    keywordVolumes,
    keywordIdeas,
    adsAccount: inputs.adsAccount || null,
    microsoftAdsAccount: inputs.microsoftAdsAccount || null,
    openaiAdsAccount: inputs.openaiAdsAccount || null,
    cruxHistory: inputs.cruxHistory || null,
    importHistory: inputs.importHistory || null,
    discoverNews: searchData.discoverNews || null,
    visualSearch: searchData.visualSearch || null,
    previousVerticalPages: inputs.previousVerticalPages || [],
    previousCacheStates: inputs.previousCacheStates || [],
    siteProfile: inputs.siteProfile || null,
    storePriceHistory: inputs.storePriceHistory || []
  };
}

const AUDITS_RUNNING_PER_OWNER = 2;
const OWNER_BUSY_RETRY_SECONDS = 20;

const AUDIT_JOB_TIMEOUT_MESSAGE = "The audit timed out before finishing. Run it again.";

async function failStaleRunningAuditJobs(env, ownerEmail = "") {
  const cutoff = isoSecondsFromNow(-AUDIT_JOB_RUNNING_STALE_MINUTES * 60);
  let where = `status = 'running' AND started_at IS NOT NULL AND started_at < ?`;
  const params = [cutoff];
  if (ownerEmail) {
    where += " AND owner_email = ?";
    params.push(ownerEmail);
  }
  const rows = await env.WAITLIST_DB.prepare(`SELECT id, schedule_id FROM audit_jobs WHERE ${where} LIMIT 25`)
    .bind(...params)
    .all();
  let failedCount = 0;
  for (const job of rows.results) {
    const now = new Date().toISOString();
    const updated = await env.WAITLIST_DB.prepare(
      `UPDATE audit_jobs
       SET status = 'failed', error = ?, completed_at = ?, updated_at = ?
       WHERE id = ? AND status = 'running' AND started_at < ?`
    )
      .bind(AUDIT_JOB_TIMEOUT_MESSAGE, now, now, job.id, cutoff)
      .run();
    if (Number(updated?.meta?.changes || 0) !== 1) continue;
    failedCount += 1;
    if (job.schedule_id) {
      await env.WAITLIST_DB.prepare(
        `UPDATE audit_schedules SET last_error = ?, next_run_at = ?, updated_at = ? WHERE id = ?`
      )
        .bind(AUDIT_JOB_TIMEOUT_MESSAGE, isoDaysFromDate(now, 1), now, job.schedule_id)
        .run();
    }
  }
  return failedCount;
}

const AUDIT_JOB_QUEUED_MAX_AGE_HOURS = 12;
const QUEUED_RESENDS_PER_TICK = 20;
const AUDIT_QUEUE_EXPIRED_MESSAGE =
  "This audit never started because our audit queue was unavailable for too long. Run it again.";

async function failExpiredQueuedAuditJobs(env) {
  const cutoff = isoSecondsFromNow(-AUDIT_JOB_QUEUED_MAX_AGE_HOURS * 60 * 60);
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT id, schedule_id FROM audit_jobs
     WHERE status = 'queued' AND COALESCE(updated_at, created_at) < ?
     ORDER BY created_at ASC
     LIMIT 25`
  )
    .bind(cutoff)
    .all();
  let failed = 0;
  for (const job of rows.results) {
    const now = new Date().toISOString();
    const updated = await env.WAITLIST_DB.prepare(
      `UPDATE audit_jobs SET status = 'failed', error = ?, completed_at = ?, updated_at = ?
       WHERE id = ? AND status = 'queued'`
    )
      .bind(AUDIT_QUEUE_EXPIRED_MESSAGE, now, now, job.id)
      .run();
    if (Number(updated?.meta?.changes || 0) !== 1) continue;
    failed += 1;
    await env.REPORTS?.delete(auditCheckpointKey(job.id)).catch(() => {});
    if (job.schedule_id) {
      await env.WAITLIST_DB.prepare(
        `UPDATE audit_schedules SET last_error = ?, next_run_at = ?, updated_at = ? WHERE id = ?`
      )
        .bind(AUDIT_QUEUE_EXPIRED_MESSAGE, isoDaysFromDate(now, 1), now, job.schedule_id)
        .run();
    }
  }
  return failed;
}

async function resumeStaleQueuedAuditJobs(env, context = {}) {
  await failExpiredQueuedAuditJobs(env);
  if (!env.AUDIT_QUEUE) return 0;
  const cutoff = isoSecondsFromNow(-AUDIT_JOB_QUEUED_STALE_MINUTES * 60);
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT id FROM audit_jobs
     WHERE status = 'queued' AND COALESCE(enqueued_at, created_at) < ?
     ORDER BY COALESCE(enqueued_at, created_at) ASC
     LIMIT ?`
  )
    .bind(cutoff, QUEUED_RESENDS_PER_TICK)
    .all();
  const tick = { queueDown: false };
  let resumed = 0;
  for (const job of rows.results) {
    if (!(await enqueueAuditJob(env, null, job.id, context.appOrigin || "https://seofixkit.com", { tick }))) break;
    resumed += 1;
  }
  return resumed;
}

const AUDIT_QUEUE_SEND_RETRY_MS = [200, 800];

const queueSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function sendWithBackoff(send, { delays = AUDIT_QUEUE_SEND_RETRY_MS, sleep = queueSleep } = {}) {
  let lastError = null;
  for (let attempt = 0; attempt <= delays.length; attempt += 1) {
    if (attempt) await sleep(delays[attempt - 1]);
    try {
      await send();
      return { ok: true, attempts: attempt + 1 };
    } catch (error) {
      lastError = error;
    }
  }
  return { ok: false, attempts: delays.length + 1, error: lastError };
}

async function sendAuditQueueMessage(env, message, sendOptions, options = {}) {
  if (!env.AUDIT_QUEUE) return false;
  const enqueuedAt = new Date().toISOString();
  await env.WAITLIST_DB.prepare(`UPDATE audit_jobs SET enqueued_at = ? WHERE id = ?`)
    .bind(enqueuedAt, message.jobId)
    .run()
    .catch((/** @type {unknown} */ error) => console.error("Audit queue marker was not saved", error));
  const sent = await sendWithBackoff(() => env.AUDIT_QUEUE.send({ ...message, enqueuedAt }, sendOptions), options);
  if (!sent.ok) await logServerError(env, `audit-queue:${message.jobId}`, sent.error, "QUEUE");
  return sent.ok;
}

async function enqueueAuditJob(env, ctx, jobId, appOrigin, { tick = null, sleep } = {}) {
  if (!env.AUDIT_QUEUE) {
    const processing = processAuditJob(env, jobId, { appOrigin });
    if (ctx?.waitUntil) ctx.waitUntil(processing);
    else await processing;
    return true;
  }
  if (tick?.queueDown) return false;
  const sent = await sendAuditQueueMessage(env, { kind: "audit-job", jobId, appOrigin }, undefined, { sleep });
  if (!sent && tick) tick.queueDown = true;
  return sent;
}

const PROGRESS_WRITE_MS = 4000;

function auditProgressRecorder(env, jobId) {
  let lastWrite = 0;
  return (/** @type {number} */ pagesDone) => {
    const now = Date.now();
    if (now - lastWrite < PROGRESS_WRITE_MS) return;
    lastWrite = now;
    env.WAITLIST_DB.prepare(`UPDATE audit_jobs SET progress_pages = ? WHERE id = ? AND status = 'running'`)
      .bind(pagesDone, jobId)
      .run()
      .catch((/** @type {unknown} */ error) => console.error("Audit progress write failed", jobId, error));
  };
}

function auditFindingsRecorder(env, jobId) {
  let lastWrite = -Infinity;
  return (/** @type {{ critical: number, warning: number }} */ found) => {
    const now = Date.now();
    if (now - lastWrite < PROGRESS_WRITE_MS) return;
    lastWrite = now;
    env.WAITLIST_DB.prepare(
      `UPDATE audit_jobs SET progress_critical = ?, progress_warnings = ? WHERE id = ? AND status = 'running'`
    )
      .bind(found.critical, found.warning, jobId)
      .run()
      .catch((/** @type {unknown} */ error) => console.error("Audit findings progress write failed", jobId, error));
  };
}

async function processAuditJob(env, jobId, context = {}) {
  if (!isSafeUuid(jobId)) return;

  const startedAt = new Date().toISOString();
  const claimed = await env.WAITLIST_DB.prepare(
    `UPDATE audit_jobs
     SET status = 'running', started_at = ?, updated_at = ?
     WHERE id = ? AND status = 'queued'
       AND (SELECT count(*) FROM audit_jobs AS busy
            WHERE busy.owner_email = audit_jobs.owner_email AND busy.status = 'running') < ?`
  )
    .bind(startedAt, startedAt, jobId, AUDITS_RUNNING_PER_OWNER)
    .run();
  if (Number(claimed?.meta?.changes || 0) !== 1) {
    const waiting = await env.WAITLIST_DB.prepare(`SELECT status, enqueued_at FROM audit_jobs WHERE id = ? LIMIT 1`)
      .bind(jobId)
      .first();
    const duplicate = Boolean(context.enqueuedAt && waiting?.enqueued_at && context.enqueuedAt !== waiting.enqueued_at);
    if (waiting?.status === "queued" && !duplicate) {
      await sendAuditQueueMessage(
        env,
        {
          kind: "audit-job",
          jobId,
          appOrigin: context.appOrigin || "https://seofixkit.com",
          ...(context.busySince ? { busySince: context.busySince } : {})
        },
        { delaySeconds: OWNER_BUSY_RETRY_SECONDS }
      );
    }
    return;
  }

  const row = await env.WAITLIST_DB.prepare(`SELECT * FROM audit_jobs WHERE id = ? LIMIT 1`).bind(jobId).first();
  if (!row?.id) return;

  try {
    if (await (context.privateAddressResolver || resolvesToPrivateAddress)(new URL(row.target_url).hostname)) {
      throw new Error("This URL points at a private or internal address and cannot be audited.");
    }
    const importedKeywordRows = parseJson(row.keyword_rows_json, []);
    const importedBacklinkRows = parseJson(row.backlink_rows_json, []);
    const competitorUrls = parseJson(row.competitor_urls_json, []);
    const checkpoint = await readAuditCheckpoint(env, jobId);
    const inputsPending = checkpoint?.inputs
      ? Promise.resolve(checkpoint.inputs)
      : gatherAuditInputs(env, row, { competitorUrls, importedBacklinkRows, importedKeywordRows });
    const rawHtmlOnly =
      checkpoint?.rawHtmlOnly === true ||
      Boolean(context.busySince && context.busySince <= isoSecondsFromNow(-BROWSER_BUSY_RAW_AFTER_SECONDS));
    const lateOptions = inputsPending.then((inputs) =>
      auditOptionsFromInputs(inputs, row, { importedBacklinkRows, importedKeywordRows })
    );
    lateOptions.catch(() => {});
    const report = await (context.runAudit || auditUrl)(row.target_url, env, {
      crawlResume: checkpoint?.crawl || null,
      crawlStopAt: env.REPORTS ? Date.now() + (context.chunkMs ?? AUDIT_CHUNK_MS) : 0,
      maxPages: clampPageLimit(row.max_pages || 10),
      onProgress: auditProgressRecorder(env, jobId),
      onFindings: auditFindingsRecorder(env, jobId),
      appOrigin: context.appOrigin || "https://seofixkit.com",
      competitorUrls,
      extractionRules: parseJson(row.extraction_rules_json, []),
      contentPolicy: await contentPolicyFor(env, row.owner_email, row.target_host),
      crawlSettings: parseJson(row.crawl_settings_json, null),
      crawlAuth: await crawlAuthFor(env, row),
      renderedCrawlTarget: row.rendered_crawl_target || 0,
      ...(rawHtmlOnly ? { rawHtmlOnly: true } : {}),
      lateOptions
    });
    const inputs = await inputsPending;
    const {
      searchData,
      bingBacklinks,
      links,
      keywordVolumes,
      keywordIdeas,
      rankTracking,
      localRankGrid,
      localCitations,
      adsAccount,
      microsoftAdsAccount
    } = inputs;
    if (report?.checkpoint) {
      await env.REPORTS.put(
        auditCheckpointKey(jobId),
        checkpointJson({ inputs, crawl: report.checkpoint, ...(rawHtmlOnly ? { rawHtmlOnly: true } : {}) })
      );
      await env.WAITLIST_DB.prepare(
        `UPDATE audit_jobs SET status = 'queued', started_at = NULL, updated_at = ? WHERE id = ? AND status = 'running'`
      )
        .bind(new Date().toISOString(), jobId)
        .run();
      await sendAuditQueueMessage(env, {
        kind: "audit-job",
        jobId,
        appOrigin: context.appOrigin || "https://seofixkit.com"
      });
      return;
    }
    await env.REPORTS?.delete(auditCheckpointKey(jobId)).catch(() => {});
    const dataWarnings = [
      ...searchData.warnings,
      ...(bingBacklinks?.warnings || []),
      ...(keywordVolumes?.warnings || []),
      ...(keywordIdeas?.warnings || []),
      ...(links?.warnings || []),
      ...(rankTracking?.warnings || []),
      ...(localRankGrid?.warnings || []),
      ...(localCitations?.warnings || []),
      ...(adsAccount?.warnings || []),
      ...(microsoftAdsAccount?.warnings || []),
      ...(inputs.openaiAdsAccount?.warnings || []),
      ...(inputs.cruxHistory?.warnings || [])
    ];
    if (dataWarnings.length && Array.isArray(report?.warnings)) report.warnings.push(...dataWarnings);
    if (row.audit_template && report) report.auditTemplate = templateSummary(row.audit_template, report);
    const stillWanted = await env.WAITLIST_DB.prepare(`SELECT id FROM audit_jobs WHERE id = ? LIMIT 1`)
      .bind(jobId)
      .first();
    if (!stillWanted?.id) return;
    const saved = await saveAuditReportWithContext(
      report,
      env,
      {
        ownerEmail: row.owner_email,
        sessionHash: row.owner_session_hash || "",
        inviteId: row.owner_invite_id || null,
        accessMode: row.access_mode || "invite"
      },
      context.appOrigin || "https://seofixkit.com",
      { jobId }
    );
    if (!saved) return;
    const completedAt = new Date().toISOString();
    const completed = await env.WAITLIST_DB.prepare(
      `UPDATE audit_jobs
       SET status = 'completed', report_id = ?, error = NULL, completed_at = ?, updated_at = ?
       WHERE id = ?`
    )
      .bind(saved.id, completedAt, completedAt, jobId)
      .run();
    if (Number(completed?.meta?.changes || 0) !== 1) return;
    await runPostAuditSteps(env, { jobId, row, saved, completedAt, rankTracking, context });
  } catch (error) {
    // upstream: https://developers.cloudflare.com/browser-run/limits/ — Cloudflare's browser concurrency limits are transient, so requeue instead of failing.
    const busySince = context.busySince || new Date().toISOString();
    if (error?.code === "BROWSER_BUSY" && busySince > isoSecondsFromNow(-2 * 60 * 60)) {
      await env.WAITLIST_DB.prepare(
        `UPDATE audit_jobs
         SET status = 'queued', started_at = NULL, error = NULL, updated_at = ?,
             busy_retries = busy_retries + 1, busy_since = COALESCE(busy_since, ?)
         WHERE id = ? AND status = 'running'`
      )
        .bind(new Date().toISOString(), busySince, jobId)
        .run();
      await sendAuditQueueMessage(
        env,
        { kind: "audit-job", jobId, appOrigin: context.appOrigin || "https://seofixkit.com", busySince },
        { delaySeconds: BROWSER_BUSY_RETRY_SECONDS }
      );
      return;
    }
    const completedAt = new Date().toISOString();
    const message =
      error?.code === "BROWSER_BUSY"
        ? "Our audit browsers stayed busy for two hours, so this audit stopped. Run it again."
        : cleanText(
            await friendlyCheckError(error, {
              env,
              where: `audit-job:${jobId}`,
              fallback: "The audit failed. Try another URL."
            }),
            260
          );
    const failed = await env.WAITLIST_DB.prepare(
      `UPDATE audit_jobs
       SET status = 'failed', error = ?, completed_at = ?, updated_at = ?
       WHERE id = ? AND status = 'running'`
    )
      .bind(message, completedAt, completedAt, jobId)
      .run();
    if (Number(failed?.meta?.changes || 0) !== 1) {
      console.error("Audit finished, but a step after saving the report failed", jobId, error);
      return;
    }
    await env.REPORTS?.delete(auditCheckpointKey(jobId)).catch(() => {});
    if (row.schedule_id) {
      await env.WAITLIST_DB.prepare(
        `UPDATE audit_schedules
         SET last_error = ?, next_run_at = ?, updated_at = ?
         WHERE id = ?`
      )
        .bind(message, isoDaysFromDate(completedAt, 1), completedAt, row.schedule_id)
        .run();
    }
    await deliverApiWebhooks(env, row.owner_email, "audit.failed", {
      audit: apiAuditResponse({
        ...row,
        status: "failed",
        error: message,
        completed_at: completedAt,
        updated_at: completedAt
      }),
      error: message
    });
  }
}

/** @description Drafts the client summary for a scheduled report and tells the agency when there is one to review. In
 * review mode with clients to email (`hold`), the agency is told even when there is no summary, because the site was
 * unreachable or the draft failed, since the report email waits for them either way.
 */
async function draftClientSummaryStep(env, { schedule, report, appOrigin, hold = false }) {
  if (!["review", "publish"].includes(schedule.client_summary_mode)) return null;
  const unreachable = isServedErrorReport(report);
  const { draftScheduledSummary } = await import("./agency.js");
  const drafted = unreachable
    ? null
    : await draftScheduledSummary(env, { schedule, report }).catch(async (error) => {
        await logServerError(env, "post-audit:clientSummary", error);
        return null;
      });
  const toReview = drafted && !drafted.published;
  if (toReview || (hold && !drafted && (await hasAgencyWorkspace(env, schedule.owner_email)))) {
    const message = summaryReviewMessage({
      clientName: schedule.client_name || "",
      host: schedule.target_host || safeHostname(report.url || ""),
      headline: drafted?.summary.headline || "",
      reviewUrl: `${appOrigin}/beta/reports/${encodeURIComponent(report.id)}#client-summary`,
      held: hold,
      fallback: schedule.client_summary_fallback === "skip" ? "skip" : "send",
      missing: drafted ? "" : unreachable ? "unreachable" : "unfinished"
    });
    await sendWorkerEmail(env, { to: schedule.owner_email, ...message }).catch((error) =>
      logServerError(env, "post-audit:clientSummaryEmail", error)
    );
  }
  return drafted;
}

async function runPostAuditSteps(env, { jobId, row, saved, completedAt, rankTracking, context }) {
  const appOrigin = context.appOrigin || "https://seofixkit.com";
  let schedule = null;
  let autoSchedule = null;
  let fullAccess = false;
  let deploy = null;
  const completedAudit = apiAuditResponse({
    ...row,
    status: "completed",
    report_id: saved.id,
    completed_at: completedAt,
    updated_at: completedAt
  });
  const steps = [];
  if (row.schedule_id) {
    steps.push(
      [
        "loadSchedule",
        async () => {
          schedule = await env.WAITLIST_DB.prepare(`SELECT * FROM audit_schedules WHERE id = ? LIMIT 1`)
            .bind(row.schedule_id)
            .first();
        }
      ],
      [
        "clientReports",
        async () => {
          if (!schedule) return;
          const recipients = activeRecipients(schedule).length;
          const hold = schedule.client_summary_mode === "review" && recipients > 0;
          const drafted = await draftClientSummaryStep(env, { schedule, report: saved, appOrigin, hold });
          if (!recipients) return;
          if (hold && !drafted?.published) {
            await holdClientReport(env, schedule, saved.id, completedAt);
            return;
          }
          await deliverClientReport(env, {
            schedule,
            report: saved,
            appOrigin,
            summary: drafted?.published ? await publishedClientSummary(env, saved.id, drafted.language) : null
          });
        }
      ],
      [
        "scheduleUpdate",
        async () => {
          const fallbackNext = isoDaysFromDate(completedAt, Number(schedule?.interval_days || 7));
          const nextRun = schedule
            ? await nextScheduledRun(env, schedule, fallbackNext).catch(async (error) => {
                await logServerError(env, `post-audit:nextScheduledRun`, error);
                return fallbackNext;
              })
            : fallbackNext;
          await env.WAITLIST_DB.prepare(
            `UPDATE audit_schedules
             SET last_report_id = ?, last_error = NULL, next_run_at = ?, updated_at = ?
             WHERE id = ?`
          )
            .bind(saved.id, nextRun, completedAt, row.schedule_id)
            .run();
        }
      ]
    );
  }
  steps.push(
    [
      "autoWeeklyCheck",
      async () => {
        autoSchedule = await autoEnableWeeklyCheck(env, row, completedAt);
      }
    ],
    [
      "fixPackDelivery",
      () =>
        deliverFixPacksForReport(
          env,
          { id: saved.id, owner_email: row.owner_email, target_host: row.target_host },
          appOrigin
        )
    ],
    ["completionEmail", () => sendAuditCompletedEmail(env, { job: row, autoSchedule, report: saved, appOrigin })],
    ["bingSubmit", () => submitFixedPagesToBing(env, row, saved)],
    [
      "reportAccess",
      async () => {
        fullAccess = Boolean(await hasFullReportAccess(env, { ownerEmail: row.owner_email }, saved.id));
      }
    ],
    [
      "deploySummary",
      async () => {
        deploy = await deployAuditFinished(env, jobId, saved);
      }
    ],
    [
      "auditCompletedWebhook",
      () =>
        deliverApiWebhooks(env, row.owner_email, "audit.completed", {
          audit: completedAudit,
          report: fullAccess ? apiReportResponse(saved) : teaseReport(saved),
          ...(deploy ? { deploy } : {})
        })
    ],
    [
      "criticalChangeWebhook",
      async () => {
        const pageChanges = saved.reportDelta?.pageChanges;
        if (!fullAccess || !(Number(pageChanges?.criticalCount || 0) > 0)) return;
        await deliverApiWebhooks(env, row.owner_email, "page.critical_change", {
          audit: completedAudit,
          report_id: saved.id,
          url: saved.url,
          critical: pageChanges.critical,
          critical_count: pageChanges.criticalCount
        });
      }
    ],
    [
      "rankAlerts",
      async () => {
        const drops = rankTracking?.drops?.rows || [];
        const moves = rankTracking?.drops?.moves || null;
        if (!fullAccess || (!drops.length && !hasRankMoves(moves))) return;
        await deliverRankAlerts(env, row.owner_email, {
          drops,
          moves,
          threshold: rankTracking.drops.threshold,
          email: {
            site: rankTracking.domain || saved.url,
            reportUrl: `${context.appOrigin || env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com"}/beta/reports/${encodeURIComponent(saved.id)}`
          },
          payload: {
            audit: completedAudit,
            report_id: saved.id,
            url: saved.url,
            device: rankTracking.device === "mobile" ? "mobile" : "desktop"
          }
        });
      }
    ],
    [
      "lostLinkAlert",
      async () => {
        if (!fullAccess || !row.schedule_id || saved.linkProfile?.status !== "ready") return;
        const site = row.target_host || saved.url;
        const { sources: checked } = await linkStateFor(env, saved.linkProfile, site);
        await alertProfileLostLinks(env, row.owner_email, site, saved.linkProfile, { checked });
        await alertProfileNewLinks(env, row.owner_email, site, saved.linkProfile, { checked });
      }
    ],
    [
      "highLevelPush",
      async () => {
        if (fullAccess) await pushGhlSummaryForHost(env, row.owner_email, row.target_host, appOrigin);
      }
    ]
  );
  return runIsolatedSteps(env, `post-audit:${jobId}`, steps);
}

async function getAuditJob(request, env) {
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

function workerAuditEngine(env, signal) {
  return createAuditEngine({
    launchBrowser: async () => {
      signal?.throwIfAborted();
      const browser = timedBrowser(env, await (await import("@cloudflare/puppeteer")).default.launch(env.BROWSER));
      const close = () => browser.close().catch(() => {});
      if (signal?.aborted) await close();
      else signal?.addEventListener("abort", close, { once: true });
      return browser;
    },
    fetchImpl: selfAwareFetch(env),
    pagespeedApiKey: env.GOOGLE_PAGESPEED_API_KEY || env.PAGESPEED_API_KEY || "",
    pagespeedDisabled: env.SEOFIXKIT_PAGESPEED_DISABLED === "1",
    youtubeApiKey: env.YOUTUBE_API_KEY || "",
    privateAddressResolver: (hostname) => resolvesToPrivateAddress(hostname),
    axeSource: env.SEOFIXKIT_AXE_DISABLED === "1" ? "" : axeSource
  });
}

async function auditUrl(inputUrl, env, options = {}) {
  const { signal, ...rest } = options;
  return workerAuditEngine(env, signal).auditUrl(inputUrl, rest);
}

async function auditQuotaStatus(request, env, access, targetUrl, { lite = false } = {}) {
  const now = new Date();
  const hour = hourWindow(now);
  const day = dayWindow(now);
  const ipHash = await requestNetworkHash(request, env);
  const sessionKey = access.sessionHash.slice(0, 24);
  const targetKey = await quotaTargetKey(new URL(targetUrl).hostname);

  return checkQuotaSet(env, [
    {
      bucket: `audit:ip:${hour.key}:${ipHash}`,
      limit: 12,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "You have reached this hour's audit limit for your network. Try again in an hour."
    },
    {
      bucket: `audit:session-hour:${hour.key}:${sessionKey}`,
      limit: 8,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "You have reached this hour's audit limit for your account. Try again in an hour."
    },
    {
      bucket: `audit:session-day:${day.key}:${sessionKey}`,
      limit: 30,
      windowStart: day.key,
      resetAt: day.resetAt,
      error: "You have reached today's audit limit. Try again tomorrow."
    },
    {
      bucket: `audit:target:${hour.key}:${targetKey}`,
      limit: 4,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "That site has already been audited several times this hour. Try again in an hour."
    },
    ...(lite ? [liteAuditQuota(access)] : [])
  ]);
}

function liteAuditQuota(access) {
  const day = dayWindow(new Date());
  return {
    bucket: `audit:lite-day:${day.key}:${normalizeEmail(access.ownerEmail)}`,
    limit: 3,
    windowStart: day.key,
    resetAt: day.resetAt,
    error:
      "You have run 3 audits on sites you have not connected today. Connect Search Console or your CMS to run more, or try again tomorrow."
  };
}

function renderedFixture(origin) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow" />
    <title>Proof Demo App Shell</title>
    <meta name="description" content="A JavaScript-rendered demo page for proving false-positive SEO audit behavior." />
    <link rel="canonical" href="${origin}/fixture/rendered-page" />
  </head>
  <body>
    <div id="app">Loading app shell...</div>
    <script nonce="__SFK_NONCE__">
      document.getElementById("app").innerHTML = \`
        <main>
          <h1>Rendered SaaS page with real content</h1>
          <p>This demo intentionally ships a thin static shell, then renders the real page content with JavaScript. A weak static-only SEO audit would say the page has no H1, no internal links, and thin content. SEO Fix Kit should not make that mistake.</p>
          <p>Founders need verified findings, not busywork. The page includes enough rendered text to show that the final browser-visible page is materially different from the raw HTML response.</p>
          <p>Use this fixture to prove that the audit sees what users and modern rendering systems see after JavaScript runs. The report should guard false positives instead of telling the user to add duplicate headings or unnecessary internal links.</p>
          <p>The right output is evidence, confidence, and a practical fix only when a real fix is needed.</p>
          <nav>
            <a href="/fixture/rendered-page">Overview</a>
            <a href="/fixture/rendered-page?tab=pricing">Pricing</a>
            <a href="/fixture/rendered-page?tab=docs">Docs</a>
          </nav>
        </main>
      \`;
    </script>
  </body>
</html>`;
}

export {
  AUDIT_JOB_QUEUED_STALE_MINUTES,
  AUDIT_JOB_RUNNING_STALE_MINUTES,
  AUDIT_JOB_TIMEOUT_MESSAGE,
  auditInputFields,
  activeAuditJobCount,
  activeAuditJobForTarget,
  auditQuotaStatus,
  auditUrl,
  workerAuditEngine,
  createAuditJob,
  createAuditSchedule,
  deleteAuditSchedule,
  updateScheduleClients,
  enqueueAuditJob,
  failExpiredQueuedAuditJobs,
  failStaleRunningAuditJobs,
  getAuditJob,
  listAuditSchedules,
  persistBacklinkImportHistory,
  persistKeywordImportHistory,
  processAuditJob,
  renderedFixture,
  resumeStaleQueuedAuditJobs,
  rerunFixPackAudits,
  runAuditSchedule,
  autoEnableWeeklyCheck,
  runDueAuditSchedules,
  sendWithBackoff,
  runPrivateAudit
};
