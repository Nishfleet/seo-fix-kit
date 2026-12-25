import { decodeCsvBytes, parseDelimited } from "../../shared/competitor-playbook.js";
import { jobScope, paidDataCovers } from "./spend-budget.js";
import { auditGoogleAdsAccount } from "../../shared/google-ads-audit.js";
import { hostKey } from "../../shared/search-data.js";
import { cleanText } from "../../shared/text.js";
import { openSecret, sealingConfigured, sealSecret } from "./google.js";
import { safeHostname } from "./text.js";
import { fetchPublicOnce, safeFetch } from "../../shared/url-safety.js";

/** @typedef {(input: string, init?: RequestInit) => Promise<Response>} AdsFetcher */
/** @typedef {{ customerId?: string, accountId?: string, method?: string }} RequestScope */
/** @typedef {{ request: (url: string, body: unknown, scope?: RequestScope) => Promise<any>, download: (url: string) => Promise<Uint8Array> }} MicrosoftClient The calls the Microsoft Advertising API answers, with its JSON as sent */
/** @typedef {Record<string, string>} ReportRow A report CSV row by column name */
/** @typedef {{ customerId: string, accountId: string }} AccountScope */
/** @typedef {{ owner_email: string, microsoft_email: string | null, refresh_token_enc: string, status: string, last_error: string | null, created_at: string, updated_at: string, last_used_at: string | null }} MicrosoftConnectionRow A microsoft_ads_connections row */

export const MICROSOFT_ADS_SCOPE = "openid offline_access https://ads.microsoft.com/msads.manage";
export const MICROSOFT_CALLBACK_PATH = "/api/microsoft-ads/callback";
export const MICROSOFT_STATE_COOKIE = "sfk_msads_state";
const AUTHORIZE_URL = "https://login.microsoftonline.com/common/oauth2/v2.0/authorize";
const TOKEN_URL = "https://login.microsoftonline.com/common/oauth2/v2.0/token";
const API = {
  customer: "https://clientcenter.api.bingads.microsoft.com/CustomerManagement/v13",
  campaign: "https://campaign.api.bingads.microsoft.com/CampaignManagement/v13",
  reporting: "https://reporting.api.bingads.microsoft.com/Reporting/v13"
};
const TIMEOUT_MS = 30_000;
const MAX_ACCOUNTS = 10;
const MAX_ROWS = 20_000;
const MAX_REPORT_BYTES = 30 * 1024 * 1024;
const POLL_ATTEMPTS = 20;
const POLL_DELAY_MS = 3000;

export class MicrosoftAdsError extends Error {
  /** @param {string} message @param {number} [status] @param {string} [code] */
  constructor(message, status = 0, code = "") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** @param {Env} env */
export function microsoftAdsConfigured(env) {
  return Boolean(
    env?.MICROSOFT_ADS_CLIENT_ID &&
    env?.MICROSOFT_ADS_CLIENT_SECRET &&
    env?.MICROSOFT_ADS_DEVELOPER_TOKEN &&
    sealingConfigured(env)
  );
}

/** @param {unknown} value */
const digits = (value) => String(value || "").replace(/\D/g, "");
/** @param {unknown} ownerEmail */
export const tokenContext = (ownerEmail) => `microsoft-ads-refresh-token:${String(ownerEmail).toLowerCase()}`;
export const microsoftStateContext = () => "microsoft-ads-oauth-state";

/** @param {Env} env @param {{ redirectUri: string, state: string, challenge: string, loginHint?: string }} request */
export function microsoftAuthorizationUrl(env, { redirectUri, state, challenge, loginHint = "" }) {
  const url = new URL(AUTHORIZE_URL);
  url.search = new URLSearchParams({
    client_id: String(env.MICROSOFT_ADS_CLIENT_ID || ""),
    response_type: "code",
    redirect_uri: redirectUri,
    response_mode: "query",
    scope: MICROSOFT_ADS_SCOPE,
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    prompt: "select_account",
    ...(loginHint ? { login_hint: loginHint } : {})
  }).toString();
  return url.toString();
}

/** @param {Env} env @param {Record<string, string>} params @param {AdsFetcher} fetcher @returns {Promise<any>} Microsoft's token answer */
async function tokenRequest(env, params, fetcher) {
  /** @type {Response} */
  let response;
  try {
    response = await fetcher(TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: String(env.MICROSOFT_ADS_CLIENT_ID || ""),
        client_secret: String(env.MICROSOFT_ADS_CLIENT_SECRET || ""),
        scope: MICROSOFT_ADS_SCOPE,
        ...params
      }).toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
  } catch {
    throw new MicrosoftAdsError("Microsoft sign-in did not answer. Try again.");
  }
  /** @type {any} */
  const payload = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new MicrosoftAdsError(
      cleanText(payload.error_description || payload.error || `Microsoft answered ${response.status}.`, 240),
      response.status,
      String(payload.error || "")
    );
  return payload;
}

