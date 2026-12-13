import { WEBHOOK_EVENTS } from "../../shared/webhook-events.js";
import { parseCrawlSettings } from "../../shared/crawl-settings.js";
import { secretBoxConfigured } from "../lib/secret-box.js";
import { PLAN_REQUIRED_MESSAGE, hasFullReportAccess } from "../lib/plan-access.js";
import {
  clampPageLimit,
  normalizeUrl,
  parseAuditCompetitorUrls,
  publicAuditUrlStatus
} from "../../shared/audit-engine.js";
import { parseBacklinkRows } from "../../shared/backlink-audit.js";
import { parseExtractionRules } from "../../shared/custom-extraction.js";
import { parseKeywordRows } from "../../shared/keyword-rank-audit.js";
import { parseLocalSeoInput } from "../../shared/local-seo-audit.js";
import { localSnapshotRows } from "../../shared/local-depth.js";
import { profilePerformanceRow } from "../../shared/gbp-performance.js";
import { reviewThemeRows } from "../../shared/review-themes.js";
import { deriveRepairQueueItems, apiRepairQueueSummary } from "../../shared/repair-queue.js";
import {
  buildRepairImplementationPack,
  repairImplementationItemForAction
} from "../../shared/repair-implementation-pack.js";
import { buildRepairProofReceipt } from "../../shared/repair-proof-receipt.js";
import { repairActionDetailResponse, repairQueueItemDetailResponse } from "../../shared/repair-api-serializers.js";
import { normalizeRenderedCrawlTarget } from "../../shared/rendered-crawl-scale.js";
import { teaseReport, teaserSummary } from "../../shared/report-teaser.js";
import { PAID_ADS_TITLES, paidAdsTeaser } from "../../shared/paid-ads.js";
import { AdCopyError, writeAdCopy } from "../lib/ad-copy.js";
import { AiFixError } from "../lib/ai-page-fixes.js";
import { askReport } from "../lib/report-assistant.js";
import { AdsChangeError, applyAdsChanges, listAppliedChanges, publishAdDraft } from "../lib/ads-changes.js";
import {
  apiAccessResponse,
  apiAccessStatus,
  auditAuthorizationStatus,
  betaAccessResponse,
  betaAccessStatus,
  revokeOwnedRoute,
  READ_ONLY_SCOPE
} from "../lib/auth.js";
import { json, jsonNoStore } from "../lib/http.js";
import { deleteReportRowsWithBlobs, protectedFixRequestForReport, reportJsonForRow } from "../lib/report-data.js";
import { sha256Hex } from "../lib/security.js";
import { API_KEY_MONTHLY_LIMIT_MAX, apiKeyMonthResetAt, apiKeyMonthlyLimit, apiKeyUsage } from "../lib/api-key-caps.js";
import { dataAllowanceForOwner } from "../lib/spend-budget.js";
import { BULK_SITE_MAX_ROWS, bulkClaimSites, claimSiteForOwner, parseSiteList } from "../lib/site-claims.js";
import {
  apiAuditResponse,
  apiIssueResponse,
  apiProjectResponse,
  apiReportResponse,
  issueFixContext
} from "../lib/serializers.js";
import { applyIgnoredIssues } from "../../shared/ignored-issues.js";
import { severityRank } from "../../shared/text.js";
import { buildReportDelta } from "../../shared/report-delta.js";
import { ignoreRulesFor } from "../lib/ignored-issues.js";
import {
  claimHostFromInput,
  isSafeReportId,
  isSafeUuid,
  isoSecondsFromNow,
  parseJson,
  randomHex
} from "../lib/text.js";
import { aiVisibilityRows } from "../../shared/ai-visibility-report.js";
import { aiTrafficRows } from "../lib/ai-traffic.js";
import { aiVisibilityForReport, ownerAiVisibilityHosts } from "../lib/ai-visibility-report.js";
import { placeName, splitRankMarket } from "../../shared/rank-market.js";
import { rankPlaceNames } from "../lib/rank-place-names.js";
import { rankTagIndex, rankTagsFor } from "../lib/rank-tag-index.js";
import { reportWithAuditRow } from "../../shared/repair-action-rules.js";
import {
  RepairActionCreateBody,
  RepairActionPatchBody,
  RepairQueuePatchBody,
  createRepairActionRecord,
  ensureRepairQueueRows,
  markdownDownload,
  repairActionPathParts,
  saveRepairQueueItems,
  scheduleRepairActionWebhook,
  updateRepairActionRecord
} from "../lib/repair-agent-actions.js";
import {
  SLACK_ALERT_EVENTS,
  deliverApiWebhook,
  apiWebhookSigningSecret,
  cleanWebhookEvents,
  publicWebhookUrlStatus,
  webhookEventList,
  webhookEventsMode,
  webhookLimitFor
} from "../lib/webhooks.js";
import { CHAT_LABELS, chatConnectedMessage, chatWebhookKind } from "../lib/slack.js";
import {
  activeAuditJobCount,
  activeAuditJobForTarget,
  auditQuotaStatus,
  createAuditJob,
  enqueueAuditJob,
  auditInputFields,
  failStaleRunningAuditJobs
} from "./audits.js";
import { body, number, parseJsonBody, text, z } from "../lib/validation.js";
import { paidApiCheckQuotaChecks, runPageCheck } from "./public-check.js";
import { linkProfile } from "../lib/link-graph.js";
import { linkProfileTeaser } from "../../shared/link-graph.js";
import { backlinksFor, refPairs } from "../lib/backlinks.js";

export const API_KEY_EXPIRY_DAYS = [30, 90, 365];

const DeveloperApiTokenBody = body({
  label: text(80),
  access: z.enum(["read_write", "read_only"]).nullish(),
  expires_in_days: z
    .number()
    .int()
    .refine((days) => API_KEY_EXPIRY_DAYS.includes(days))
    .nullish()
});

const DeveloperApiTokenCapBody = body({
  monthly_limit: z.number().int().min(0).max(API_KEY_MONTHLY_LIMIT_MAX).nullable()
});

const WebhookEventsInput = z.union([z.array(z.unknown()), z.enum(["default", "all"])]).optional();

const DeveloperWebhookBody = body({
  url: z.string().nullish(),
  events: WebhookEventsInput,
  sites: z.array(z.string().max(300)).max(50).optional()
});

const WebhookUpdateBody = body({
  events: WebhookEventsInput,
  sites: z.array(z.string().max(300)).max(50).optional()
});

/** @param {unknown} events @param {boolean} chat @param {boolean} [everything] */
function webhookEventChoice(events, chat, everything = false) {
  const none = !Array.isArray(events) || !events.length;
  if (events === "all" || (everything && !chat && none && events !== "default"))
    return { mode: "all", events: [...WEBHOOK_EVENTS] };
  if (events === "default" || (chat && (!Array.isArray(events) || !events.length)))
    return { mode: "default", events: [...SLACK_ALERT_EVENTS] };
  if (Array.isArray(events)) {
    if (!events.length)
      return {
        error: 'Pick at least one event, or pass "all" for every event.',
        status: 400
      };
    const unknown = [...new Set(events.filter((event) => !WEBHOOK_EVENTS.includes(/** @type {any} */ (event))))];
    if (unknown.length)
      return {
        error: `Unknown event${unknown.length === 1 ? "" : "s"}: ${unknown.map(String).join(", ")}. Event names are lowercase, like rank.dropped; the full list is in the API reference.`,
        unknown,
        status: 400
      };
  }
  return { mode: "chosen", events: cleanWebhookEvents(events) };
}

/** @param {string[] | undefined} inputs */
function webhookSiteHosts(inputs) {
  const sites = [];
  for (const input of inputs || []) {
    const host = claimHostFromInput(input).replace(/^www\./, "");
    if (!host) return { error: `“${input}” isn't a domain. Pass sites like example.com.` };
    if (!sites.includes(host)) sites.push(host);
  }
  return { sites };
}

const ApiAdCopyBody = body({
  landing_url: z.string().max(2000).nullish(),
  keywords: z.array(z.string().max(80)).max(30).optional()
});

const ApiAskBody = body({
  question: z.string().trim().min(3).max(500),
  history: z
    .array(z.object({ question: z.string().max(500), answer: z.string().max(4000) }))
    .max(6)
    .optional()
});

const ApiAdsChangesBody = body({
  change_ids: z.array(z.string().max(200)).min(1).max(50),
  platform: z.enum(["google", "microsoft", "openai"]).optional(),
  confirm: z.literal(true)
});

const ApiAdDraftBody = body({
  ad_group_id: z.string().max(40),
  headlines: z.array(z.string().max(60)).min(3).max(15),
  descriptions: z.array(z.string().max(120)).min(2).max(4),
  path1: z.string().max(30).optional(),
  path2: z.string().max(30).optional(),
  final_url: z.string().max(2000).optional(),
  platform: z.enum(["google", "microsoft"]).optional(),
  confirm: z.literal(true)
});

const ApiProjectBody = body({ host: text(500) }, { url: "host" });

const ApiProjectsBulkBody = body({
  hosts: z.array(z.unknown()).max(500).optional(),
  text: z.string().max(20_000).optional()
});

const ApiAuditBody = body(
  {
    url: z.string().nullish(),
    max_pages: number(),
    maxPages: number(),
    rendered_crawl_target: number(),
    renderedCrawlTarget: number(),
    crawlScaleTarget: number(),
    idempotency_key: z.string().max(500).nullish(),
    ...auditInputFields
  },
  { targetUrl: "url", idempotencyKey: "idempotency_key" }
);

const IDEMPOTENCY_KEY = /^[A-Za-z0-9._:-]{1,200}$/;
const IDEMPOTENCY_WINDOW_MS = 24 * 60 * 60 * 1000;

