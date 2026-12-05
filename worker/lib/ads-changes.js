import { cleanText } from "../../shared/text.js";
import { adsClient, adsAccountReady } from "./google-ads.js";
import { accessTokenFor, grantedScopes, loadGoogleConnection } from "./google.js";
import {
  addMicrosoftNegatives,
  loadMicrosoftConnection,
  microsoftAccessToken,
  microsoftAdsConfigured,
  microsoftClient
} from "./microsoft-ads.js";
import { hasAnyPaidPlan } from "./paid-features.js";

export const MAX_CHANGES_PER_CALL = 50;

export class AdsChangeError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const digits = (value) => String(value || "").replace(/\D/g, "");

export function selectChanges(account, changeIds = []) {
  const wanted = new Set(changeIds.map(String));
  return (account?.changes || []).filter((change) => wanted.has(change.id)).slice(0, MAX_CHANGES_PER_CALL);
}

export function negativeOperations(customerId, changes = []) {
  const ops = [];
  for (const change of changes) {
    if (change.type !== "add_negative_keyword" || !["PHRASE", "EXACT", "BROAD"].includes(change.matchType)) continue;
    for (const campaign of change.campaigns) {
      if (!/^\d+$/.test(String(campaign.id))) continue;
      ops.push({
        change,
        campaign,
        operation: {
          create: {
            campaign: `customers/${digits(customerId)}/campaigns/${campaign.id}`,
            negative: true,
            keyword: { text: String(change.keyword).slice(0, 80), matchType: change.matchType }
          }
        }
      });
    }
  }
  return ops;
}

export async function listAppliedChanges(env, ownerEmail, reportId) {
  if (!env?.WAITLIST_DB) return [];
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT change_id, customer_id, campaign_id, status, error, applied_at FROM ads_changes WHERE owner_email = ? AND
      report_id = ?`
  )
    .bind(ownerEmail, reportId)
    .all()
    .catch(() => ({ results: [] }));
  return rows.results || [];
}

async function appliedInAccount(env, ownerEmail, customerId) {
  if (!env?.WAITLIST_DB) return [];
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT change_id, campaign_id FROM ads_changes WHERE owner_email = ? AND customer_id = ? AND status = 'applied'`
  )
    .bind(ownerEmail, customerId)
    .all()
    .catch(() => ({ results: [] }));
  return rows.results || [];
}

export const ADS_PLATFORMS = Object.freeze(["google", "microsoft"]);

const accountKey = (platform, customerId) => (platform === "microsoft" ? `ms:${customerId}` : customerId);

async function googleWriter(env, ownerEmail, account, customerId, fetcher) {
  if (!adsAccountReady(env)) throw new AdsChangeError("Google Ads isn't switched on yet.", 503, "ADS_OFF");
  const connection = await loadGoogleConnection(env, ownerEmail);
  if (!connection || connection.status !== "active" || !grantedScopes(connection.scopes).ads)
    throw new AdsChangeError("Reconnect Google Ads on Sites first.", 409, "ADS_NOT_CONNECTED");
  return async (ops) => {
    const client = adsClient(env, await accessTokenFor(env, connection), fetcher);
    const payload = await client.request(`customers/${customerId}/campaignCriteria:mutate`, {
      body: { operations: ops.map((op) => op.operation), partialFailure: true },
      loginCustomerId: account.account.loginCustomerId || ""
    });
    const failed = new Map();
    for (const detail of payload.partialFailureError?.details || [])
      for (const error of detail.errors || []) {
        const index = Number(error.location?.fieldPathElements?.find((item) => item.fieldName === "operations")?.index);
        if (Number.isInteger(index))
          failed.set(index, cleanText(error.message || "Google Ads refused this change.", 200));
      }
    return ops.map((_, index) => ({
      error: failed.get(index) || "",
      resourceName: failed.has(index) ? "" : String(payload.results?.[index]?.resourceName || "")
    }));
  };
}

