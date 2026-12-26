import { validAdGroups } from "../../shared/ad-copy.js";
import { hostKey } from "../../shared/search-data.js";
import { cleanText } from "../../shared/text.js";
import { adsClient, adsAccountReady } from "./google-ads.js";
import { accessTokenFor, grantedScopes, loadGoogleConnection } from "./google.js";
import {
  addMicrosoftAd,
  addMicrosoftNegatives,
  pauseMicrosoftKeywords,
  setMicrosoftBudgets,
  loadMicrosoftConnection,
  microsoftAccessToken,
  microsoftAdsConfigured,
  microsoftClient
} from "./microsoft-ads.js";
import {
  loadOpenaiAdsConnection,
  openaiAdsClientFor,
  openaiAdsConfigured,
  pauseOpenaiCampaigns
} from "./openai-ads.js";
import { hasAnyPaidPlan } from "./paid-features.js";

/** @typedef {(input: string | URL | Request, init?: RequestInit) => Promise<Response>} AdsFetcher */
/** @typedef {import("./microsoft-ads.js").MicrosoftClient} MicrosoftClient */
/** @typedef {import("./microsoft-ads.js").AccountScope} AccountScope */
/** @typedef {{ id?: string, name?: string }} ChangeCampaign */
/** @typedef {{ id: string, type: string, keyword?: unknown, matchType?: string, campaigns: ChangeCampaign[], adGroup?: { id?: string }, criterionId?: string, campaignId?: string, budgetId?: unknown, from?: unknown, to?: unknown }} AdsChange A change the account audit proposed, as stored in the report JSON */
/** @typedef {{ id: string, name: string, finalUrls?: string[] }} AuditAdGroup */
/** @typedef {{ account: { id?: string, loginCustomerId?: string, customerId?: string }, changes?: AdsChange[], adGroups?: AuditAdGroup[] }} AdsAuditAccount One platform's account audit in a stored report */
/** @typedef {{ url?: string, paidAds?: { account?: AdsAuditAccount, microsoftAccount?: AdsAuditAccount, openaiAccount?: AdsAuditAccount } | null }} AdsReport */
/** @typedef {{ change: AdsChange, kind: string, campaign: ChangeCampaign, target?: string, amount?: number, operation?: unknown }} AdsOp */
/** @typedef {({ error?: string, resourceName?: string } | undefined)[]} AdsOutcomes */
/** @typedef {(ops: AdsOp[]) => Promise<AdsOutcomes>} AdsWriter */
/** @typedef {(env: Env, ownerEmail: string, account: AdsAuditAccount, customerId: string, fetcher: AdsFetcher | undefined) => Promise<AdsWriter>} AdsWriterFactory */
/** @typedef {{ change_id: string, customer_id: string, campaign_id: string, status: string, error: string | null, applied_at: string }} AppliedChangeRow An ads_changes row */
/** @typedef {{ adGroupId?: unknown, headlines?: unknown, descriptions?: unknown, path1?: string, path2?: string, finalUrl?: string }} AdDraftInput */

export const MAX_CHANGES_PER_CALL = 50;