/** @param {unknown} idToken */
function emailFromIdToken(idToken) {
  try {
    const part = String(idToken || "").split(".")[1] || "";
    const claims = JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/")));
    return cleanText(claims.email || claims.preferred_username || "", 200);
  } catch {
    return "";
  }
}

/** @param {Env} env @param {{ code: string, verifier: string, redirectUri: string }} grant @param {AdsFetcher} [fetcher] */
export async function exchangeMicrosoftCode(env, { code, verifier, redirectUri }, fetcher = safeFetch) {
  const payload = await tokenRequest(
    env,
    { grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: redirectUri },
    fetcher
  );
  return { refreshToken: String(payload.refresh_token || ""), email: emailFromIdToken(payload.id_token) };
}

/** @param {Env} env @param {string} ownerEmail @returns {Promise<MicrosoftConnectionRow | null>} */
export async function loadMicrosoftConnection(env, ownerEmail) {
  return env.WAITLIST_DB.prepare(`SELECT * FROM microsoft_ads_connections WHERE owner_email = ? LIMIT 1`)
    .bind(ownerEmail)
    .first();
}

/** @param {Env} env @param {string} ownerEmail @param {{ refreshToken: string, email?: string }} connection */
export async function saveMicrosoftConnection(env, ownerEmail, { refreshToken, email = "" }) {
  const now = new Date().toISOString();
  const sealed = await sealSecret(env, refreshToken, tokenContext(ownerEmail));
  await env.WAITLIST_DB.prepare(
    `INSERT INTO microsoft_ads_connections (owner_email, microsoft_email, refresh_token_enc, status, last_error,
      created_at, updated_at) VALUES (?, ?, ?, 'active', NULL, ?, ?) ON CONFLICT(owner_email) DO UPDATE SET
      microsoft_email = excluded.microsoft_email, refresh_token_enc = excluded.refresh_token_enc, status = 'active',
      last_error = NULL, updated_at = excluded.updated_at`
  )
    .bind(ownerEmail, email, sealed, now, now)
    .run();
}

/** @param {Env} env @param {string} ownerEmail */
export async function deleteMicrosoftConnection(env, ownerEmail) {
  await env.WAITLIST_DB.prepare(`DELETE FROM microsoft_ads_connections WHERE owner_email = ?`).bind(ownerEmail).run();
}