export function auditIdempotencyKey(request, body = {}) {
  const raw = request.headers.get("idempotency-key") ?? body.idempotency_key ?? "";
  const key = String(raw).trim();
  if (!key) return { ok: true, key: "" };
  if (!IDEMPOTENCY_KEY.test(key))
    return {
      ok: false,
      error: "Idempotency-Key must be 1 to 200 letters, digits, dots, colons, dashes or underscores."
    };
  return { ok: true, key };
}

async function auditForIdempotencyKey(env, ownerEmail, key) {
  if (!key) return null;
  const since = new Date(Date.now() - IDEMPOTENCY_WINDOW_MS).toISOString();
  return env.WAITLIST_DB.prepare(
    `SELECT * FROM audit_jobs WHERE owner_email = ? AND idempotency_key = ? AND created_at >= ?
      ORDER BY created_at DESC LIMIT 1`
  )
    .bind(ownerEmail, key, since)
    .first();
}

async function getDeveloperApiSummary(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);

  const [tokens, webhooks] = await Promise.all([
    env.WAITLIST_DB.prepare(
      `SELECT * FROM api_tokens WHERE owner_email = ? AND status = 'active' ORDER BY updated_at DESC LIMIT 20`
    )
      .bind(access.ownerEmail)
      .all(),
    env.WAITLIST_DB.prepare(
      `SELECT * FROM api_webhooks WHERE owner_email = ? AND status = 'active' ORDER BY updated_at DESC LIMIT 20`
    )
      .bind(access.ownerEmail)
      .all()
  ]);

  const usage = await apiKeyUsage(
    env,
    tokens.results.map((row) => row.id)
  );
  return jsonNoStore({
    ok: true,
    apiBaseUrl: "/v1",
    authHeader: "Authorization: Bearer YOUR_API_KEY",
    tokens: tokens.results.map((row) => apiTokenResponse(row, usage[row.id] || 0)),
    webhooks: webhooks.results.map(apiWebhookResponse),
    mcp: {
      url: `${new URL(request.url).origin}/mcp`,
      tools: [
        "page_check",
        "start_audit",
        "list_audits",
        "get_audit",
        "get_audit_issues",
        "get_audit_report",
        "get_paid_ads_audit",
        "competitor_ads",
        "write_ad_copy",
        "apply_ads_changes",
        "publish_ad_draft",
        "domain_links",
        "link_opportunities",
        "record_outreach",
        "do_not_contact",
        "serp_insights",
        "serp_settings",
        "tag_keywords",
        "list_tag_rules",
        "set_tag_rule",
        "content_brief",
        "get_content_score",
        "get_rank_positions",
        "set_daily_rank_checks",
        "set_rank_devices",
        "get_content_inventory",
        "set_rank_engines",
        "set_tracked_keywords",
        "get_keyword_trends",
        "keyword_research",
        "backlink_history",
        "backlink_report",
        "bulk_domains",
        "keyword_gap",
        "find_competitors",
        "keyword_metrics",
        "serp_results",
        "competitor_playbook",
        "import_rank_history",
        "get_cms_fixes",
        "get_cms_fix_preview",
        "apply_cms_fixes",
        "verify_cms_fix",
        "rollback_cms_fix",
        "get_local_grid",
        "get_reviews",
        "draft_review_replies",
        "get_review_topics",
        "run_review_topics",
        "post_review_reply",
        "schedule_gbp_post",
        "get_gbp_edit_preview",
        "apply_gbp_edit",
        "undo_gbp_edit",
        "add_site",
        "verify_site",
        "track_ai_visibility",
        "update_ai_visibility",
        "get_usage"
      ]
    },
    docs: {
      pageCheck: "POST /v1/page-check",
      startAudit: "POST /v1/audits",
      getAudit: "GET /v1/audits/{audit_id}",
      getIssues: "GET /v1/audits/{audit_id}/issues",
      getRepairQueue: "GET /v1/audits/{audit_id}/repair-queue",
      updateRepairQueue: "PATCH /v1/audits/{audit_id}/repair-queue",
      createRepairAction: "POST /v1/audits/{audit_id}/repair-actions",
      updateRepairAction: "PATCH /v1/audits/{audit_id}/repair-actions/{action_id}",
      getRepairActionImplementationPack: "GET /v1/audits/{audit_id}/repair-actions/{action_id}/implementation.md",
      getRepairActionProofReceipt: "GET /v1/audits/{audit_id}/repair-actions/{action_id}/proof.md",
      getReport: "GET /v1/audits/{audit_id}/report",
      compareReports: "GET /v1/audits/{audit_id}/compare?with={other_audit_id}",
      startLargeCrawl: "POST /v1/large-crawls",
      getLargeCrawl: "GET /v1/large-crawls/{large_crawl_id}",
      projects: "GET /v1/projects",
      addProjects: "POST /v1/projects/bulk",
      removeProject: "DELETE /v1/projects/{project_id}",
      createContentBrief: "POST /v1/content-briefs",
      scoreContentDraft: "POST /v1/content-briefs/{brief_id}/score",
      webhookEvents: WEBHOOK_EVENTS.join(", ")
    },
    issueFields: {
      repair_queue:
        "Safe per-issue queue status. Draft text is only returned from repair-action endpoints and private markdown artifacts for the authenticated owner."
    },
    workerOnlyDocs: {
      authHeader: "x-seofixkit-worker-token: WORKER_TOKEN",
      proofToken: "Send claim response proof_token/proofToken back with proof saves.",
      claimLargeCrawlBatch: "POST /v1/large-crawls/{large_crawl_id}/batches/claim",
      processLargeCrawlBatch: "POST /v1/large-crawls/{large_crawl_id}/batches/process",
      saveLargeCrawlProof: "POST /v1/large-crawls/{large_crawl_id}/batches/{batch_id}/proof"
    }
  });
}

const API_TOKEN_SCOPES = [
  "audits:read",
  "audits:write",
  "large_crawls:read",
  "large_crawls:write",
  "projects:read",
  "projects:write",
  "search_console:read"
];

const READ_ONLY_TOKEN_SCOPES = [...API_TOKEN_SCOPES.filter((scope) => scope.endsWith(":read")), READ_ONLY_SCOPE];