async function microsoftWriter(env, ownerEmail, account, customerId, fetcher) {
  if (!microsoftAdsConfigured(env))
    throw new AdsChangeError("Microsoft Advertising isn't switched on yet.", 503, "ADS_OFF");
  const connection = await loadMicrosoftConnection(env, ownerEmail);
  if (!connection || connection.status !== "active")
    throw new AdsChangeError("Reconnect Microsoft Advertising on Sites first.", 409, "ADS_NOT_CONNECTED");
  return async (ops) => {
    const client = microsoftClient(env, await microsoftAccessToken(env, connection, fetcher), fetcher);
    return addMicrosoftNegatives(
      client,
      { customerId: account.account.customerId || "", accountId: customerId },
      ops.map((op) => ({ campaignId: op.campaign.id, keyword: op.change.keyword, matchType: op.change.matchType }))
    );
  };
}

export async function applyAdsChanges(
  env,
  { ownerEmail, accessMode, reportId, report, changeIds, platform = "google" },
  { fetcher } = {}
) {
  if (!ADS_PLATFORMS.includes(platform)) throw new AdsChangeError("Unknown ads platform.", 400, "UNKNOWN_PLATFORM");
  if (!(await hasAnyPaidPlan(env, ownerEmail, { accessMode })))
    throw new AdsChangeError("Applying ad changes comes with the paid plans.", 402, "PAID_FEATURE_LOCKED");
  const account = platform === "microsoft" ? report?.paidAds?.microsoftAccount : report?.paidAds?.account;
  const label = platform === "microsoft" ? "Microsoft Advertising" : "Google Ads";
  const customerId = digits(account?.account?.id);
  if (!customerId) throw new AdsChangeError(`This report has no ${label} account audit.`, 409, "NO_ADS_ACCOUNT");
  const changes = selectChanges(account, changeIds);
  if (!changes.length)
    throw new AdsChangeError("None of those changes are proposed in this report.", 400, "UNKNOWN_CHANGES");
  const write = await (platform === "microsoft" ? microsoftWriter : googleWriter)(
    env,
    ownerEmail,
    account,
    customerId,
    fetcher
  );
  const storedId = accountKey(platform, customerId);
  const already = new Set(
    (await appliedInAccount(env, ownerEmail, storedId)).map((row) => `${row.change_id}|${row.campaign_id}`)
  );
  const ops = negativeOperations(customerId, changes).filter((op) => !already.has(`${op.change.id}|${op.campaign.id}`));
  const results = [];
  if (ops.length) {
    const outcomes = await write(ops);
    const now = new Date().toISOString();
    ops.forEach((op, index) => {
      const { error = "", resourceName = "" } = outcomes[index] || { error: `${label} didn't confirm this change.` };
      results.push({
        changeId: op.change.id,
        campaign: op.campaign.name,
        status: error ? "failed" : "applied",
        error,
        resourceName
      });
    });
    if (env.WAITLIST_DB)
      await env.WAITLIST_DB.batch(
        results.map((result, index) =>
          env.WAITLIST_DB.prepare(
            `INSERT INTO ads_changes (owner_email, report_id, change_id, customer_id, campaign_id, status, error,
              resource_name, applied_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (owner_email, customer_id,
              campaign_id, change_id) DO UPDATE SET status = excluded.status, error = excluded.error, resource_name =
              excluded.resource_name, applied_at = excluded.applied_at, report_id = excluded.report_id`
          ).bind(
            ownerEmail,
            reportId,
            result.changeId,
            storedId,
            ops[index].campaign.id,
            result.status,
            result.error || null,
            result.resourceName || null,
            now
          )
        )
      );
  }
  return {
    applied: results.filter((item) => item.status === "applied").length,
    failed: results.filter((item) => item.status === "failed").length,
    skippedAlreadyApplied: negativeOperations(customerId, changes).length - ops.length,
    results
  };
}
