/** @description The developer page summary of keys and webhooks, and the API usage and data allowance of the calling key. */
import { WEBHOOK_EVENTS } from "../../../shared/webhook-events.js";
import { MCP_TOOLSETS } from "../../lib/mcp-toolsets.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../../lib/auth.js";
import { jsonNoStore } from "../../lib/http.js";
import { apiKeyMonthResetAt, apiKeyMonthlyLimit, apiKeyUsage } from "../../lib/api-key-caps.js";
import { dataAllowanceForOwner } from "../../lib/spend-budget.js";
import { apiTokenResponse } from "./tokens.js";
import { apiWebhookResponse } from "./webhooks.js";

/** @param {Request} request @param {Env} env */
export async function getDeveloperApiSummary(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);

  /** @type {Promise<D1Result<import("./tokens.js").ApiTokenView & { id: string }>>} */
  const tokenRows = env.WAITLIST_DB.prepare(
    `SELECT * FROM api_tokens WHERE owner_email = ? AND status = 'active' ORDER BY updated_at DESC LIMIT 20`
  )
    .bind(access.ownerEmail)
    .all();
  const [tokens, webhooks] = await Promise.all([
    tokenRows,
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
      tools: Object.values(MCP_TOOLSETS).flat(),
      toolsets: MCP_TOOLSETS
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

/** @param {Request} request @param {Env} env */
export async function apiGetUsage(request, env) {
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
  const byFeature =
    /** @type {{ byFeature?: ReturnType<typeof import("../../../shared/pricing-flags.js").spendByFeature> }} the no-plan answer has none */ (
      allowance
    ).byFeature || [];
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
      by_feature: byFeature.map((row) => ({ feature: row.feature, usd: row.usd, calls: row.calls }))
    }
  });
}