async function insertApiToken(
  env,
  ownerEmail,
  label,
  extraScopes = [],
  { only = false, expiresInDays = null, viaSso = false } = {}
) {
  const now = new Date().toISOString();
  const expiresAt = expiresInDays ? new Date(Date.now() + expiresInDays * 86_400_000).toISOString() : null;
  const tokenSecret = randomApiTokenSecret();
  const row = {
    id: crypto.randomUUID(),
    owner_email: ownerEmail,
    token_hash: await sha256Hex(tokenSecret),
    token_prefix: `${tokenSecret.slice(0, 12)}...${tokenSecret.slice(-4)}`,
    label,
    scopes_json: JSON.stringify(only ? extraScopes : [...API_TOKEN_SCOPES, ...extraScopes]),
    status: "active",
    created_at: now,
    updated_at: now,
    last_used_at: "",
    revoked_at: "",
    expires_at: expiresAt
  };
  await env.WAITLIST_DB.prepare(
    `INSERT INTO api_tokens (id, owner_email, token_hash, token_prefix, label, scopes_json, status, created_at,
      updated_at, last_used_at, revoked_at, expires_at, created_via_sso) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      row.id,
      ownerEmail,
      row.token_hash,
      row.token_prefix,
      label,
      row.scopes_json,
      "active",
      now,
      now,
      null,
      null,
      expiresAt,
      viaSso ? 1 : 0
    )
    .run();
  return { row, tokenSecret };
}

async function createDeveloperApiToken(request, env) {
  const parsed = await parseJsonBody(request, DeveloperApiTokenBody);
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const body = parsed.data;

  const count = await env.WAITLIST_DB.prepare(
    `SELECT COUNT(*) AS count FROM api_tokens WHERE owner_email = ? AND status = 'active' AND scopes_json NOT LIKE
      '%"mcp:oauth"%' AND scopes_json <> '["extension"]' AND (expires_at IS NULL OR expires_at > ?)`
  )
    .bind(access.ownerEmail, new Date().toISOString())
    .first();
  if (Number(count?.count || 0) >= 5) {
    return jsonNoStore({ error: "You already have 5 active API keys. Revoke one before creating another." }, 429);
  }

  const readOnly = body.access === "read_only";
  const { row, tokenSecret } = await insertApiToken(
    env,
    access.ownerEmail,
    body.label || (readOnly ? "Read-only key" : "API key"),
    readOnly ? READ_ONLY_TOKEN_SCOPES : [],
    { only: readOnly, expiresInDays: body.expires_in_days || null, viaSso: access.signInMethod === "sso" }
  );

  return jsonNoStore({
    ok: true,
    token: apiTokenResponse(row),
    tokenSecret,
    message: readOnly
      ? "Copy this read-only key now. You will not be able to see it again. It can read and look things up, but it can't apply fixes or change anything."
      : "Copy this API key now. You will not be able to see it again."
  });
}

async function updateDeveloperApiToken(request, env) {
  const parsed = await parseJsonBody(request, DeveloperApiTokenCapBody);
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const id = decodeURIComponent(new URL(request.url).pathname.split("/").pop() || "");
  if (!isSafeUuid(id)) return jsonNoStore({ error: "API key not found." }, 404);
  const limit = apiKeyMonthlyLimit(parsed.data.monthly_limit);
  const now = new Date().toISOString();
  const result = await env.WAITLIST_DB.prepare(
    `UPDATE api_tokens SET monthly_limit = ?, updated_at = ? WHERE id = ? AND owner_email = ? AND status = 'active'`
  )
    .bind(limit || null, now, id, access.ownerEmail)
    .run();
  if (!Number(result?.meta?.changes || 0)) return jsonNoStore({ error: "API key not found." }, 404);
  const row = await env.WAITLIST_DB.prepare(`SELECT * FROM api_tokens WHERE id = ?`).bind(id).first();
  const usage = await apiKeyUsage(env, [id]);
  return jsonNoStore({
    ok: true,
    token: apiTokenResponse(row, usage[id] || 0),
    message: limit
      ? `This key is capped at ${limit.toLocaleString("en-US")} API units a month.`
      : "This key has no monthly cap."
  });
}

const revokeDeveloperApiToken = revokeOwnedRoute("/api/developer/tokens/", "api_tokens", "API key not found.");

async function createDeveloperWebhook(request, env, { api = false } = {}) {
  const parsed = await parseJsonBody(request, DeveloperWebhookBody);
  const access = api ? await apiAccessStatus(request, env) : await betaAccessStatus(request, env);
  if (!access.ok) return api ? apiAccessResponse(access) : betaAccessResponse(access);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const body = parsed.data;
  const urlCheck = publicWebhookUrlStatus(body.url || "");
  if (!urlCheck.ok) return jsonNoStore({ error: urlCheck.error }, 400);
  const picked = webhookSiteHosts(body.sites);
  if (picked.error) return jsonNoStore({ error: picked.error }, 400);
  const sites = picked.sites;
  const chat = chatWebhookKind(urlCheck.url);
  const choice = webhookEventChoice(body.events, Boolean(chat), !api);
  if (choice.error)
    return jsonNoStore({ error: choice.error, ...(choice.unknown && { unknown: choice.unknown }) }, 400);
  const [count, limit] = await Promise.all([
    env.WAITLIST_DB.prepare(`SELECT COUNT(*) AS count FROM api_webhooks WHERE owner_email = ? AND status = 'active'`)
      .bind(access.ownerEmail)
      .first(),
    webhookLimitFor(env, access.ownerEmail)
  ]);
  if (Number(count?.count || 0) >= limit) {
    return jsonNoStore(
      {
        error: `Your plan allows ${limit} active webhooks, and you have ${limit}. Turn off a Zap or workflow, or revoke a webhook under Developers, before adding another.`,
        code: "WEBHOOK_LIMIT",
        limit
      },
      429
    );
  }

  const events = choice.events;
  const id = crypto.randomUUID();
  if (chat) {
    const hello = await deliverApiWebhook(
      env,
      { id, url: urlCheck.url },
      "webhook.connected",
      JSON.stringify(chatConnectedMessage(chat, env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com")),
      { unsigned: true, maxAttempts: 1 }
    );
    if (hello.status !== "delivered") {
      return jsonNoStore(
        {
          error: `${CHAT_LABELS[chat]} didn’t accept this URL${hello.httpStatus ? ` (HTTP ${hello.httpStatus})` : ""}. Copy the webhook URL again and paste it here.`
        },
        400
      );
    }
  }

  if (!chat && !env.SEOFIXKIT_API_WEBHOOK_SECRET) {
    return jsonNoStore(
      { error: "Signed webhooks aren't switched on here yet. Email support@seofixkit.com.", code: "WEBHOOKS_OFF" },
      503
    );
  }
  const signingSecret = chat ? "" : await apiWebhookSigningSecret(env, id);
  const now = new Date().toISOString();
  const row = {
    id,
    owner_email: access.ownerEmail,
    url: urlCheck.url,
    events_json: JSON.stringify(events),
    events_mode: choice.mode,
    sites_json: JSON.stringify(sites),
    status: "active",
    created_at: now,
    updated_at: now,
    last_delivery_at: "",
    last_delivery_status: "",
    last_error: "",
    revoked_at: ""
  };
  await env.WAITLIST_DB.prepare(
    `INSERT INTO api_webhooks (id, owner_email, url, events_json, events_mode, sites_json, status, created_at,
      updated_at, last_delivery_at, last_delivery_status, last_error, revoked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?)`
  )
    .bind(
      row.id,
      row.owner_email,
      row.url,
      row.events_json,
      row.events_mode,
      row.sites_json,
      row.status,
      row.created_at,
      row.updated_at,
      null,
      null,
      null,
      null
    )
    .run();

  if (chat) {
    return jsonNoStore({
      ok: true,
      webhook: apiWebhookResponse(row),
      message: `${CHAT_LABELS[chat]} connected. A test message is in the channel.`
    });
  }
  return jsonNoStore({
    ok: true,
    webhook: apiWebhookResponse(row),
    signingSecret,
    message: "Copy this signing secret now. You will not be able to see it again."
  });
}

async function updateDeveloperWebhook(request, env, { api = false } = {}) {
  const parsed = await parseJsonBody(request, WebhookUpdateBody);
  const access = api ? await apiAccessStatus(request, env) : await betaAccessStatus(request, env);
  if (!access.ok) return api ? apiAccessResponse(access) : betaAccessResponse(access);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const prefix = api ? "/v1/webhooks/" : "/api/developer/webhooks/";
  const id = decodeURIComponent(new URL(request.url).pathname.slice(prefix.length));
  if (!isSafeUuid(id)) return jsonNoStore({ error: "Webhook not found." }, 404);
  const body = parsed.data;
  if (body.events === undefined && body.sites === undefined)
    return jsonNoStore({ error: "Pass events, sites or both." }, 400);
  const row = await env.WAITLIST_DB.prepare(
    `SELECT * FROM api_webhooks WHERE id = ? AND owner_email = ? AND status = 'active' AND revoked_at IS NULL LIMIT 1`
  )
    .bind(id, access.ownerEmail)
    .first();
  if (!row) return jsonNoStore({ error: "Webhook not found." }, 404);
  const next = { ...row, updated_at: new Date().toISOString() };
  if (body.events !== undefined) {
    const choice = webhookEventChoice(body.events, Boolean(chatWebhookKind(row.url)));
    if (choice.error)
      return jsonNoStore({ error: choice.error, ...(choice.unknown && { unknown: choice.unknown }) }, 400);
    next.events_json = JSON.stringify(choice.events);
    next.events_mode = choice.mode;
  }
  if (body.sites !== undefined) {
    const picked = webhookSiteHosts(body.sites);
    if (picked.error) return jsonNoStore({ error: picked.error }, 400);
    next.sites_json = JSON.stringify(picked.sites);
  }
  await env.WAITLIST_DB.prepare(
    `UPDATE api_webhooks SET events_json = ?, events_mode = ?, sites_json = ?, updated_at = ? WHERE id = ? AND
      owner_email = ?`
  )
    .bind(
      next.events_json,
      next.events_mode ?? webhookEventsMode(row),
      next.sites_json,
      next.updated_at,
      id,
      access.ownerEmail
    )
    .run();
  return jsonNoStore({ ok: true, webhook: apiWebhookResponse(next) });
}

const apiUpdateWebhook = (request, env) => updateDeveloperWebhook(request, env, { api: true });
const revokeDeveloperWebhook = revokeOwnedRoute("/api/developer/webhooks/", "api_webhooks", "Webhook not found.");

async function rotateDeveloperWebhookSecret(request, env, params = {}) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const row = await env.WAITLIST_DB.prepare(
    `SELECT id, url FROM api_webhooks WHERE id = ? AND owner_email = ? AND status = 'active' AND revoked_at IS NULL`
  )
    .bind(String(params.id || ""), access.ownerEmail)
    .first();
  if (!row) return jsonNoStore({ error: "Webhook not found." }, 404);
  if (chatWebhookKind(row.url)) return jsonNoStore({ error: "Chat webhooks aren't signed." }, 400);
  const rotated = await env.WAITLIST_DB.prepare(
    `UPDATE api_webhooks SET secret_version = secret_version + 1, updated_at = ? WHERE id = ? RETURNING secret_version`
  )
    .bind(new Date().toISOString(), row.id)
    .first();
  return jsonNoStore({
    ok: true,
    signingSecret: await apiWebhookSigningSecret(env, row.id, rotated.secret_version),
    message: "New signing secret. The old one stopped working. Copy this now: you won't see it again."
  });
}

function maskedWebhookUrl(raw) {
  try {
    const url = new URL(String(raw || ""));
    return `${url.origin}/…${url.pathname.replace(/\/+$/, "").slice(-4)}`;
  } catch {
    return "";
  }
}
const apiCreateWebhook = (request, env) => createDeveloperWebhook(request, env, { api: true });
const apiRevokeWebhook = revokeOwnedRoute("/v1/webhooks/", "api_webhooks", "Webhook not found.", { api: true });

async function apiGetUsage(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const row = await env.WAITLIST_DB.prepare(
    `SELECT id, label, monthly_limit, expires_at FROM api_tokens WHERE id = ? LIMIT 1`
  )
    .bind(access.apiTokenId)
    .first();
  const used = (await apiKeyUsage(env, [access.apiTokenId]))[access.apiTokenId] || 0;
  const limit = apiKeyMonthlyLimit(row?.monthly_limit) || null;
  const allowance = await dataAllowanceForOwner(env, access.ownerEmail, access.accessMode);
  return jsonNoStore({
    ok: true,
    key: {
      id: row?.id || access.apiTokenId,
      label: row?.label || "",
      monthly_limit: limit,
      used,
      remaining: limit === null ? null : Math.max(0, limit - used),
      resets_at: apiKeyMonthResetAt().toISOString(),
      expires_at: row?.expires_at || null,
      access: access.readOnly ? "read_only" : "read_write"
    },
    data_allowance: {
      plan: allowance.plan || null,
      month: allowance.month,
      total_usd: allowance.totalUsd,
      spent_usd: allowance.spentUsd,
      left_usd: allowance.leftUsd,
      percent: allowance.percent,
      by_feature: (allowance.byFeature || []).map((row) => ({ feature: row.feature, usd: row.usd, calls: row.calls }))
    }
  });
}

async function apiListProjects(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM site_claims WHERE owner_email = ? AND revoked_at IS NULL ORDER BY updated_at DESC LIMIT 100`
  )
    .bind(access.ownerEmail)
    .all();
  return jsonNoStore({ ok: true, projects: rows.results.map(apiProjectResponse) });
}

