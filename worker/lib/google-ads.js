import { auditGoogleAdsAccount, microsToMoney } from "../../shared/google-ads-audit.js";
import { jobScope, paidDataCovers } from "./spend-budget.js";
import { hostKey } from "../../shared/search-data.js";
import { cleanText } from "../../shared/text.js";
import { accessTokenFor, googleConfigured, grantedScopes, loadGoogleConnection } from "./google.js";
import { safeHostname } from "./text.js";
import { safeFetch } from "../../shared/url-safety.js";

const DEFAULT_VERSION = "v26";
const TIMEOUT_MS = 30_000;
const MAX_ACCOUNTS = 10;
const ROW_LIMIT = 2000;

/** @typedef {(input: string, init?: RequestInit) => Promise<Response>} AdsFetcher */
/** @typedef {{ body?: unknown, loginCustomerId?: string }} AdsRequestOptions */
/** @typedef {any} GoogleAdsRow A Google Ads search row, as Google sends it (vendor JSON) */
/** @typedef {{ request: (path: string, options?: AdsRequestOptions) => Promise<any>, listAccessible: () => Promise<string[]>, search: (customerId: unknown, query: string, loginCustomerId?: string) => Promise<GoogleAdsRow[]> }} GoogleAdsClient The Google Ads REST calls; answers are Google's JSON as sent */
/** @typedef {{ id: string, name: string, currency: string, loginCustomerId: string }} AdsAccountRef */
/** @typedef {{ id: string, loginCustomerId: string, name: string, currency: string }} AdsAccountInfo */
/** @typedef {{ account?: AdsAccountInfo | null, ads?: GoogleAdsRow[], campaigns?: GoogleAdsRow[], searchTerms?: GoogleAdsRow[], keywordMetrics?: GoogleAdsRow[], keywords?: GoogleAdsRow[], conversionActions?: GoogleAdsRow[], conversionCounts?: GoogleAdsRow[] | null }} RawAccountData */

export class GoogleAdsError extends Error {
  /** @param {string} message @param {number} [status] */
  constructor(message, status = 0) {
    super(message);
    this.status = status;
  }
}

/** @param {Env} env */
export function googleAdsVersion(env) {
  return /^v\d+$/.test(String(env?.GOOGLE_ADS_API_VERSION || "")) ? env.GOOGLE_ADS_API_VERSION : DEFAULT_VERSION;
}

/** @param {Env} env */
export function adsAccountReady(env) {
  return googleConfigured(env) && String(env?.GOOGLE_ADS_ENABLED || "").toLowerCase() === "true";
}

/** @param {unknown} value */
const digits = (value) => String(value || "").replace(/\D/g, "");