export class AdsChangeError extends Error {
  /** @param {string} message @param {number} status @param {string} code */
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** @param {unknown} value */
const digits = (value) => String(value || "").replace(/\D/g, "");

/** @param {AdsAuditAccount | null | undefined} account @param {unknown[]} [changeIds] */
export function selectChanges(account, changeIds = []) {
  const wanted = new Set(changeIds.map(String));
  return (account?.changes || []).filter((change) => wanted.has(change.id)).slice(0, MAX_CHANGES_PER_CALL);
}

/** @param {string} customerId @param {AdsChange[]} [changes] */
export function negativeOperations(customerId, changes = []) {
  const ops = [];
  for (const change of changes) {
    if (
      change.type !== "add_negative_keyword" ||
      !(/** @type {readonly (string | undefined)[]} */ (["PHRASE", "EXACT", "BROAD"]).includes(change.matchType))
    )
      continue;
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

/** @param {string} customerId @param {AdsChange[]} [changes] */
export function pauseOperations(customerId, changes = []) {
  return changes
    .filter((change) => change.type === "pause_keyword")
    .filter(
      /** @param {AdsChange} change @returns {change is AdsChange & { adGroup: { id: string } }} */
      (change) => /^\d+$/.test(change.adGroup?.id || "") && /^\d+$/.test(change.criterionId || "")
    )
    .map((change) => ({
      change,
      kind: "pause",
      campaign: change.campaigns[0] || { id: "", name: "" },
      target: `${change.adGroup.id}~${change.criterionId}`,
      operation: {
        update: {
          resourceName: `customers/${digits(customerId)}/adGroupCriteria/${change.adGroup.id}~${change.criterionId}`,
          status: "PAUSED"
        },
        updateMask: "status"
      }
    }));
}

/** @param {string} customerId @param {AdsChange[]} [changes] @param {string} [platform] */
export function budgetOperations(customerId, changes = [], platform = "google") {
  const prefix = `customers/${digits(customerId)}/campaignBudgets/`;
  return changes
    .filter((change) => change.type === "raise_budget" && /^\d+$/.test(change.campaignId || ""))
    .filter((change) => Number(change.to) > Number(change.from) && Number(change.to) <= Number(change.from) * 1.5 + 1)
    .filter((change) => platform === "microsoft" || String(change.budgetId).startsWith(prefix))
    .map((change) => ({
      change,
      kind: "budget",
      campaign: change.campaigns[0] || { id: change.campaignId, name: "" },
      target: change.campaignId,
      amount: Math.round(Number(change.to) * 100) / 100,
      operation: {
        update: { resourceName: change.budgetId, amountMicros: String(Math.round(Number(change.to) * 100) * 10_000) },
        updateMask: "amount_micros"
      }
    }));
}

/** @param {AdsChange[]} [changes] */
export function campaignPauseOperations(changes = []) {
  return changes
    .filter((change) => change.type === "pause_campaign" && /^[A-Za-z0-9_-]{1,64}$/.test(change.campaignId || ""))
    .map((change) => ({
      change,
      kind: "pause_campaign",
      campaign: change.campaigns?.[0] || { id: change.campaignId, name: "" },
      target: change.campaignId
    }));
}

/** @param {string} customerId @param {AdsChange[]} [changes] @param {string} [platform] @returns {AdsOp[]} */
export function changeOperations(customerId, changes = [], platform = "google") {
  if (platform === "openai") return campaignPauseOperations(changes);
  return [
    ...negativeOperations(customerId, changes).map((op) => ({ ...op, kind: "negative", target: op.campaign.id })),
    ...pauseOperations(customerId, changes),
    ...budgetOperations(customerId, changes, platform)
  ];
}

/** @param {Env} env @param {string} ownerEmail @param {string} reportId */
export async function listAppliedChanges(env, ownerEmail, reportId) {
  if (!env?.WAITLIST_DB) return [];
  const rows = /** @type {{ results?: AppliedChangeRow[] }} */ (
    await env.WAITLIST_DB.prepare(
      `SELECT change_id, customer_id, campaign_id, status, error, applied_at FROM ads_changes WHERE owner_email = ? AND
      report_id = ?`
    )
      .bind(ownerEmail, reportId)
      .all()
      .catch(() => ({ results: [] }))
  );
  return rows.results || [];
}

/** @param {Env} env @param {string} ownerEmail @param {string} customerId */
async function appliedInAccount(env, ownerEmail, customerId) {
  if (!env?.WAITLIST_DB) return [];
  const rows = /** @type {{ results?: Pick<AppliedChangeRow, "change_id" | "campaign_id">[] }} */ (
    await env.WAITLIST_DB.prepare(
      `SELECT change_id, campaign_id FROM ads_changes WHERE owner_email = ? AND customer_id = ? AND status = 'applied'`
    )
      .bind(ownerEmail, customerId)
      .all()
      .catch(() => ({ results: [] }))
  );
  return rows.results || [];
}

export const ADS_PLATFORMS = Object.freeze(["google", "microsoft", "openai"]);
/** @type {Readonly<Record<string, { field: "account" | "microsoftAccount" | "openaiAccount", label: string, prefix: string }>>} */
const PLATFORMS = {
  google: { field: "account", label: "Google Ads", prefix: "" },
  microsoft: { field: "microsoftAccount", label: "Microsoft Advertising", prefix: "ms:" },
  openai: { field: "openaiAccount", label: "OpenAI Ads", prefix: "oa:" }
};

/** @param {string} platform @param {string} customerId */
const accountKey = (platform, customerId) => `${PLATFORMS[platform]?.prefix || ""}${customerId}`;

/** @type {AdsWriterFactory} */
async function googleWriter(env, ownerEmail, account, customerId, fetcher) {
  if (!adsAccountReady(env)) throw new AdsChangeError("Google Ads isn't switched on yet.", 503, "ADS_OFF");
  const connection = await loadGoogleConnection(env, ownerEmail);
  if (!connection || connection.status !== "active" || !grantedScopes(connection.scopes).ads)
    throw new AdsChangeError("Reconnect Google Ads on Sites first.", 409, "ADS_NOT_CONNECTED");
  const endpoints = { negative: "campaignCriteria", pause: "adGroupCriteria", budget: "campaignBudgets" };
  return async (/** @type {AdsOp[]} */ ops) => {
    const client = adsClient(env, await accessTokenFor(env, connection), fetcher);
    const results = new Array(ops.length);
    for (const [kind, endpoint] of Object.entries(endpoints)) {
      const batch = ops.map((op, index) => ({ op, index })).filter(({ op }) => op.kind === kind);
      if (!batch.length) continue;
      const payload = await client.request(`customers/${customerId}/${endpoint}:mutate`, {
        body: { operations: batch.map(({ op }) => op.operation), partialFailure: true },
        loginCustomerId: account.account.loginCustomerId || ""
      });
      const failed = new Map();
      for (const detail of payload.partialFailureError?.details || [])
        for (const error of detail.errors || []) {
          const index = Number(
            error.location?.fieldPathElements?.find(
              (/** @type {{ fieldName?: unknown, index?: unknown }} */ item) => item.fieldName === "operations"
            )?.index
          );
          if (Number.isInteger(index))
            failed.set(index, cleanText(error.message || "Google Ads refused this change.", 200));
        }
      batch.forEach(({ index }, position) => {
        results[index] = {
          error: failed.get(position) || "",
          resourceName: failed.has(position) ? "" : String(payload.results?.[position]?.resourceName || "")
        };
      });
    }
    return results;
  };
}

/** @type {AdsWriterFactory} */
async function microsoftWriter(env, ownerEmail, account, customerId, fetcher) {
  if (!microsoftAdsConfigured(env))
    throw new AdsChangeError("Microsoft Advertising isn't switched on yet.", 503, "ADS_OFF");
  const connection = await loadMicrosoftConnection(env, ownerEmail);
  if (!connection || connection.status !== "active")
    throw new AdsChangeError("Reconnect Microsoft Advertising on Sites first.", 409, "ADS_NOT_CONNECTED");
  return async (/** @type {AdsOp[]} */ ops) => {
    const client = microsoftClient(env, await microsoftAccessToken(env, connection, fetcher), fetcher);
    const scope = { customerId: account.account.customerId || "", accountId: customerId };
    const results = new Array(ops.length);
    /** @template T
     * @param {string} kind
     * @param {(client: MicrosoftClient, scope: AccountScope, items: T[]) => Promise<unknown[]>} write
     * @param {(op: AdsOp) => T} shape */
    const run = async (kind, write, shape) => {
      const batch = ops.map((op, index) => ({ op, index })).filter(({ op }) => op.kind === kind);
      if (!batch.length) return;
      const outcomes = await write(
        client,
        scope,
        batch.map(({ op }) => shape(op))
      );
      batch.forEach(({ index }, position) => {
        results[index] = outcomes[position];
      });
    };
    await run("negative", addMicrosoftNegatives, (op) => ({
      campaignId: op.campaign.id,
      keyword: op.change.keyword,
      matchType: op.change.matchType
    }));
    await run("pause", pauseMicrosoftKeywords, (op) => ({
      adGroupId: /** @type {{ id: string }} pauseOperations only keeps changes with one */ (op.change.adGroup).id,
      criterionId: op.change.criterionId
    }));
    await run("budget", setMicrosoftBudgets, (op) => ({ campaignId: op.change.campaignId, amount: op.amount }));
    return results;
  };
}

/** @type {AdsWriterFactory} */
async function openaiWriter(env, ownerEmail, account, customerId, fetcher) {
  if (!openaiAdsConfigured(env)) throw new AdsChangeError("OpenAI Ads isn't switched on yet.", 503, "ADS_OFF");
  const connection = await loadOpenaiAdsConnection(env, ownerEmail);
  if (!connection || connection.status !== "active" || (connection.account_id && connection.account_id !== customerId))
    throw new AdsChangeError("Paste your OpenAI Ads key for this account on Sites first.", 409, "ADS_NOT_CONNECTED");
  return async (/** @type {AdsOp[]} */ ops) =>
    pauseOpenaiCampaigns(
      await openaiAdsClientFor(env, connection, fetcher),
      /** @type {string[]} campaignPauseOperations only keeps changes with a campaign id */ (ops.map((op) => op.target))
    );
}

/** @param {Env} env
 * @param {{ ownerEmail: string, accessMode?: unknown, reportId: string, report: AdsReport | null | undefined, changeIds?: unknown[], platform?: string }} request
 * @param {{ fetcher?: AdsFetcher }} [options] */
export async function applyAdsChanges(
  env,
  { ownerEmail, accessMode, reportId, report, changeIds, platform = "google" },
  { fetcher } = {}
) {
  if (!ADS_PLATFORMS.includes(platform)) throw new AdsChangeError("Unknown ads platform.", 400, "UNKNOWN_PLATFORM");
  if (!(await hasAnyPaidPlan(env, ownerEmail, { accessMode })))
    throw new AdsChangeError("Applying ad changes comes with the paid plans.", 402, "PAID_FEATURE_LOCKED");
  const { field, label } = PLATFORMS[platform];
  const account = report?.paidAds?.[field];
  const customerId =
    platform === "openai"
      ? /^[A-Za-z0-9_-]{1,64}$/.test(account?.account?.id || "")
        ? /** @type {{ account: { id: string } }} the test above read its id */ (account).account.id
        : ""
      : digits(account?.account?.id);
  if (!customerId) throw new AdsChangeError(`This report has no ${label} account audit.`, 409, "NO_ADS_ACCOUNT");
  const changes = selectChanges(account, changeIds);
  if (!changes.length)
    throw new AdsChangeError("None of those changes are proposed in this report.", 400, "UNKNOWN_CHANGES");
  const write = await /** @type {Record<string, AdsWriterFactory>} */ ({
    google: googleWriter,
    microsoft: microsoftWriter,
    openai: openaiWriter
  })[platform](
    env,
    ownerEmail,
    /** @type {AdsAuditAccount} customerId was read from it */ (account),
    customerId,
    fetcher
  );
  const storedId = accountKey(platform, customerId);
  const already = new Set(
    (await appliedInAccount(env, ownerEmail, storedId)).map((row) => `${row.change_id}|${row.campaign_id}`)
  );
  const ops = changeOperations(customerId, changes, platform).filter(
    (op) => !already.has(`${op.change.id}|${op.target}`)
  );
  /** @type {{ changeId: string, campaign: string | undefined, status: string, error: string, resourceName: string }[]} */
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
            ops[index].target,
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
    skippedAlreadyApplied: changeOperations(customerId, changes, platform).length - ops.length,
    results
  };
}

/** @param {unknown} value */
const textHash = (value) => {
  let hash = 0x811c9dc5;
  for (const char of String(value))
    hash = Math.imul(hash ^ /** @type {number} a character has a code point */ (char.codePointAt(0)), 0x01000193) >>> 0;
  return hash.toString(36);
};

/** @param {AdsAuditAccount | null | undefined} account @param {AdsReport | null | undefined} report @param {AdDraftInput} input */
export function adDraftFor(
  account,
  report,
  { adGroupId, headlines, descriptions, path1 = "", path2 = "", finalUrl = "" }
) {
  const group = (account?.adGroups || []).find((item) => item.id === String(adGroupId || ""));
  if (!group) throw new AdsChangeError("Pick an ad group from this report's account audit.", 400, "UNKNOWN_AD_GROUP");
  const [ad] = validAdGroups({
    ad_groups: [{ name: group.name, keywords: [], headlines, descriptions, path1, path2 }]
  });
  if (!ad)
    throw new AdsChangeError(
      "An ad needs at least 3 headlines of 30 characters and 2 descriptions of 90 characters.",
      400,
      "INVALID_AD"
    );
  const url = String(finalUrl || group.finalUrls?.[0] || report?.url || "");
  /** @param {string} value */
  const parse = (value) => {
    try {
      return new URL(value);
    } catch {
      return null;
    }
  };
  const parsed = parse(url);
  const audited = parse(report?.url || "")?.hostname || "";
  if (!parsed || !/^https?:$/.test(parsed.protocol) || !audited || hostKey(parsed.hostname) !== hostKey(audited))
    throw new AdsChangeError("The ad must send people to a page on the audited site.", 400, "INVALID_FINAL_URL");
  const draft = { ...ad, adGroupId: group.id, adGroupName: group.name, finalUrl: parsed.href };
  return {
    ...draft,
    id: `ad:${group.id}:${textHash(JSON.stringify([draft.headlines, draft.descriptions, draft.path1, draft.path2, draft.finalUrl]))}`
  };
}

/** @param {Env} env
 * @param {{ ownerEmail: string, accessMode?: unknown, reportId: string, report: AdsReport | null | undefined, platform?: string, draft?: AdDraftInput }} request
 * @param {{ fetcher?: AdsFetcher }} [options] */
export async function publishAdDraft(
  env,
  { ownerEmail, accessMode, reportId, report, platform = "google", draft: input },
  { fetcher } = {}
) {
  if (!["google", "microsoft"].includes(platform))
    throw new AdsChangeError(
      "Publishing ad drafts works with Google Ads and Microsoft Advertising.",
      400,
      "UNKNOWN_PLATFORM"
    );
  if (!(await hasAnyPaidPlan(env, ownerEmail, { accessMode })))
    throw new AdsChangeError("Publishing ads comes with the paid plans.", 402, "PAID_FEATURE_LOCKED");
  const account = platform === "microsoft" ? report?.paidAds?.microsoftAccount : report?.paidAds?.account;
  const label = platform === "microsoft" ? "Microsoft Advertising" : "Google Ads";
  const customerId = digits(account?.account?.id);
  if (!customerId) throw new AdsChangeError(`This report has no ${label} account audit.`, 409, "NO_ADS_ACCOUNT");
  const draft = adDraftFor(account, report, input || {});
  const storedId = accountKey(platform, customerId);
  const done = await appliedInAccount(env, ownerEmail, storedId);
  if (done.some((row) => row.change_id === draft.id && row.campaign_id === draft.adGroupId))
    return { status: "already_published", draft, resourceName: "" };
  let outcome;
  if (platform === "microsoft") {
    if (!microsoftAdsConfigured(env))
      throw new AdsChangeError("Microsoft Advertising isn't switched on yet.", 503, "ADS_OFF");
    const connection = await loadMicrosoftConnection(env, ownerEmail);
    if (!connection || connection.status !== "active")
      throw new AdsChangeError("Reconnect Microsoft Advertising on Sites first.", 409, "ADS_NOT_CONNECTED");
    const client = microsoftClient(env, await microsoftAccessToken(env, connection, fetcher), fetcher);
    outcome = await addMicrosoftAd(
      client,
      {
        customerId: /** @type {AdsAuditAccount} customerId was read from it */ (account).account.customerId || "",
        accountId: customerId
      },
      draft
    );
  } else {
    if (!adsAccountReady(env)) throw new AdsChangeError("Google Ads isn't switched on yet.", 503, "ADS_OFF");
    const connection = await loadGoogleConnection(env, ownerEmail);
    if (!connection || connection.status !== "active" || !grantedScopes(connection.scopes).ads)
      throw new AdsChangeError("Reconnect Google Ads on Sites first.", 409, "ADS_NOT_CONNECTED");
    const client = adsClient(env, await accessTokenFor(env, connection), fetcher);
    const payload = await client.request(`customers/${customerId}/adGroupAds:mutate`, {
      body: {
        operations: [
          {
            create: {
              adGroup: `customers/${customerId}/adGroups/${draft.adGroupId}`,
              status: "PAUSED",
              ad: {
                finalUrls: [draft.finalUrl],
                responsiveSearchAd: {
                  headlines: draft.headlines.map((/** @type {string} */ text) => ({ text })),
                  descriptions: draft.descriptions.map((/** @type {string} */ text) => ({ text })),
                  ...(draft.path1 ? { path1: draft.path1 } : {}),
                  ...(draft.path2 ? { path2: draft.path2 } : {})
                }
              }
            }
          }
        ]
      },
      loginCustomerId:
        /** @type {AdsAuditAccount} customerId was read from it */ (account).account.loginCustomerId || ""
    });
    outcome = { error: "", resourceName: String(payload.results?.[0]?.resourceName || "") };
  }
  const status = outcome.error ? "failed" : "applied";
  if (env.WAITLIST_DB)
    await env.WAITLIST_DB.prepare(
      `INSERT INTO ads_changes (owner_email, report_id, change_id, customer_id, campaign_id, status, error,
        resource_name, applied_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (owner_email, customer_id,
        campaign_id, change_id) DO UPDATE SET status = excluded.status, error = excluded.error, resource_name =
        excluded.resource_name, applied_at = excluded.applied_at, report_id = excluded.report_id`
    )
      .bind(
        ownerEmail,
        reportId,
        draft.id,
        storedId,
        draft.adGroupId,
        status,
        outcome.error || null,
        outcome.resourceName || null,
        new Date().toISOString()
      )
      .run();
  if (outcome.error) throw new AdsChangeError(outcome.error, 502, "AD_REJECTED");
  return { status: "published_paused", draft, resourceName: outcome.resourceName };
}