async function apiCreateProject(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const parsed = await parseJsonBody(request, ApiProjectBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const claim = await claimSiteForOwner(env, access.ownerEmail, parsed.data.host);
  if ("error" in claim)
    return jsonNoStore({ error: claim.error, ...(claim.code ? { code: claim.code } : {}) }, claim.code ? 402 : 400);
  return jsonNoStore({ ok: true, project: apiProjectResponse(claim.row) }, claim.created ? 201 : 200);
}

async function apiCreateProjectsBulk(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const parsed = await parseJsonBody(request, ApiProjectsBulkBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const entries = parseSiteList(parsed.data.text, parsed.data.hosts);
  if (!entries.length) return jsonNoStore({ error: "Send at least one domain in hosts." }, 400);
  if (entries.length > BULK_SITE_MAX_ROWS)
    return jsonNoStore({ error: `Send up to ${BULK_SITE_MAX_ROWS} domains at a time.` }, 400);
  const outcome = await bulkClaimSites(env, access.ownerEmail, entries);
  return jsonNoStore({
    ok: true,
    results: outcome.results.map(({ input, host, status, reason, row }) => ({
      input,
      host,
      status,
      reason,
      project: row ? apiProjectResponse(row) : null
    })),
    summary: {
      added: outcome.summary.added,
      existing: outcome.summary.existing,
      duplicate: outcome.summary.duplicate,
      invalid: outcome.summary.invalid,
      over_limit: outcome.summary.overLimit
    },
    limit: outcome.limit
  });
}

async function apiCreateAudit(request, env, ctx) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const parsed = await parseJsonBody(request, ApiAuditBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const body = parsed.data;
  const idempotency = auditIdempotencyKey(request, body);
  if (!idempotency.ok) return jsonNoStore({ error: idempotency.error, code: "IDEMPOTENCY_KEY_INVALID" }, 400);
  let targetUrl;
  try {
    targetUrl = normalizeUrl(body.url || "");
  } catch {
    return jsonNoStore({ error: "Enter a valid public website URL." }, 400);
  }
  const replay = await auditForIdempotencyKey(env, access.ownerEmail, idempotency.key);
  if (replay) {
    if (replay.target_url !== targetUrl)
      return jsonNoStore(
        {
          error: "This Idempotency-Key was already used for another site. Use a new key for a new audit.",
          code: "IDEMPOTENCY_KEY_REUSED"
        },
        422
      );
    return jsonNoStore(
      {
        ok: true,
        idempotent_replay: true,
        audit: apiAuditResponse(replay),
        audit_id: replay.id,
        status_url: `/v1/audits/${replay.id}`
      },
      202
    );
  }
  const publicUrlCheck = publicAuditUrlStatus(targetUrl);
  if (!publicUrlCheck.ok) return jsonNoStore({ error: publicUrlCheck.error }, 400);
  const authorization = await auditAuthorizationStatus(env, access, targetUrl);
  if (!authorization.ok) {
    return jsonNoStore(
      { error: authorization.error, code: authorization.code, site: authorization.site },
      authorization.status || 403
    );
  }
  const competitorInput = parseAuditCompetitorUrls(body, targetUrl);
  if (!competitorInput.ok) return jsonNoStore({ error: competitorInput.error }, 400);
  const competitorUrls = competitorInput.urls;
  const backlinkInput = parseBacklinkRows(body, targetUrl, { allowPrivate: false });
  if (!backlinkInput.ok) return jsonNoStore({ error: backlinkInput.error }, 400);
  const backlinkRows = backlinkInput.rows;
  const localSeoInput = parseLocalSeoInput(body, targetUrl, { allowPrivate: false });
  if (!localSeoInput.ok) return jsonNoStore({ error: localSeoInput.error }, 400);
  const localSeo = localSeoInput.input;
  const keywordInput = parseKeywordRows(body, targetUrl, { allowPrivate: false });
  if (!keywordInput.ok) return jsonNoStore({ error: keywordInput.error }, 400);
  const keywordRows = keywordInput.rows;
  const extractionInput = parseExtractionRules(body.extraction_rules ?? body.extractionRules ?? []);
  if (!extractionInput.ok) return jsonNoStore({ error: extractionInput.error }, 400);
  const extractionRules = extractionInput.rules;
  const crawlInput = parseCrawlSettings(body.crawl_settings ?? body.crawlSettings ?? null, targetUrl);
  if (!crawlInput.ok) return jsonNoStore({ error: crawlInput.error }, 400);
  if (crawlInput.auth && !secretBoxConfigured(env))
    return jsonNoStore({ error: "Password-protected sites aren't available yet." }, 400);
  const crawlSettings = crawlInput.settings;
  const renderedCrawlTarget = normalizeRenderedCrawlTarget(
    body.rendered_crawl_target || body.renderedCrawlTarget || body.crawlScaleTarget || 0
  );
  const maxPages = clampPageLimit(body.max_pages || body.maxPages || 10);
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
        deduped: true,
        audit: apiAuditResponse(existingJob),
        audit_id: existingJob.id,
        status_url: `/v1/audits/${existingJob.id}`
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

  const quota = await auditQuotaStatus(request, env, access, targetUrl);
  if (!quota.ok) return jsonNoStore({ error: quota.error, resetAt: quota.resetAt }, 429);

  const job = await createAuditJob(env, access, targetUrl, maxPages, {
    competitorUrls,
    backlinkRows,
    localSeo,
    keywordRows,
    renderedCrawlTarget,
    extractionRules,
    crawlSettings,
    crawlAuth: crawlInput.auth,
    idempotencyKey: idempotency.key
  });
  await enqueueAuditJob(env, ctx, job.id, new URL(request.url).origin);
  return jsonNoStore(
    {
      ok: true,
      audit: apiAuditResponse(job),
      audit_id: job.id,
      status_url: `/v1/audits/${job.id}`,
      estimated_completion: isoSecondsFromNow(5 * 60)
    },
    202
  );
}

async function apiListAudits(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM audit_jobs WHERE owner_email = ? AND (expires_at IS NULL OR expires_at > ?) ORDER BY updated_at DESC
      LIMIT 50`
  )
    .bind(access.ownerEmail, new Date().toISOString())
    .all();
  return jsonNoStore({ ok: true, audits: rows.results.map(apiAuditResponse) });
}

const LOOKER_DAY = /^\d{4}-\d{2}-\d{2}$/;

const LOOKER_AUDIT_ROWS = 1000;

async function apiLookerAudits(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const params = new URL(request.url).searchParams;
  const siteInput = String(params.get("site") || "").trim();
  const site = siteInput ? claimHostFromInput(siteInput) : "";
  if (siteInput && !site) return jsonNoStore({ error: "Pass site as a domain, like example.com." }, 400);
  const from = String(params.get("from") || "");
  const to = String(params.get("to") || "");
  if ((from && !LOOKER_DAY.test(from)) || (to && !LOOKER_DAY.test(to)))
    return jsonNoStore({ error: "Pass from and to as YYYY-MM-DD." }, 400);
  const after = lookerCursor(params);
  if (after === false || (after && after.length !== 2))
    return jsonNoStore({ error: "That cursor isn't valid. Start again without it." }, 400);
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT h.report_id, h.url, h.target_host, h.score, h.total_findings, h.created_at, r.summary_json FROM
      score_history h LEFT JOIN audit_reports r ON r.id = h.report_id AND r.owner_email = h.owner_email AND
      (r.expires_at IS NULL OR r.expires_at > ?) WHERE h.owner_email = ? AND (? = '' OR h.target_host = ?) AND
      h.created_at >= ? AND h.created_at <= ? AND (? = 0 OR (h.created_at, h.report_id) > (?, ?))
      ORDER BY h.created_at, h.report_id LIMIT ?`
  )
    .bind(
      new Date().toISOString(),
      access.ownerEmail,
      site,
      site,
      from || "0000",
      to ? `${to}T23:59:59.999Z` : "9999",
      after ? 1 : 0,
      ...(after || ["", ""]),
      LOOKER_AUDIT_ROWS + 1
    )
    .all();
  const page = rows.results.slice(0, LOOKER_AUDIT_ROWS);
  const last = page.at(-1);
  const nextCursor =
    rows.results.length > LOOKER_AUDIT_ROWS && last ? encodeCursor([last.created_at, last.report_id]) : null;
  return jsonNoStore({
    ok: true,
    rows: page.map(lookerAuditRow),
    next_cursor: nextCursor,
    truncated: Boolean(nextCursor)
  });
}

function lookerCursor(params) {
  if (!params.get("cursor")) return null;
  let parts;
  try {
    parts = decodeCursor(String(params.get("cursor")));
  } catch {
    return false;
  }
  return Array.isArray(parts) && parts.every((part) => typeof part === "string") ? parts : false;
}

const LOOKER_AI_RUNS = 104;

async function apiLookerAiVisibility(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const params = new URL(request.url).searchParams;
  const siteInput = String(params.get("site") || "").trim();
  const site = siteInput ? claimHostFromInput(siteInput) : "";
  if (siteInput && !site) return jsonNoStore({ error: "Pass site as a domain, like example.com." }, 400);
  const from = String(params.get("from") || "");
  const to = String(params.get("to") || "");
  if ((from && !LOOKER_DAY.test(from)) || (to && !LOOKER_DAY.test(to)))
    return jsonNoStore({ error: "Pass from and to as YYYY-MM-DD." }, 400);
  const hosts = site ? [site] : await ownerAiVisibilityHosts(env, access.ownerEmail);
  const views = await Promise.all(
    hosts.map((host) => aiVisibilityForReport(env, access.ownerEmail, host, { runs: LOOKER_AI_RUNS }))
  );
  const rows = views.flatMap(aiVisibilityRows).filter((row) => (!from || row.date >= from) && (!to || row.date <= to));
  return jsonNoStore({ ok: true, rows });
}

async function apiLookerAiTraffic(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const params = new URL(request.url).searchParams;
  const siteInput = String(params.get("site") || "").trim();
  const site = siteInput ? claimHostFromInput(siteInput).replace(/^www\./, "") : "";
  if (siteInput && !site) return jsonNoStore({ error: "Pass site as a domain, like example.com." }, 400);
  const from = String(params.get("from") || "");
  const to = String(params.get("to") || "");
  if ((from && !LOOKER_DAY.test(from)) || (to && !LOOKER_DAY.test(to)))
    return jsonNoStore({ error: "Pass from and to as YYYY-MM-DD." }, 400);
  const hosts = site ? [site, `www.${site}`] : [];
  return jsonNoStore({ ok: true, ...(await aiTrafficRows(env, access.ownerEmail, { hosts, from, to })) });
}

const LOOKER_RANK_ROWS = 5000;

const encodeCursor = (parts) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(parts))))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