/** @param {Env} env @param {string} accessToken @param {AdsFetcher} [fetcher] @returns {GoogleAdsClient} */
export function adsClient(env, accessToken, fetcher = safeFetch) {
  const base = `https://googleads.googleapis.com/${googleAdsVersion(env)}`;
  /** @param {string} path @param {AdsRequestOptions} [options] @returns {Promise<any>} Google's JSON answer */
  const request = async (path, { body, loginCustomerId = "" } = {}) => {
    let response;
    try {
      response = await fetcher(`${base}/${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          authorization: `Bearer ${accessToken}`,
          ...(loginCustomerId ? { "login-customer-id": digits(loginCustomerId) } : {}),
          ...(body === undefined ? {} : { "content-type": "application/json" })
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(TIMEOUT_MS)
      });
    } catch (error) {
      throw new GoogleAdsError(
        /** @type {{ name?: unknown } | null} */ (error)?.name === "TimeoutError"
          ? "Google Ads did not answer in time."
          : "Google Ads could not be reached."
      );
    }
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload) {
      const detail = cleanText(
        payload?.error?.details?.[0]?.errors?.[0]?.message || payload?.error?.message || "",
        200
      );
      throw new GoogleAdsError(
        `Google Ads answered ${response.status}${detail ? `: ${detail}` : ""}.`,
        response.status
      );
    }
    return payload;
  };
  return {
    request,
    listAccessible: () => request("customers:listAccessibleCustomers").then((payload) => payload.resourceNames || []),
    search: async (customerId, query, loginCustomerId = "") => {
      const rows = [];
      let pageToken = "";
      do {
        const payload = await request(`customers/${digits(customerId)}/googleAds:search`, {
          body: { query, ...(pageToken ? { pageToken } : {}) },
          loginCustomerId
        });
        rows.push(...(payload.results || []));
        pageToken = payload.nextPageToken || "";
      } while (pageToken && rows.length < ROW_LIMIT);
      return rows.slice(0, ROW_LIMIT);
    }
  };
}

const LAST_30 = "segments.date DURING LAST_30_DAYS";

export const ADS_QUERIES = Object.freeze({
  customer:
    "SELECT customer.id, customer.descriptive_name, customer.currency_code, customer.manager, customer.test_account FROM customer",
  clients:
    "SELECT customer_client.id, customer_client.descriptive_name, customer_client.manager, customer_client.status FROM customer_client WHERE customer_client.level = 1",
  ads: "SELECT ad_group_ad.ad.id, ad_group_ad.ad.type, ad_group_ad.ad.final_urls, ad_group_ad.ad_strength, ad_group_ad.policy_summary.approval_status, ad_group.id, ad_group.name, campaign.name FROM ad_group_ad WHERE ad_group_ad.status = 'ENABLED' AND campaign.status = 'ENABLED' AND ad_group.status = 'ENABLED'",
  campaigns: `SELECT campaign.id, campaign.name, campaign.advertising_channel_type, campaign.bidding_strategy_type, campaign_budget.resource_name, campaign_budget.amount_micros, campaign_budget.explicitly_shared, metrics.cost_micros, metrics.conversions, metrics.conversions_value, metrics.search_budget_lost_impression_share, metrics.search_rank_lost_impression_share FROM campaign WHERE campaign.status = 'ENABLED' AND ${LAST_30}`,
  searchTerms: `SELECT search_term_view.search_term, search_term_view.status, campaign.id, campaign.name, ad_group.name, metrics.cost_micros, metrics.clicks, metrics.impressions, metrics.conversions, metrics.conversions_value FROM search_term_view WHERE ${LAST_30} AND metrics.cost_micros > 0 ORDER BY metrics.cost_micros DESC`,
  keywordMetrics: `SELECT ad_group.id, ad_group_criterion.criterion_id, metrics.cost_micros, metrics.clicks, metrics.impressions, metrics.conversions FROM keyword_view WHERE ${LAST_30} AND metrics.impressions > 0`,
  keywords:
    "SELECT ad_group.id, ad_group.name, ad_group_criterion.criterion_id, ad_group_criterion.keyword.text, ad_group_criterion.keyword.match_type, ad_group_criterion.quality_info.quality_score, ad_group_criterion.quality_info.creative_quality_score, ad_group_criterion.quality_info.post_click_quality_score, ad_group_criterion.quality_info.search_predicted_ctr, ad_group_criterion.final_urls, campaign.id, campaign.name, campaign.bidding_strategy_type FROM ad_group_criterion WHERE ad_group_criterion.type = 'KEYWORD' AND ad_group_criterion.negative = FALSE AND ad_group_criterion.status = 'ENABLED' AND ad_group.status = 'ENABLED' AND campaign.status = 'ENABLED'",
  conversionActions:
    "SELECT conversion_action.id, conversion_action.name, conversion_action.status, conversion_action.category, conversion_action.primary_for_goal FROM conversion_action",
  conversionCounts: `SELECT segments.conversion_action, metrics.all_conversions FROM customer WHERE ${LAST_30}`
});

/** @param {RawAccountData} [raw] */
export function parseAccountData(raw = {}) {
  const keywordMetrics = new Map(
    (raw.keywordMetrics || []).map((row) => [
      `${row.adGroup?.id}:${row.adGroupCriterion?.criterionId}`,
      row.metrics || {}
    ])
  );
  const countsKnown = Array.isArray(raw.conversionCounts);
  const conversionCounts = new Map();
  for (const row of raw.conversionCounts || []) {
    const id = String(row.segments?.conversionAction || "")
      .split("/")
      .pop();
    conversionCounts.set(id, (conversionCounts.get(id) || 0) + (Number(row.metrics?.allConversions) || 0));
  }
  return {
    account: raw.account || null,
    campaigns: (raw.campaigns || []).map((row) => ({
      id: String(row.campaign?.id || ""),
      name: String(row.campaign?.name || ""),
      channel: row.campaign?.advertisingChannelType || "",
      bidding: row.campaign?.biddingStrategyType || "",
      budget: microsToMoney(row.campaignBudget?.amountMicros),
      budgetId: String(row.campaignBudget?.resourceName || ""),
      sharedBudget: Boolean(row.campaignBudget?.explicitlyShared),
      cost: microsToMoney(row.metrics?.costMicros),
      conversions: Number(row.metrics?.conversions) || 0,
      value: Number(row.metrics?.conversionsValue) || 0,
      budgetLost: Number(row.metrics?.searchBudgetLostImpressionShare) || 0,
      rankLost: Number(row.metrics?.searchRankLostImpressionShare) || 0
    })),
    searchTerms: (raw.searchTerms || []).map((row) => ({
      term: String(row.searchTermView?.searchTerm || ""),
      status: row.searchTermView?.status || "",
      campaign: String(row.campaign?.name || ""),
      campaignId: String(row.campaign?.id || ""),
      adGroup: String(row.adGroup?.name || ""),
      cost: microsToMoney(row.metrics?.costMicros),
      clicks: Number(row.metrics?.clicks) || 0,
      impressions: Number(row.metrics?.impressions) || 0,
      conversions: Number(row.metrics?.conversions) || 0,
      value: Number(row.metrics?.conversionsValue) || 0
    })),
    keywords: (raw.keywords || []).map((row) => {
      const metrics = keywordMetrics.get(`${row.adGroup?.id}:${row.adGroupCriterion?.criterionId}`) || {};
      const quality = row.adGroupCriterion?.qualityInfo || {};
      return {
        text: String(row.adGroupCriterion?.keyword?.text || ""),
        adGroupId: String(row.adGroup?.id || ""),
        criterionId: String(row.adGroupCriterion?.criterionId || ""),
        campaignId: String(row.campaign?.id || ""),
        finalUrl: String(row.adGroupCriterion?.finalUrls?.[0] || ""),
        matchType: row.adGroupCriterion?.keyword?.matchType || "",
        qualityScore: Number(quality.qualityScore) || 0,
        creative: quality.creativeQualityScore || "",
        landingPage: quality.postClickQualityScore || "",
        expectedCtr: quality.searchPredictedCtr || "",
        campaign: String(row.campaign?.name || ""),
        adGroup: String(row.adGroup?.name || ""),
        bidding: row.campaign?.biddingStrategyType || "",
        cost: microsToMoney(metrics.costMicros),
        clicks: Number(metrics.clicks) || 0,
        conversions: Number(metrics.conversions) || 0
      };
    }),
    ads: (raw.ads || []).map((row) => ({
      id: String(row.adGroupAd?.ad?.id || ""),
      type: row.adGroupAd?.ad?.type || "",
      finalUrls: row.adGroupAd?.ad?.finalUrls || [],
      strength: row.adGroupAd?.adStrength || "",
      approval: row.adGroupAd?.policySummary?.approvalStatus || "",
      adGroup: String(row.adGroup?.name || ""),
      adGroupId: String(row.adGroup?.id || ""),
      campaign: String(row.campaign?.name || "")
    })),
    conversionActions: (raw.conversionActions || []).map((row) => ({
      name: String(row.conversionAction?.name || ""),
      status: row.conversionAction?.status || "",
      category: row.conversionAction?.category || "",
      primary: Boolean(row.conversionAction?.primaryForGoal),
      conversions: countsKnown ? conversionCounts.get(String(row.conversionAction?.id)) || 0 : null
    }))
  };
}

/** @param {string[]} [urls] @param {string} [host] */
export function matchesHost(urls = [], host = "") {
  const want = hostKey(host);
  return urls.filter((url) => {
    try {
      return hostKey(new URL(url).hostname) === want;
    } catch {
      return false;
    }
  }).length;
}

/** @param {GoogleAdsClient} client */
export async function adsAccounts(client) {
  const names = (await client.listAccessible()).slice(0, MAX_ACCOUNTS);
  /** @type {AdsAccountRef[]} */
  const accounts = [];
  for (const name of names) {
    const id = digits(name);
    const [row] = await client.search(id, ADS_QUERIES.customer).catch(() => []);
    const customer = row?.customer;
    if (!customer || customer.testAccount) continue;
    if (!customer.manager) {
      accounts.push({
        id,
        name: String(customer.descriptiveName || id),
        currency: customer.currencyCode || "USD",
        loginCustomerId: ""
      });
      continue;
    }
    const clients = await client.search(id, ADS_QUERIES.clients).catch(() => []);
    for (const item of clients) {
      const child = item.customerClient;
      if (!child || child.manager || child.status !== "ENABLED") continue;
      accounts.push({
        id: digits(child.id),
        name: String(child.descriptiveName || child.id),
        currency: "",
        loginCustomerId: id
      });
      if (accounts.length >= MAX_ACCOUNTS) break;
    }
    if (accounts.length >= MAX_ACCOUNTS) break;
  }
  return accounts.slice(0, MAX_ACCOUNTS);
}

/** @param {GoogleAdsClient} client @param {AdsAccountRef[]} accounts @param {string} host */
export async function pickAccountForHost(client, accounts, host) {
  /** @type {{ account: AdsAccountRef, hits: number, ads: GoogleAdsRow[] } | null} */
  let best = null;
  for (const account of accounts) {
    const ads = await client.search(account.id, ADS_QUERIES.ads, account.loginCustomerId).catch(() => []);
    const hits = matchesHost(
      ads.flatMap((/** @type {GoogleAdsRow} */ row) => row.adGroupAd?.ad?.finalUrls || []),
      host
    );
    if (hits && (!best || hits > best.hits)) best = { account, hits, ads };
  }
  return best;
}

/** @param {GoogleAdsClient} client @param {AdsAccountRef} account @param {GoogleAdsRow[]} ads */
export async function readAccount(client, account, ads) {
  /** @param {string} query */
  const run = (query) => client.search(account.id, query, account.loginCustomerId);
  const [customer, campaigns, searchTerms, keywordMetrics, keywords, conversionActions, conversionCounts] =
    await Promise.all([
      run(ADS_QUERIES.customer).catch(() => []),
      run(ADS_QUERIES.campaigns),
      run(ADS_QUERIES.searchTerms),
      run(ADS_QUERIES.keywordMetrics),
      run(ADS_QUERIES.keywords),
      run(ADS_QUERIES.conversionActions),
      run(ADS_QUERIES.conversionCounts).catch(() => null)
    ]);
  const info = customer[0]?.customer;
  return parseAccountData({
    account: {
      id: account.id,
      loginCustomerId: account.loginCustomerId || "",
      name: String(info?.descriptiveName || account.name),
      currency: info?.currencyCode || account.currency || "USD"
    },
    ads,
    campaigns,
    searchTerms,
    keywordMetrics,
    keywords,
    conversionActions,
    conversionCounts
  });
}

/** @param {Env} env @param {{ owner_email?: unknown, access_mode?: unknown, target_url?: string }} job
 * @param {{ keywordRows?: { query?: string, position?: unknown, clicks?: unknown }[] | null, fetcher?: AdsFetcher }} [options] */
export async function googleAdsAccountForAudit(env, job, { keywordRows = [], fetcher = safeFetch } = {}) {
  const ownerEmail = String(job?.owner_email || "");
  if (!adsAccountReady(env) || !ownerEmail) return null;
  const connection = await loadGoogleConnection(env, ownerEmail);
  if (!connection || connection.status !== "active" || !grantedScopes(connection.scopes).ads) return null;
  if (!(await paidDataCovers(env, ownerEmail, { accessMode: job.access_mode }, jobScope(job)))) return null;
  const host = safeHostname(job.target_url);
  try {
    const client = adsClient(env, await accessTokenFor(env, connection), fetcher);
    const accounts = await adsAccounts(client);
    if (!accounts.length)
      return { status: "skipped", warnings: ["Your Google account has no Google Ads account we can read."] };
    const picked = await pickAccountForHost(client, accounts, host);
    if (!picked)
      return {
        status: "skipped",
        warnings: [`None of your ${accounts.length} Google Ads accounts has active ads pointing at ${host}.`]
      };
    const data = await readAccount(client, picked.account, picked.ads);
    return auditGoogleAdsAccount(data, { host, keywordRows });
  } catch (error) {
    return {
      status: "skipped",
      warnings: [
        `Google Ads could not be read: ${cleanText(/** @type {{ message?: unknown } | null} */ (error)?.message || "error", 200)}`
      ]
    };
  }
}