/** @param {Env} env @param {{ owner_email: string, refresh_token_enc: string }} connection @param {AdsFetcher} [fetcher] */
export async function microsoftAccessToken(env, connection, fetcher = safeFetch) {
  const refreshToken = await openSecret(env, connection.refresh_token_enc, tokenContext(connection.owner_email));
  let reason = "The saved Microsoft sign-in can no longer be read. Reconnect Microsoft Advertising.";
  if (refreshToken) {
    try {
      const payload = await tokenRequest(env, { grant_type: "refresh_token", refresh_token: refreshToken }, fetcher);
      const now = new Date().toISOString();
      const rotated = payload.refresh_token && payload.refresh_token !== refreshToken;
      const sealed = rotated
        ? await sealSecret(env, payload.refresh_token, tokenContext(connection.owner_email))
        : null;
      await env.WAITLIST_DB.prepare(
        `UPDATE microsoft_ads_connections SET last_used_at = ?, refresh_token_enc = COALESCE(?, refresh_token_enc)
          WHERE owner_email = ?`
      )
        .bind(now, sealed, connection.owner_email)
        .run();
      return String(payload.access_token || "");
    } catch (error) {
      if (!(error instanceof MicrosoftAdsError && /invalid_grant|interaction_required/.test(error.code))) throw error;
      reason = "Microsoft access was revoked or expired. Reconnect Microsoft Advertising.";
    }
  }
  await env.WAITLIST_DB.prepare(
    `UPDATE microsoft_ads_connections SET status = 'needs_reconnect', last_error = ?, updated_at = ? WHERE owner_email = ?`
  )
    .bind(reason, new Date().toISOString(), connection.owner_email)
    .run();
  throw new MicrosoftAdsError(reason, 401, "needs_reconnect");
}

/** @param {any} payload Microsoft's JSON error answer */
function apiErrorMessage(payload) {
  const first =
    payload?.OperationErrors?.[0] ||
    payload?.BatchErrors?.[0] ||
    payload?.Errors?.[0] ||
    payload?.NestedPartialErrors?.[0] ||
    payload;
  return cleanText(first?.Message || first?.message || first?.ErrorCode || "", 200);
}

/** @param {Env} env @param {string} accessToken @param {AdsFetcher} [fetcher] @returns {MicrosoftClient} */
export function microsoftClient(env, accessToken, fetcher = safeFetch) {
  /** @type {MicrosoftClient["request"]} */
  const request = async (url, body, { customerId = "", accountId = "", method = "POST" } = {}) => {
    /** @type {Response} */
    let response;
    try {
      response = await fetcher(url, {
        method,
        headers: {
          authorization: `Bearer ${accessToken}`,
          developertoken: String(env.MICROSOFT_ADS_DEVELOPER_TOKEN || ""),
          ...(customerId ? { customerid: digits(customerId) } : {}),
          ...(accountId ? { customeraccountid: digits(accountId) } : {}),
          "content-type": "application/json"
        },
        body: JSON.stringify(body || {}),
        signal: AbortSignal.timeout(TIMEOUT_MS)
      });
    } catch (error) {
      throw new MicrosoftAdsError(
        /** @type {Error | undefined} */ (error)?.name === "TimeoutError"
          ? "Microsoft Advertising did not answer in time."
          : "Microsoft Advertising could not be reached."
      );
    }
    /** @type {any} */
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload) {
      const detail = apiErrorMessage(payload);
      throw new MicrosoftAdsError(
        `Microsoft Advertising answered ${response.status}${detail ? `: ${detail}` : ""}.`,
        response.status
      );
    }
    return payload;
  };
  /** @param {string} url */
  const download = async (url) => {
    /** @type {URL} */
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      throw new MicrosoftAdsError("Microsoft Advertising sent an unreadable report link.");
    }
    if (parsed.protocol !== "https:")
      throw new MicrosoftAdsError("Microsoft Advertising sent an insecure report link.");
    /** @type {Response} */
    let response;
    try {
      response = await fetchPublicOnce(parsed.href, { signal: AbortSignal.timeout(TIMEOUT_MS) }, { fetcher });
    } catch {
      throw new MicrosoftAdsError("The Microsoft Advertising report could not be downloaded.");
    }
    if (!response.ok) throw new MicrosoftAdsError(`The report download answered ${response.status}.`, response.status);
    const length = Number(response.headers.get("content-length") || 0);
    if (length > MAX_REPORT_BYTES) throw new MicrosoftAdsError("The Microsoft Advertising report is too large.");
    return new Uint8Array(await response.arrayBuffer());
  };
  return { request, download };
}