const decodeCursor = (value) =>
  JSON.parse(
    new TextDecoder().decode(
      Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0))
    )
  );

async function apiLookerRankings(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const params = new URL(request.url).searchParams;
  const siteInput = String(params.get("site") || "").trim();
  const site = siteInput ? claimHostFromInput(siteInput).replace(/^www\./, "") : "";
  if (siteInput && !site) return jsonNoStore({ error: "Pass site as a domain, like example.com." }, 400);
  const from = String(params.get("from") || "");
  const to = String(params.get("to") || "");
  if ((from && !LOOKER_DAY.test(from)) || (to && !LOOKER_DAY.test(to)))
    return jsonNoStore({ error: "Pass from and to as YYYY-MM-DD." }, 400);
  const after = lookerCursor(params);
  if (after === false || (after && after.length !== 4))
    return jsonNoStore({ error: "That cursor isn't valid. Start again without it." }, 400);
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT site_domain, keyword, market, checked_at, position, url, depth FROM serp_snapshots WHERE owner_email = ?
      AND (? = '' OR site_domain IN (?, ?)) AND checked_at >= ? AND checked_at <= ? AND (? = 0 OR (checked_at,
      site_domain, keyword, market) > (?, ?, ?, ?)) ORDER BY checked_at, site_domain, keyword, market LIMIT ?`
  )
    .bind(
      access.ownerEmail,
      site,
      site,
      `www.${site}`,
      from || "0000",
      to ? `${to}T23:59:59.999Z` : "9999",
      after ? 1 : 0,
      ...(after || ["", "", "", ""]),
      LOOKER_RANK_ROWS + 1
    )
    .all();
  const page = rows.results.slice(0, LOOKER_RANK_ROWS);
  const placeNames = await rankPlaceNames(env, access.ownerEmail, page);
  const tagIndex = await rankTagIndex(
    env,
    access.ownerEmail,
    page.map((row) => row.site_domain)
  );
  const last = page.at(-1);
  const nextCursor =
    rows.results.length > LOOKER_RANK_ROWS && last
      ? encodeCursor([last.checked_at, last.site_domain, last.keyword, last.market])
      : null;
  return jsonNoStore({
    ok: true,
    rows: page.map((row) => lookerRankRow(row, placeNames, tagIndex)),
    next_cursor: nextCursor,
    truncated: Boolean(nextCursor)
  });
}

const LOOKER_LOCAL_SNAPSHOTS = 400;

async function lookerLocalSnapshots(request, env, rowsOf) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const params = new URL(request.url).searchParams;
  const siteInput = String(params.get("site") || "").trim();
  const site = siteInput ? claimHostFromInput(siteInput).replace(/^www\./, "") : "";
  if (siteInput && !site) return jsonNoStore({ error: "Pass site as a domain, like example.com." }, 400);
  const from = String(params.get("from") || "");
  const to = String(params.get("to") || "");
  if ((from && !LOOKER_DAY.test(from)) || (to && !LOOKER_DAY.test(to)))
    return jsonNoStore({ error: "Pass from and to as YYYY-MM-DD." }, 400);
  const found = await env.WAITLIST_DB.prepare(
    `SELECT site, checked_at, profile_json, grid_json FROM local_snapshots WHERE owner_email = ? AND (? = '' OR site
      IN (?, ?)) AND checked_at >= ? AND checked_at <= ? ORDER BY checked_at, site LIMIT ?`
  )
    .bind(
      access.ownerEmail,
      site,
      site,
      `www.${site}`,
      from || "0000",
      to ? `${to}T23:59:59.999Z` : "9999",
      LOOKER_LOCAL_SNAPSHOTS + 1
    )
    .all();
  const snapshots = (found.results || []).slice(0, LOOKER_LOCAL_SNAPSHOTS);
  return jsonNoStore({
    ok: true,
    rows: snapshots.flatMap(rowsOf),
    truncated: found.results.length > snapshots.length
  });
}

const apiLookerLocal = (request, env) => lookerLocalSnapshots(request, env, lookerLocalRows);

const apiLookerBusinessProfile = (request, env) =>
  lookerLocalSnapshots(request, env, (row) => {
    const found = profilePerformanceRow({
      site: row.site,
      checkedAt: row.checked_at,
      profile: parseJson(row.profile_json, null)
    });
    if (!found) return [];
    const { checked_at: checkedAt, ...rest } = found;
    return [{ date: String(checkedAt).slice(0, 10), ...rest }];
  });

function lookerLocalRows(row) {
  return localSnapshotRows({
    site: row.site,
    checkedAt: row.checked_at,
    profile: parseJson(row.profile_json, null),
    grid: parseJson(row.grid_json, null)
  }).map(({ checked_at: checkedAt, ...rest }) => ({ date: String(checkedAt).slice(0, 10), ...rest }));
}

async function apiLookerReviewThemes(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const params = new URL(request.url).searchParams;
  const siteInput = String(params.get("site") || "").trim();
  const site = siteInput ? claimHostFromInput(siteInput).replace(/^www\./, "") : "";
  if (siteInput && !site) return jsonNoStore({ error: "Pass site as a domain, like example.com." }, 400);
  const from = String(params.get("from") || "");
  const to = String(params.get("to") || "");
  if ((from && !LOOKER_DAY.test(from)) || (to && !LOOKER_DAY.test(to)))
    return jsonNoStore({ error: "Pass from and to as YYYY-MM-DD." }, 400);
  const found = await env.WAITLIST_DB.prepare(
    `SELECT site, checked_at, result_json FROM review_themes WHERE owner_email = ? AND (? = '' OR site = ?)
      AND checked_at >= ? AND checked_at <= ? ORDER BY checked_at, site LIMIT ?`
  )
    .bind(
      access.ownerEmail,
      site,
      site,
      from || "0000",
      to ? `${to}T23:59:59.999Z` : "9999",
      LOOKER_LOCAL_SNAPSHOTS + 1
    )
    .all();
  const runs = (found.results || []).slice(0, LOOKER_LOCAL_SNAPSHOTS);
  return jsonNoStore({
    ok: true,
    rows: runs.flatMap(lookerReviewThemeRows),
    truncated: found.results.length > runs.length
  });
}

function lookerReviewThemeRows(row) {
  return reviewThemeRows({
    site: row.site,
    checkedAt: row.checked_at,
    result: parseJson(row.result_json, null)
  }).map(({ checked_at: checkedAt, ...rest }) => ({ date: String(checkedAt).slice(0, 10), ...rest }));
}

export function lookerRankRow(row, placeNames = new Map(), tagIndex = new Map()) {
  const { market, device, engine, placeCode: code } = splitRankMarket(row.market);
  const position = Number(row.position) || 0;
  return {
    date: String(row.checked_at || "").slice(0, 10),
    site: String(row.site_domain || "").replace(/^www\./, ""),
    keyword: row.keyword || "",
    market,
    location: placeName(code, placeNames),
    location_code: code,
    device,
    engine,
    position: position > 0 ? position : null,
    ranked: position > 0,
    depth: Number(row.depth) || 10,
    url: row.url || "",
    tags: rankTagsFor(tagIndex, row.site_domain, row).join(", ")
  };
}

function lookerAuditRow(row) {
  const summary = row.summary_json ? parseJson(row.summary_json, null) : null;
  const count = (value) => (summary && Number.isFinite(Number(value)) ? Number(value) : null);
  return {
    date: String(row.created_at || "").slice(0, 10),
    audited_at: row.created_at || "",
    site: row.target_host || "",
    url: row.url || "",
    report_id: row.report_id || "",
    report_available: Boolean(summary),
    score: Number(row.score || 0),
    total_issues: Number(row.total_findings || 0),
    critical: count(summary?.critical),
    warnings: count(summary?.warnings),
    notices: count(summary?.notices),
    pages_crawled: count(summary?.pagesScanned)
  };
}

async function apiGetAudit(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const id = apiAuditIdFromPath(request.url, "/v1/audits/");
  if (!isSafeUuid(id)) return jsonNoStore({ error: "Audit not found." }, 404);
  const row = await env.WAITLIST_DB.prepare(`SELECT * FROM audit_jobs WHERE id = ? AND owner_email = ? LIMIT 1`)
    .bind(id, access.ownerEmail)
    .first();
  if (!row?.id) return jsonNoStore({ error: "Audit not found." }, 404);
  return jsonNoStore({ ok: true, audit: apiAuditResponse(row) });
}

async function apiGetAuditIssues(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const id = apiAuditIdFromPath(request.url, "/v1/audits/", "/issues");
  const resolved = await resolveApiAuditReport(env, access, id, { allowTeaser: true });
  if (!resolved.ok)
    return jsonNoStore(
      { ...(resolved.lock ? teaserLock(request) : {}), error: resolved.error },
      resolved.status || 404
    );
  if (resolved.locked) {
    const locked = teaserSummary(resolved.report);
    return jsonNoStore({
      ok: true,
      auditId: resolved.job?.id || "",
      reportId: resolved.report.id,
      auditedAt: resolved.report.createdAt || "",
      ...teaserLock(request),
      issues: locked.locked,
      total: locked.total
    });
  }
  const query = issueQuery(new URL(request.url).searchParams);
  if (query.error) return jsonNoStore({ error: query.error, code: "invalid_request" }, 400);
  const findings = (resolved.report.findings || [])
    .filter(
      (finding) =>
        finding.severity !== "good" &&
        (!query.severities.size || query.severities.has(finding.severity)) &&
        (!query.pageUrl || samePage(finding.pageUrl, query.pageUrl))
    )
    .sort((a, b) => severityRank(a.severity) - severityRank(b.severity));
  const queue = await apiRepairQueueOverlay(env, access, resolved.report.id, resolved.report);
  const context = issueFixContext(resolved.report);
  const limit = query.limit ?? Math.max(findings.length, 1);
  const shown = findings.slice(query.offset, query.offset + limit);
  const next = query.offset + limit;
  return jsonNoStore({
    ok: true,
    auditId: resolved.job?.id || "",
    reportId: resolved.report.id,
    auditedAt: resolved.report.createdAt || "",
    framework: context.framework?.name || "",
    issues: shown.map((finding) => apiIssueResponse(finding, queue.byIssue.get(finding.id), context)),
    total: findings.length,
    offset: query.offset,
    next_offset: next < findings.length ? next : null
  });
}

const ISSUE_SEVERITIES = new Set(["critical", "warning", "notice"]);

function issueQuery(params) {
  const severities = new Set(
    String(params.get("severity") || "")
      .split(",")
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean)
  );
  const unknown = [...severities].find((value) => !ISSUE_SEVERITIES.has(value));
  if (unknown) return { error: `Unknown severity "${unknown.slice(0, 40)}". Use critical, warning or notice.` };
  const whole = (name, min, max) => {
    if (!params.has(name)) return null;
    const value = Number(params.get(name));
    return Number.isInteger(value) && value >= min && value <= max ? value : undefined;
  };
  const limit = whole("limit", 1, 500);
  const offset = whole("offset", 0, 100_000);
  if (limit === undefined) return { error: "limit must be a whole number from 1 to 500." };
  if (offset === undefined) return { error: "offset must be a whole number from 0 to 100000." };
  return { severities, limit, offset: offset ?? 0, pageUrl: String(params.get("page_url") || "").slice(0, 2048) };
}

function samePage(a = "", b = "") {
  const clean = (value) =>
    String(value || "")
      .replace(/#.*$/, "")
      .replace(/\/+$/, "")
      .toLowerCase();
  return clean(a) === clean(b);
}

async function apiGetAuditReport(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const id = apiAuditIdFromPath(request.url, "/v1/audits/", "/report");
  const resolved = await resolveApiAuditReport(env, access, id, { allowTeaser: true });
  if (!resolved.ok)
    return jsonNoStore(
      { ...(resolved.lock ? teaserLock(request) : {}), error: resolved.error },
      resolved.status || 404
    );
  if (resolved.locked) return jsonNoStore({ ok: true, ...teaserLock(request), report: teaseReport(resolved.report) });
  const queue = await apiRepairQueueOverlay(env, access, resolved.report.id, resolved.report);
  return jsonNoStore({ ok: true, report: apiReportResponse(resolved.report, { repairQueueItems: queue.items }) });
}

async function apiCompareAudits(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const id = apiAuditIdFromPath(request.url, "/v1/audits/", "/compare");
  const base = await resolveApiAuditReport(env, access, id);
  if (!base.ok)
    return jsonNoStore({ ...(base.lock ? teaserLock(request) : {}), error: base.error }, base.status || 404);
  const host = base.report.targetHost || "";
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT id, created_at, score FROM audit_reports WHERE owner_email = ? AND target_host = ? AND id != ? AND
      (expires_at IS NULL OR expires_at > ?) ORDER BY created_at DESC LIMIT 100`
  )
    .bind(access.ownerEmail, host, base.report.id, new Date().toISOString())
    .all();
  const options = (rows.results || []).map((row) => ({
    id: row.id,
    createdAt: row.created_at,
    score: row.score ?? null
  }));
  const withId = String(new URL(request.url).searchParams.get("with") || "");
  if (!withId) return jsonNoStore({ ok: true, reportId: base.report.id, options });
  const other = await resolveApiAuditReport(env, access, withId);
  if (!other.ok || other.report.id === base.report.id || !options.some((option) => option.id === other.report.id))
    return jsonNoStore({ error: "That report isn't kept any more, or it's for another site." }, 404);
  const [newer, older] =
    String(other.report.createdAt) > String(base.report.createdAt)
      ? [other.report, base.report]
      : [base.report, other.report];
  const rules = await ignoreRulesFor(env, access.ownerEmail, host);
  return jsonNoStore({
    ok: true,
    reportId: base.report.id,
    options,
    newer: { id: newer.id, createdAt: newer.createdAt },
    older: { id: older.id, createdAt: older.createdAt },
    delta: buildReportDelta(applyIgnoredIssues(newer, rules), applyIgnoredIssues(older, rules))
  });
}

async function apiGetPaidAds(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const id = apiAuditIdFromPath(request.url, "/v1/audits/", "/paid-ads");
  const resolved = await resolveApiAuditReport(env, access, id, { allowTeaser: true });
  if (!resolved.ok)
    return jsonNoStore(
      { ...(resolved.lock ? teaserLock(request) : {}), error: resolved.error },
      resolved.status || 404
    );
  const paidAds = resolved.report.paidAds || null;
  if (!paidAds) {
    return jsonNoStore({
      ok: true,
      reportId: resolved.report.id,
      paidAds: null,
      note: "Run a new audit to get paid ads checks."
    });
  }
  if (resolved.locked)
    return jsonNoStore({
      ok: true,
      reportId: resolved.report.id,
      ...teaserLock(request),
      paidAds: paidAdsTeaser(paidAds)
    });
  const issues = (resolved.report.findings || [])
    .filter((finding) => PAID_ADS_TITLES.includes(finding.title))
    .map((finding) => apiIssueResponse(finding));
  const applied =
    paidAds.account || paidAds.microsoftAccount || paidAds.openaiAccount
      ? await listAppliedChanges(env, access.ownerEmail, resolved.report.id)
      : [];
  return jsonNoStore({
    ok: true,
    auditId: resolved.job?.id || "",
    reportId: resolved.report.id,
    auditedAt: resolved.report.createdAt || "",
    paidAds,
    issues,
    appliedChanges: applied
  });
}