/** @param {Uint8Array} bytes @param {number} [maxBytes] */
export async function unzipFirstFile(bytes, maxBytes = MAX_REPORT_BYTES) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let index = bytes.length - 22; index >= Math.max(0, bytes.length - 65_557); index -= 1) {
    if (view.getUint32(index, true) === 0x06054b50) {
      eocd = index;
      break;
    }
  }
  if (eocd < 0) throw new MicrosoftAdsError("The Microsoft Advertising report is not a zip file.");
  const central = view.getUint32(eocd + 16, true);
  if (central + 46 > bytes.length || view.getUint32(central, true) !== 0x02014b50)
    throw new MicrosoftAdsError("The Microsoft Advertising report zip is damaged.");
  const method = view.getUint16(central + 10, true);
  const compressedSize = view.getUint32(central + 20, true);
  const size = view.getUint32(central + 24, true);
  const local = view.getUint32(central + 42, true);
  if (local + 30 > bytes.length || view.getUint32(local, true) !== 0x04034b50)
    throw new MicrosoftAdsError("The Microsoft Advertising report zip is damaged.");
  const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
  if (size > maxBytes || start + compressedSize > bytes.length)
    throw new MicrosoftAdsError("The Microsoft Advertising report is too large.");
  const data = bytes.subarray(start, start + compressedSize);
  if (method === 0) return data;
  if (method !== 8) throw new MicrosoftAdsError("The Microsoft Advertising report uses an unknown compression.");
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** @param {Uint8Array} bytes @returns {ReportRow[]} */
export function reportRows(bytes) {
  const [header = [], ...rows] = parseDelimited(decodeCsvBytes(bytes), MAX_ROWS + 1);
  return rows.map((row) => Object.fromEntries(header.map((name, index) => [name, row[index] ?? ""])));
}

/** @type {Readonly<Record<string, { Type: string, Columns: string[] }>>} */
export const REPORTS = Object.freeze({
  campaigns: {
    Type: "CampaignPerformanceReportRequest",
    Columns: [
      "AccountId",
      "AccountName",
      "CurrencyCode",
      "CampaignId",
      "CampaignName",
      "CampaignStatus",
      "Spend",
      "Clicks",
      "Impressions",
      "Conversions",
      "Revenue",
      "ImpressionLostToBudgetPercent",
      "ImpressionLostToRankAggPercent"
    ]
  },
  searchTerms: {
    Type: "SearchQueryPerformanceReportRequest",
    Columns: [
      "AccountId",
      "CampaignId",
      "CampaignName",
      "AdGroupName",
      "SearchQuery",
      "DestinationUrl",
      "Spend",
      "Clicks",
      "Impressions",
      "Conversions",
      "Revenue"
    ]
  },
  keywords: {
    Type: "KeywordPerformanceReportRequest",
    Columns: [
      "AccountId",
      "CampaignId",
      "CampaignName",
      "AdGroupId",
      "AdGroupName",
      "KeywordId",
      "Keyword",
      "BidMatchType",
      "BidStrategyType",
      "QualityScore",
      "ExpectedCtr",
      "AdRelevance",
      "LandingPageExperience",
      "FinalUrl",
      "Spend",
      "Clicks",
      "Conversions"
    ]
  }
});

/** @param {string} kind @param {unknown[]} accountIds */
export function reportRequest(kind, accountIds) {
  return {
    ReportRequest: {
      ...REPORTS[kind],
      ExcludeColumnHeaders: false,
      ExcludeReportFooter: true,
      ExcludeReportHeader: true,
      Format: "Csv",
      FormatVersion: "2.0",
      ReportName: `SEO Fix Kit ${kind}`,
      ReturnOnlyCompleteData: false,
      Aggregation: "Summary",
      Scope: { AccountIds: accountIds.map(String) },
      Time: { PredefinedTime: "Last30Days" }
    }
  };
}