async function apiWriteAdCopy(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const parsed = await parseJsonBody(request, ApiAdCopyBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const id = apiAuditIdFromPath(request.url, "/v1/audits/", "/ad-copy");
  const resolved = await resolveApiAuditReport(env, access, id);
  if (!resolved.ok)
    return jsonNoStore(
      { ...(resolved.lock ? teaserLock(request) : {}), error: resolved.error },
      resolved.status || 404
    );
  try {
    const result = await writeAdCopy(env, {
      ownerEmail: access.ownerEmail,
      accessMode: access.accessMode,
      report: resolved.report,
      landingUrl: parsed.data.landing_url || "",
      keywords: parsed.data.keywords || []
    });
    return jsonNoStore({ ok: true, reportId: resolved.report.id, ...result });
  } catch (error) {
    if (error instanceof AdCopyError) return jsonNoStore({ error: error.message, code: error.code }, error.status);
    return jsonNoStore({ error: "The ad writer didn't answer. Try again." }, 502);
  }
}

async function apiAskAudit(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const parsed = await parseJsonBody(request, ApiAskBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const id = apiAuditIdFromPath(request.url, "/v1/audits/", "/ask");
  const resolved = await resolveApiAuditReport(env, access, id);
  if (!resolved.ok)
    return jsonNoStore(
      { ...(resolved.lock ? teaserLock(request) : {}), error: resolved.error },
      resolved.status || 404
    );
  try {
    const answer = await askReport(env, {
      ownerEmail: access.ownerEmail,
      accessMode: access.accessMode,
      report: resolved.report,
      question: parsed.data.question,
      history: parsed.data.history || []
    });
    return jsonNoStore({ ok: true, reportId: resolved.report.id, ...answer });
  } catch (error) {
    if (error instanceof AiFixError) return jsonNoStore({ error: error.message, code: error.code }, error.status);
    return jsonNoStore({ error: "The assistant didn't answer. Try again." }, 502);
  }
}

async function apiApplyAdsChanges(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const parsed = await parseJsonBody(request, ApiAdsChangesBody);
  if (parsed.error)
    return jsonNoStore(
      {
        ...parsed.error,
        hint: "Send change_ids from get_paid_ads_audit and confirm: true after the owner approves them."
      },
      400
    );
  const id = apiAuditIdFromPath(request.url, "/v1/audits/", "/ads-changes");
  const resolved = await resolveApiAuditReport(env, access, id);
  if (!resolved.ok)
    return jsonNoStore(
      { ...(resolved.lock ? teaserLock(request) : {}), error: resolved.error },
      resolved.status || 404
    );
  try {
    const result = await applyAdsChanges(env, {
      ownerEmail: access.ownerEmail,
      accessMode: access.accessMode,
      reportId: resolved.report.id,
      report: resolved.report,
      changeIds: parsed.data.change_ids,
      platform: parsed.data.platform || "google"
    });
    return jsonNoStore({ ok: true, reportId: resolved.report.id, ...result });
  } catch (error) {
    if (error instanceof AdsChangeError) return jsonNoStore({ error: error.message, code: error.code }, error.status);
    return jsonNoStore(
      { error: `Google Ads didn't take the changes: ${String(error?.message || "error").slice(0, 200)}` },
      502
    );
  }
}

async function apiPublishAdDraft(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const parsed = await parseJsonBody(request, ApiAdDraftBody);
  if (parsed.error)
    return jsonNoStore(
      {
        ...parsed.error,
        hint: "Send ad_group_id from paidAds.account.adGroups, the ad text and confirm: true after the owner approves it."
      },
      400
    );
  const id = apiAuditIdFromPath(request.url, "/v1/audits/", "/ad-drafts");
  const resolved = await resolveApiAuditReport(env, access, id);
  if (!resolved.ok)
    return jsonNoStore(
      { ...(resolved.lock ? teaserLock(request) : {}), error: resolved.error },
      resolved.status || 404
    );
  try {
    const result = await publishAdDraft(env, {
      ownerEmail: access.ownerEmail,
      accessMode: access.accessMode,
      reportId: resolved.report.id,
      report: resolved.report,
      platform: parsed.data.platform || "google",
      draft: {
        adGroupId: parsed.data.ad_group_id,
        headlines: parsed.data.headlines,
        descriptions: parsed.data.descriptions,
        path1: parsed.data.path1 || "",
        path2: parsed.data.path2 || "",
        finalUrl: parsed.data.final_url || ""
      }
    });
    return jsonNoStore({ ok: true, reportId: resolved.report.id, ...result });
  } catch (error) {
    if (error instanceof AdsChangeError) return jsonNoStore({ error: error.message, code: error.code }, error.status);
    return jsonNoStore(
      { error: `The ad account didn't take the ad: ${String(error?.message || "error").slice(0, 200)}` },
      502
    );
  }
}

async function apiGetRepairQueue(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const id = apiAuditIdFromPath(request.url, "/v1/audits/", "/repair-queue");
  const resolved = await resolveApiAuditReport(env, access, id);
  if (!resolved.ok) return resolvedError(request, resolved);
  const items = await ensureRepairQueueRows(env, access, resolved.report.id, resolved.report);
  return jsonNoStore(apiRepairQueueResponseBody(resolved, { items }));
}

async function apiSaveRepairQueue(request, env) {
  const parsed = await parseJsonBody(request, RepairQueuePatchBody);
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const body = parsed.data;
  const id = apiAuditIdFromPath(request.url, "/v1/audits/", "/repair-queue");
  const resolved = await resolveApiAuditReport(env, access, id);
  if (!resolved.ok) return resolvedError(request, resolved);

  const reportId = resolved.report.id;
  const saved = await saveRepairQueueItems(env, access, reportId, resolved.report, body);
  if (!saved.ok) return jsonNoStore({ error: saved.error }, saved.status || 400);

  const queue = await apiRepairQueueOverlay(env, access, reportId, resolved.report);
  return jsonNoStore(apiRepairQueueResponseBody(resolved, queue));
}

async function apiCreateRepairAction(request, env, ctx = null) {
  const parsed = await parseJsonBody(request, RepairActionCreateBody);
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const body = parsed.data;
  const id = apiAuditIdFromPath(request.url, "/v1/audits/", "/repair-actions");
  const resolved = await resolveApiAuditReport(env, access, id);
  if (!resolved.ok) return resolvedError(request, resolved);

  const reportId = resolved.report.id;
  const created = await createRepairActionRecord(env, access, reportId, resolved.report, body);
  if (!created.ok) return jsonNoStore({ error: created.error }, created.status || 400);
  for (const eventType of created.events || []) scheduleWebhook(env, access, ctx, resolved, eventType, created.action);

  const queue = await apiRepairQueueOverlay(env, access, reportId, resolved.report);
  return jsonNoStore(
    {
      ok: true,
      action: repairActionDetailResponse(created.action),
      queue: { items: queue.items.map(repairQueueItemDetailResponse), summary: apiRepairQueueSummary(queue.items) }
    },
    created.status || 201
  );
}

async function apiUpdateRepairAction(request, env, ctx = null) {
  const parsed = await parseJsonBody(request, RepairActionPatchBody);
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const body = parsed.data;
  const [auditId, actionId] = apiRepairActionPathParts(request.url);
  if (!isSafeUuid(actionId)) return json({ error: "Action not found." }, 404);
  const resolved = await resolveApiAuditReport(env, access, auditId);
  if (!resolved.ok) return resolvedError(request, resolved);
  const reportId = resolved.report.id;

  const updated = await updateRepairActionRecord(env, access, reportId, resolved.report, actionId, body);
  if (!updated.ok) {
    const respond = updated.status === 404 ? json : jsonNoStore;
    return respond({ error: updated.error }, updated.status || 400);
  }
  for (const eventType of updated.events || []) scheduleWebhook(env, access, ctx, resolved, eventType, updated.action);
  const queue = await apiRepairQueueOverlay(env, access, reportId, resolved.report);
  return jsonNoStore({
    ok: true,
    action: repairActionDetailResponse(updated.action),
    queue: { items: queue.items.map(repairQueueItemDetailResponse), summary: apiRepairQueueSummary(queue.items) }
  });
}

async function apiRepairActionDocument(request, env, suffix, build) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const [auditId, actionId] = repairActionPathParts(request.url, "/v1/audits/", suffix);
  if (!isSafeUuid(actionId)) return json({ error: "Action not found." }, 404);
  const resolved = await resolveApiAuditReport(env, access, auditId);
  if (!resolved.ok) return resolvedError(request, resolved);
  const reportId = resolved.report.id;

  const action = await env.WAITLIST_DB.prepare(
    `SELECT * FROM repair_agent_actions WHERE id = ? AND report_id = ? AND owner_email = ? LIMIT 1`
  )
    .bind(actionId, reportId, access.ownerEmail)
    .first();
  if (!action?.id) return json({ error: "Action not found." }, 404);

  const items = await ensureRepairQueueRows(env, access, reportId, resolved.report);
  const item = repairImplementationItemForAction(items, action);
  if (!item) return jsonNoStore({ error: "Repair item not found." }, 409);

  const doc = await build({ env, access, item, action, report: resolved.report });
  if (doc instanceof Response) return doc;
  if (!doc.ok) return jsonNoStore({ error: doc.error }, doc.status || 400);
  return markdownDownload(doc);
}

const apiGetRepairActionImplementationPack = (request, env) =>
  apiRepairActionDocument(request, env, "/implementation.md", buildRepairImplementationPack);

const apiGetRepairActionProofReceipt = (request, env) =>
  apiRepairActionDocument(request, env, "/proof.md", async ({ env, access, item, action, report }) => {
    if (!action.rerun_report_id) {
      return jsonNoStore({ error: "Attach the fixed rerun report before creating a proof receipt." }, 409);
    }
    const rerun = await resolveApiAuditReport(env, access, action.rerun_report_id || "");
    if (!rerun.ok) return jsonNoStore({ error: rerun.error || "Rerun proof report not found." }, rerun.status || 404);
    return buildRepairProofReceipt({ report, item, action, rerunReport: rerun.report });
  });

async function apiDeleteAudit(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const id = apiAuditIdFromPath(request.url, "/v1/audits/");
  if (!isSafeUuid(id)) return jsonNoStore({ error: "Audit not found." }, 404);
  const row = await env.WAITLIST_DB.prepare(
    `SELECT id, report_id FROM audit_jobs WHERE id = ? AND owner_email = ? LIMIT 1`
  )
    .bind(id, access.ownerEmail)
    .first();
  if (!row?.id) return jsonNoStore({ error: "Audit not found." }, 404);
  let jobDeletedWithReport = false;
  if (row.report_id) {
    const reportRow = await env.WAITLIST_DB.prepare(
      `SELECT id, report_json FROM audit_reports WHERE id = ? AND owner_email = ? LIMIT 1`
    )
      .bind(row.report_id, access.ownerEmail)
      .first();
    if (reportRow?.id) {
      const deleted = await deleteReportRowsWithBlobs(env, [reportRow]);
      if (deleted.protectedIds.includes(row.report_id)) {
        const protectedFixRequest = await protectedFixRequestForReport(env, row.report_id);
        return jsonNoStore(
          {
            error: "This report is linked to a paid Fix Pack, so it cannot be deleted.",
            code: "FIX_PACK_REPORT_LOCKED",
            fixRequestId: protectedFixRequest?.id || ""
          },
          409
        );
      }
      if (!deleted.deletedIds.includes(row.report_id)) {
        return jsonNoStore({ error: "The report could not be deleted. Try again in a minute." }, 409);
      }
      jobDeletedWithReport = true;
    }
  }
  if (!jobDeletedWithReport) {
    await env.WAITLIST_DB.prepare(`DELETE FROM audit_jobs WHERE id = ? AND owner_email = ?`)
      .bind(id, access.ownerEmail)
      .run();
  }
  return jsonNoStore({ ok: true, deleted: true, auditId: id });
}

const apiTokenResponse = (row = {}, unitsThisMonth = 0) => ({
  id: row.id || "",
  monthlyLimit: apiKeyMonthlyLimit(row.monthly_limit) || null,
  unitsThisMonth,
  label: row.label || "API key",
  tokenPrefix: row.token_prefix || "",
  scopes: parseJson(row.scopes_json, []),
  readOnly: parseJson(row.scopes_json, []).includes(READ_ONLY_SCOPE),
  status: row.status || "active",
  createdAt: row.created_at || "",
  updatedAt: row.updated_at || "",
  lastUsedAt: row.last_used_at || "",
  expiresAt: row.expires_at || "",
  revokedAt: row.revoked_at || ""
});

const apiWebhookResponse = (row = {}) => ({
  id: row.id || "",
  url: maskedWebhookUrl(row.url),
  kind: chatWebhookKind(row.url) || "webhook",
  events: webhookEventList(row),
  eventsMode: webhookEventsMode(row),
  sites: parseJson(row.sites_json, []) || [],
  status: row.status || "active",
  createdAt: row.created_at || "",
  updatedAt: row.updated_at || "",
  lastDeliveryAt: row.last_delivery_at || "",
  lastDeliveryStatus: row.last_delivery_status || "",
  lastError: row.last_error || ""
});

function apiAuditIdFromPath(rawUrl, prefix, suffix = "") {
  const pathname = new URL(rawUrl).pathname;
  const withoutPrefix = pathname.slice(prefix.length);
  const value = suffix && withoutPrefix.endsWith(suffix) ? withoutPrefix.slice(0, -suffix.length) : withoutPrefix;
  return decodeURIComponent(value.replace(/^\/|\/$/g, ""));
}

async function resolveApiAuditReport(env, access, id, { allowTeaser = false } = {}) {
  let job = null;
  let reportId = id;
  if (isSafeUuid(id)) {
    job = await env.WAITLIST_DB.prepare(`SELECT * FROM audit_jobs WHERE id = ? AND owner_email = ? LIMIT 1`)
      .bind(id, access.ownerEmail)
      .first();
    if (job?.id) reportId = job.report_id || "";
  }
  if (!reportId) {
    if (job?.status === "failed") return { ok: false, status: 409, error: job.error || "Audit failed." };
    return {
      ok: false,
      status: 409,
      error: "This audit is still running. Poll the audit status and try again when it finishes."
    };
  }
  if (!isSafeReportId(reportId)) return { ok: false, status: 404, error: "Report not found." };
  const locked = !(await hasFullReportAccess(env, access, reportId));
  if (locked && !allowTeaser) return { ok: false, status: 402, error: PLAN_REQUIRED_MESSAGE, lock: true };
  const row = await env.WAITLIST_DB.prepare(
    `SELECT id, report_json, owner_email, expires_at, url, target_host, created_at, updated_at FROM audit_reports WHERE
      id = ? AND owner_email = ? LIMIT 1`
  )
    .bind(reportId, access.ownerEmail)
    .first();
  if (!row?.report_json) {
    if (job?.status === "queued" || job?.status === "running")
      return {
        ok: false,
        status: 409,
        error: "This audit is still running. Poll the audit status and try again when it finishes."
      };
    return { ok: false, status: 404, error: "Report not found." };
  }
  if (row.expires_at && row.expires_at <= new Date().toISOString()) {
    const deleted = await deleteReportRowsWithBlobs(env, [{ id: reportId, report_json: row.report_json }]);
    if (!deleted.protectedIds.includes(reportId))
      return { ok: false, status: 404, error: "This report expired. Run a new audit to get a fresh report." };
    row.expires_at = null;
  }
  const reportJson = await reportJsonForRow(env, row);
  if (!reportJson) return { ok: false, status: 404, error: "Report not found." };
  const parsedReport = parseJson(reportJson, null);
  if (!parsedReport) return { ok: false, status: 404, error: "Report not found." };
  return { ok: true, locked, job, report: reportWithAuditRow(parsedReport, row, reportId) };
}

async function apiRepairQueueOverlay(env, access, reportId, report = {}) {
  if (!isSafeReportId(reportId)) return { items: [], byIssue: new Map() };
  const [queueRows, actionRows] = await Promise.all([
    env.WAITLIST_DB.prepare(`SELECT * FROM repair_queue_items WHERE report_id = ? AND owner_email = ?`)
      .bind(reportId, access.ownerEmail)
      .all(),
    env.WAITLIST_DB.prepare(
      `SELECT * FROM repair_agent_actions WHERE report_id = ? AND owner_email = ? ORDER BY updated_at DESC LIMIT 200`
    )
      .bind(reportId, access.ownerEmail)
      .all()
  ]);
  const items = deriveRepairQueueItems(report, queueRows.results, actionRows.results);
  return { items, byIssue: new Map(items.map((item) => [item.issueId, item])) };
}

const apiRepairQueueResponseBody = (resolved = {}, queue = {}) => ({
  ok: true,
  audit_id: resolved.job?.id || "",
  report_id: resolved.report?.id || "",
  items: (queue.items || []).map(repairQueueItemDetailResponse),
  summary: apiRepairQueueSummary(queue.items || []),
  unavailable: false
});

function apiRepairActionPathParts(rawUrl) {
  const pathname = new URL(rawUrl).pathname;
  const prefix = "/v1/audits/";
  const marker = "/repair-actions/";
  if (!pathname.startsWith(prefix) || !pathname.includes(marker)) return ["", ""];
  const rest = pathname.slice(prefix.length);
  const markerIndex = rest.indexOf(marker.slice(1));
  return [rest.slice(0, markerIndex), rest.slice(markerIndex + marker.length - 1)].map((part) =>
    decodeURIComponent(part.replace(/^\/|\/$/g, ""))
  );
}

const resolvedError = (request, resolved) =>
  jsonNoStore({ ...(resolved.lock ? teaserLock(request) : {}), error: resolved.error }, resolved.status);

const scheduleWebhook = (env, access, ctx, resolved, eventType, action) =>
  scheduleRepairActionWebhook(
    {
      env,
      ownerEmail: access.ownerEmail,
      ctx,
      report: resolved.report,
      label: "API repair action webhook delivery failed"
    },
    eventType,
    action
  );

async function apiPageCheck(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const fullAccess = await hasFullReportAccess(env, access);
  if (!fullAccess) return runPageCheck(request, env, { teaser: true });
  return runPageCheck(request, env, {
    teaser: false,
    quotaChecks: (hostname) => paidApiCheckQuotaChecks(access.apiTokenId, hostname)
  });
}

async function apiLinkProfile(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const params = new URL(request.url).searchParams;
  const domain = String(params.get("domain") || "").slice(0, 300);
  const competitors = String(params.get("competitors") || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean)
    .slice(0, 5);
  if (!domain) return jsonNoStore({ error: "Pass ?domain=example.com." }, 400);
  const profile = await linkProfile(env, domain, competitors);
  if (!profile) return jsonNoStore({ error: "Link data is not published yet." }, 503);
  if (profile.status !== "ready") return jsonNoStore({ error: profile.warnings?.[0] || "Link data failed." }, 502);
  if (!(await hasFullReportAccess(env, access))) {
    return jsonNoStore({ ok: true, ...teaserLock(request), links: linkProfileTeaser(profile) });
  }
  const backlinks = await backlinksFor(env, profile.target.domain, refPairs(profile));
  return jsonNoStore({ ok: true, links: backlinks ? { ...profile, backlinks } : profile });
}

const teaserLock = (request) => ({
  teaser: true,
  code: "PLAN_REQUIRED",
  message: PLAN_REQUIRED_MESSAGE,
  upgrade_url: `${new URL(request.url).origin}/pricing`
});

const randomApiTokenSecret = () => `sfk_live_${randomHex(24)}`;

export {
  apiGetUsage,
  teaserLock,
  apiAuditIdFromPath,
  apiLinkProfile,
  apiPageCheck,
  apiCreateAudit,
  apiCreateProject,
  apiCreateProjectsBulk,
  apiCreateRepairAction,
  apiDeleteAudit,
  apiGetAudit,
  apiGetAuditIssues,
  apiGetAuditReport,
  apiCompareAudits,
  apiGetPaidAds,
  apiWriteAdCopy,
  apiAskAudit,
  apiApplyAdsChanges,
  apiPublishAdDraft,
  apiGetRepairActionImplementationPack,
  apiGetRepairActionProofReceipt,
  apiGetRepairQueue,
  apiSaveRepairQueue,
  apiUpdateRepairAction,
  apiListAudits,
  apiLookerAudits,
  apiLookerAiVisibility,
  apiLookerAiTraffic,
  apiLookerRankings,
  apiLookerLocal,
  apiLookerBusinessProfile,
  apiLookerReviewThemes,
  apiListProjects,
  apiTokenResponse,
  apiWebhookResponse,
  createDeveloperApiToken,
  createDeveloperWebhook,
  updateDeveloperWebhook,
  apiCreateWebhook,
  apiUpdateWebhook,
  apiRevokeWebhook,
  getDeveloperApiSummary,
  insertApiToken,
  randomApiTokenSecret,
  resolveApiAuditReport,
  revokeDeveloperApiToken,
  revokeDeveloperWebhook,
  rotateDeveloperWebhookSecret,
  updateDeveloperApiToken
};