/** @param {MicrosoftClient} client @param {string} kind @param {{ customerId: string, accountIds: string[] }} scope @param {{ wait?: (ms: number) => Promise<unknown> }} [options] @returns {Promise<ReportRow[]>} */
export async function runReport(client, kind, { customerId, accountIds }, { wait = defaultWait } = {}) {
  const headers = { customerId, accountId: accountIds[0] };
  const submitted = await client.request(
    `${API.reporting}/GenerateReport/Submit`,
    reportRequest(kind, accountIds),
    headers
  );
  const id = String(submitted.ReportRequestId || "");
  if (!id) throw new MicrosoftAdsError("Microsoft Advertising did not start the report.");
  for (let attempt = 0; attempt < POLL_ATTEMPTS; attempt += 1) {
    const polled = await client.request(`${API.reporting}/GenerateReport/Poll`, { ReportRequestId: id }, headers);
    const status = polled.ReportRequestStatus?.Status;
    if (status === "Success") {
      const url = polled.ReportRequestStatus?.ReportDownloadUrl;
      return url ? reportRows(await unzipFirstFile(await client.download(url))) : [];
    }
    if (status === "Error") throw new MicrosoftAdsError("Microsoft Advertising could not build the report.");
    await wait(POLL_DELAY_MS);
  }
  throw new MicrosoftAdsError("The Microsoft Advertising report took too long.");
}

/** @param {number} ms */
const defaultWait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** @param {MicrosoftClient} client */
export async function microsoftAccounts(client) {
  const user = await client.request(`${API.customer}/User/Query`, {});
  /** @type {{ id: string, customerId: string, name: string }[]} */
  const accounts = [];
  for (const role of user.CustomerRoles || []) {
    const customerId = digits(role.CustomerId);
    if (!customerId) continue;
    const info = await client
      .request(
        `${API.customer}/AccountsInfo/Query`,
        { CustomerId: customerId, OnlyParentAccounts: false },
        { customerId }
      )
      .catch(() => ({ AccountsInfo: [] }));
    const allowed = new Set((role.AccountIds || []).map(digits));
    for (const account of info.AccountsInfo || []) {
      const id = digits(account.Id);
      if (!id || (allowed.size && !allowed.has(id))) continue;
      if (!["Active", "Pending"].includes(account.AccountLifeCycleStatus)) continue;
      accounts.push({ id, customerId, name: cleanText(account.Name || id, 120) });
      if (accounts.length >= MAX_ACCOUNTS) return accounts;
    }
  }
  return accounts;
}

/** @param {unknown} value */
const number = (value) => {
  const parsed = Number(String(value ?? "").replace(/[%,\s]/g, ""));
  return Number.isFinite(parsed) ? parsed : 0;
};
/** @param {unknown} value */
const percent = (value) => number(value) / 100;
/** @type {Record<number, string>} */
const QUALITY_PARTS = { 1: "BELOW_AVERAGE", 2: "AVERAGE", 3: "ABOVE_AVERAGE" };
/** @type {Record<string, string>} */
const BIDDING = {
  ManualCpc: "MANUAL_CPC",
  EnhancedCpc: "ENHANCED_CPC",
  ManualCpm: "MANUAL_CPM",
  ManualCpv: "MANUAL_CPV"
};

/** @param {ReportRow[]} rows @param {string} field @param {unknown} host */
export function hostHits(rows, field, host) {
  const want = hostKey(host);
  /** @type {Map<string, number>} */
  const hits = new Map();
  /** @param {string} url */
  const sameHost = (url) => {
    try {
      return hostKey(new URL(url).hostname) === want;
    } catch {
      return false;
    }
  };
  for (const row of rows) {
    if (sameHost(row[field])) hits.set(String(row.AccountId), (hits.get(String(row.AccountId)) || 0) + 1);
  }
  return hits;
}

/** @param {{ accountId: string, campaigns?: ReportRow[], searchTerms?: ReportRow[], keywords?: ReportRow[] }} reports */
export function parseMicrosoftReports({ accountId, campaigns = [], searchTerms = [], keywords = [] }) {
  /** @param {ReportRow[]} rows */
  const mine = (rows) => rows.filter((row) => String(row.AccountId) === String(accountId));
  const campaignRows = mine(campaigns);
  /** @type {Partial<ReportRow>} */
  const first = campaignRows[0] || {};
  return {
    /** @type {{ id: string, name: string, currency: string, customerId?: string }} */
    account: {
      id: String(accountId),
      name: cleanText(first.AccountName || String(accountId), 120),
      currency: String(first.CurrencyCode || "USD").toUpperCase()
    },
    campaigns: campaignRows
      .filter((row) => !/deleted|paused/i.test(row.CampaignStatus || ""))
      .map((row) => ({
        id: digits(row.CampaignId),
        name: String(row.CampaignName || ""),
        bidding: "",
        cost: number(row.Spend),
        conversions: number(row.Conversions),
        value: number(row.Revenue),
        budgetLost: percent(row.ImpressionLostToBudgetPercent),
        rankLost: percent(row.ImpressionLostToRankAggPercent)
      })),
    searchTerms: mine(searchTerms)
      .filter((row) => number(row.Spend) > 0)
      .map((row) => ({
        term: String(row.SearchQuery || ""),
        status: "",
        campaign: String(row.CampaignName || ""),
        campaignId: digits(row.CampaignId),
        adGroup: String(row.AdGroupName || ""),
        cost: number(row.Spend),
        clicks: number(row.Clicks),
        impressions: number(row.Impressions),
        conversions: number(row.Conversions),
        value: number(row.Revenue)
      })),
    keywords: mine(keywords).map((row) => ({
      text: String(row.Keyword || ""),
      adGroupId: digits(row.AdGroupId),
      criterionId: digits(row.KeywordId),
      campaignId: digits(row.CampaignId),
      finalUrl: String(row.FinalUrl || ""),
      matchType: String(row.BidMatchType || "").toUpperCase(),
      qualityScore: number(row.QualityScore),
      creative: QUALITY_PARTS[number(row.AdRelevance)] || "",
      landingPage: QUALITY_PARTS[number(row.LandingPageExperience)] || "",
      expectedCtr: QUALITY_PARTS[number(row.ExpectedCtr)] || "",
      campaign: String(row.CampaignName || ""),
      adGroup: String(row.AdGroupName || ""),
      bidding: BIDDING[row.BidStrategyType] || String(row.BidStrategyType || "").toUpperCase(),
      cost: number(row.Spend),
      clicks: number(row.Clicks),
      conversions: number(row.Conversions)
    })),
    ads: mine(keywords)
      .filter((row) => row.FinalUrl)
      .map((row) => ({
        type: "",
        finalUrls: [row.FinalUrl],
        adGroup: row.AdGroupName,
        adGroupId: digits(row.AdGroupId)
      })),
    conversionActions: undefined
  };
}

/** @param {Env} env @param {{ owner_email?: unknown, access_mode?: unknown, target_url?: string }} job
 * @param {{ keywordRows?: { query?: string, position?: unknown, clicks?: unknown }[] | null, fetcher?: AdsFetcher, wait?: (ms: number) => Promise<unknown> }} [options] */
export async function microsoftAdsAccountForAudit(env, job, { keywordRows = [], fetcher = safeFetch, wait } = {}) {
  const ownerEmail = String(job?.owner_email || "");
  if (!microsoftAdsConfigured(env) || !ownerEmail) return null;
  const connection = await loadMicrosoftConnection(env, ownerEmail);
  if (!connection || connection.status !== "active") return null;
  if (
    !(await paidDataCovers(
      env,
      ownerEmail,
      { accessMode: /** @type {string | undefined} */ (job.access_mode) },
      jobScope(job)
    ))
  )
    return null;
  const host = safeHostname(job.target_url);
  try {
    const client = microsoftClient(env, await microsoftAccessToken(env, connection, fetcher), fetcher);
    const accounts = await microsoftAccounts(client);
    if (!accounts.length)
      return {
        status: "skipped",
        warnings: ["Your Microsoft account has no Microsoft Advertising account we can read."]
      };
    /** @type {Map<string, string[]>} */
    const byCustomer = new Map();
    for (const account of accounts)
      byCustomer.set(account.customerId, [...(byCustomer.get(account.customerId) || []), account.id]);
    /** @type {{ campaigns: ReportRow[], searchTerms: ReportRow[], keywords: ReportRow[] }} */
    const reports = { campaigns: [], searchTerms: [], keywords: [] };
    for (const [customerId, accountIds] of byCustomer) {
      const scope = { customerId, accountIds };
      const [campaigns, searchTerms, keywords] = await Promise.all(
        ["campaigns", "searchTerms", "keywords"].map((kind) => runReport(client, kind, scope, { wait }))
      );
      reports.campaigns.push(...campaigns);
      reports.searchTerms.push(...searchTerms);
      reports.keywords.push(...keywords);
    }
    const hits = hostHits(reports.keywords, "FinalUrl", host);
    for (const [id, count] of hostHits(reports.searchTerms, "DestinationUrl", host))
      hits.set(id, (hits.get(id) || 0) + count);
    const best = [...hits].sort((a, b) => b[1] - a[1])[0];
    if (!best)
      return {
        status: "skipped",
        warnings: [`None of your ${accounts.length} Microsoft Advertising accounts sends ads to ${host}.`]
      };
    const picked = accounts.find((account) => account.id === best[0]);
    const data = parseMicrosoftReports({ accountId: best[0], ...reports });
    const budgets = await microsoftBudgets(client, { customerId: picked?.customerId || "", accountId: best[0] });
    data.campaigns = data.campaigns.map((row) => ({ ...row, ...(budgets.get(row.id) || {}) }));
    data.account = { ...data.account, name: picked?.name || data.account.name, customerId: picked?.customerId || "" };
    return auditGoogleAdsAccount(data, { host, keywordRows, platform: "microsoft" });
  } catch (error) {
    return {
      status: "skipped",
      warnings: [
        `Microsoft Advertising could not be read: ${cleanText(/** @type {Error | undefined} */ (error)?.message || "error", 200)}`
      ]
    };
  }
}

/** @param {MicrosoftClient} client @param {AccountScope} scope @returns {Promise<Map<string, { budget: number, budgetId: string, sharedBudget: boolean }>>} */
export async function microsoftBudgets(client, { customerId, accountId }) {
  const payload = await client
    .request(
      `${API.campaign}/Campaigns/QueryByAccountId`,
      { AccountId: String(accountId), CampaignType: "Search" },
      { customerId, accountId }
    )
    .catch(() => ({ Campaigns: [] }));
  return new Map(
    (payload.Campaigns || []).map((/** @type {any} */ campaign) => [
      digits(campaign.Id),
      {
        budget: number(campaign.DailyBudget),
        budgetId: digits(campaign.BudgetId),
        sharedBudget: Boolean(digits(campaign.BudgetId))
      }
    ])
  );
}

/** @param {MicrosoftClient} client @param {AccountScope} scope @param {{ campaignId: unknown, keyword: unknown, matchType?: string }[]} items */
export async function addMicrosoftNegatives(client, { customerId, accountId }, items) {
  const payload = await client.request(
    `${API.campaign}/EntityNegativeKeywords`,
    {
      EntityNegativeKeywords: items.map((item) => ({
        EntityId: String(item.campaignId),
        EntityType: "Campaign",
        NegativeKeywords: [
          { Text: String(item.keyword).slice(0, 100), MatchType: item.matchType === "EXACT" ? "Exact" : "Phrase" }
        ]
      }))
    },
    { customerId, accountId }
  );
  /** @type {Map<number, string>} */
  const failed = new Map();
  for (const error of payload.NestedPartialErrors || []) {
    const index = Number(error?.Index);
    if (!Number.isInteger(index)) continue;
    const inner = error.BatchErrors?.[0];
    failed.set(
      index,
      cleanText(
        inner?.Message || error.Message || inner?.ErrorCode || "Microsoft Advertising refused this change.",
        200
      )
    );
  }
  return items.map((_, index) => ({
    error: failed.get(index) || "",
    resourceName: failed.has(index) ? "" : String(payload.NegativeKeywordIds?.[index]?.Ids?.[0] || "")
  }));
}

/** @param {any} payload Microsoft's JSON answer @param {string} fallback */
const partialErrors = (payload, fallback) => {
  /** @type {Map<number, string>} */
  const failed = new Map();
  for (const error of payload?.PartialErrors || []) {
    const index = Number(error?.Index);
    if (Number.isInteger(index)) failed.set(index, cleanText(error.Message || error.ErrorCode || fallback, 200));
  }
  return failed;
};

/** @param {MicrosoftClient} client @param {AccountScope} scope @param {{ adGroupId: unknown, criterionId: unknown }[]} items */
export async function pauseMicrosoftKeywords(client, { customerId, accountId }, items) {
  /** @type {{ error: string, resourceName: string }[]} */
  const results = new Array(items.length);
  /** @type {Map<unknown, { adGroupId: unknown, criterionId: unknown, index: number }[]>} */
  const byGroup = new Map();
  items.forEach((item, index) =>
    byGroup.set(item.adGroupId, [...(byGroup.get(item.adGroupId) || []), { ...item, index }])
  );
  for (const [adGroupId, group] of byGroup) {
    const payload = await client.request(
      `${API.campaign}/Keywords`,
      {
        AdGroupId: String(adGroupId),
        Keywords: group.map((item) => ({ Id: String(item.criterionId), Status: "Paused" }))
      },
      { customerId, accountId, method: "PUT" }
    );
    const failed = partialErrors(payload, "Microsoft Advertising refused this change.");
    group.forEach((item, position) => {
      results[item.index] = {
        error: failed.get(position) || "",
        resourceName: failed.has(position) ? "" : `keyword:${item.criterionId}`
      };
    });
  }
  return results;
}

/** @param {MicrosoftClient} client @param {AccountScope} scope @param {{ campaignId: unknown, amount: unknown }[]} items */
export async function setMicrosoftBudgets(client, { customerId, accountId }, items) {
  const payload = await client.request(
    `${API.campaign}/Campaigns`,
    {
      AccountId: String(accountId),
      Campaigns: items.map((item) => ({ Id: String(item.campaignId), DailyBudget: item.amount }))
    },
    { customerId, accountId, method: "PUT" }
  );
  const failed = partialErrors(payload, "Microsoft Advertising refused this change.");
  return items.map((item, index) => ({
    error: failed.get(index) || "",
    resourceName: failed.has(index) ? "" : `campaign:${item.campaignId}`
  }));
}

/** @param {MicrosoftClient} client @param {AccountScope} scope @param {{ adGroupId: unknown, finalUrl: string, headlines: string[], descriptions: string[], path1?: string, path2?: string }} ad */
export async function addMicrosoftAd(client, { customerId, accountId }, ad) {
  /** @param {string} value */
  const text = (value) => ({ Asset: { Type: "TextAsset", Text: value } });
  const payload = await client.request(
    `${API.campaign}/Ads`,
    {
      AdGroupId: String(ad.adGroupId),
      Ads: [
        {
          Type: "ResponsiveSearch",
          Status: "Paused",
          FinalUrls: [ad.finalUrl],
          Headlines: ad.headlines.map(text),
          Descriptions: ad.descriptions.map(text),
          ...(ad.path1 ? { Path1: ad.path1 } : {}),
          ...(ad.path2 ? { Path2: ad.path2 } : {})
        }
      ]
    },
    { customerId, accountId }
  );
  const failed = partialErrors(payload, "Microsoft Advertising refused this ad.");
  return { error: failed.get(0) || "", resourceName: failed.has(0) ? "" : String(payload.AdIds?.[0] || "") };
}
