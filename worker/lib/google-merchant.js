import { pickListing } from "../../shared/google-listing-rules.js";
import { siteLocations } from "../../shared/multi-location.js";
import { googleConfigured } from "./google-config.js";
import { jobScope, paidDataCovers } from "./spend-budget.js";
import { safeHostname } from "./text.js";
import {
  MAX_LISTING_ACCOUNTS,
  MAX_LOCATION_REVIEWS,
  businessLocations,
  businessPerformance,
  businessReviews,
  listingExtras,
  listingPathOk,
  locationStatus
} from "./google-business.js";
import { accessTokenFor, loadGoogleConnection } from "./google-connection.js";
import { googleApi } from "./google-http.js";
import { grantedScopes } from "./google-oauth.js";

/** @typedef {{ name?: string } | null} MerchantAccountJson A Merchant API account (vendor JSON) */
/** @typedef {{ name?: string, offerId?: string, productAttributes?: { link?: string, title?: string, availability?: string, adult?: boolean, price?: { amountMicros?: string, currencyCode?: string } }, productStatus?: { itemLevelIssues?: { severity?: string, code?: string, description?: string }[] } } | null} MerchantProductJson A Merchant API product (vendor JSON) */
/** @typedef {{ productPerformanceView?: { marketingMethod?: string, offerId?: string, title?: string, clicks?: string, impressions?: string } } | null} MerchantReportRowJson A product_performance_view report row (vendor JSON) */

/** @typedef {{ owner_email?: string, access_mode?: string, target_url?: string }} ListingsJob */

const MERCHANT_API = "https://merchantapi.googleapis.com";
const MERCHANT_PAGE_SIZE = 1000;

async function merchantProducts(/** @type {string} */ accessToken) {
  const accounts = await googleApi(accessToken, `${MERCHANT_API}/accounts/v1/accounts?pageSize=50`);
  const names = (accounts?.accounts || [])
    .map((/** @type {MerchantAccountJson} */ account) => String(account?.name || ""))
    .filter((/** @type {string} */ name) => /^accounts\/\d+$/.test(name))
    .slice(0, MAX_LISTING_ACCOUNTS);
  const pages = await Promise.all(
    names.map((/** @type {string} */ name) =>
      googleApi(accessToken, `${MERCHANT_API}/products/v1/${name}/products?pageSize=${MERCHANT_PAGE_SIZE}`).then(
        (payload) =>
          (payload?.products || []).map((/** @type {MerchantProductJson} */ product) => ({
            name: String(product?.name || ""),
            offerId: String(product?.offerId || "").slice(0, 150),
            productAttributes: {
              link: String(product?.productAttributes?.link || ""),
              title: String(product?.productAttributes?.title || "").slice(0, 150),
              availability: String(product?.productAttributes?.availability || ""),
              adult: product?.productAttributes?.adult === true,
              price: {
                amountMicros: product?.productAttributes?.price?.amountMicros ?? null,
                currencyCode: String(product?.productAttributes?.price?.currencyCode || "")
              }
            },
            productStatus: { itemLevelIssues: product?.productStatus?.itemLevelIssues || [] }
          })),
        () => []
      )
    )
  );
  const products = pages.flat();
  const freeListings = await merchantFreeListingClicks(accessToken, names).catch(() => null);
  return { checked: true, products, ...(freeListings ? { freeListings } : {}) };
}

export const FREE_LISTING_DAYS = 28;
const FREE_LISTING_ROWS = 1000;

// upstream: https://developers.google.com/merchant/api/guides/reports/performance-reports — product_performance_view needs a date filter; marketing_method ORGANIC is free listings, ADS is Shopping ads. Needs the Performance and insights role.
async function merchantFreeListingClicks(
  /** @type {string} */ accessToken,
  /** @type {string[]} */ names,
  now = Date.now()
) {
  const day = (/** @type {number} */ offset) => new Date(now - offset * 86_400_000).toISOString().slice(0, 10);
  const query = `SELECT offer_id, title, marketing_method, clicks, impressions FROM product_performance_view WHERE date BETWEEN '${day(FREE_LISTING_DAYS)}' AND '${day(1)}'`;
  const byOffer = new Map();
  let reached = false;
  for (const name of names) {
    const payload = await googleApi(accessToken, `${MERCHANT_API}/reports/v1/${name}/reports:search`, {
      query,
      pageSize: FREE_LISTING_ROWS
    }).catch(() => null);
    if (!payload) continue;
    reached = true;
    /** @type {MerchantReportRowJson[]} */
    const rows = payload.results || [];
    for (const row of rows) {
      const view = row?.productPerformanceView || {};
      if (String(view.marketingMethod || "") !== "ORGANIC" || !view.offerId) continue;
      const key = String(view.offerId).slice(0, 150);
      const current = byOffer.get(key) || { offerId: key, title: "", clicks: 0, impressions: 0 };
      current.title ||= String(view.title || "").slice(0, 150);
      current.clicks += Number(view.clicks) || 0;
      current.impressions += Number(view.impressions) || 0;
      byOffer.set(key, current);
    }
  }
  if (!reached) return null;
  return {
    checked: true,
    days: FREE_LISTING_DAYS,
    products: [...byOffer.values()].sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions).slice(0, 500)
  };
}

export async function googleListingsForAudit(/** @type {Env} */ env, /** @type {ListingsJob} */ job) {
  const ownerEmail = String(job.owner_email || "");
  if (!googleConfigured(env) || !ownerEmail) return null;
  const connection = await loadGoogleConnection(env, ownerEmail);
  if (!connection || connection.status !== "active") return null;
  const scopes = grantedScopes(connection.scopes);
  if (!scopes.business && !scopes.merchant) return null;
  if (!(await paidDataCovers(env, ownerEmail, { accessMode: job.access_mode }, jobScope(job)))) return null;
  try {
    const accessToken = await accessTokenFor(env, connection);
    const [business, merchant] = await Promise.all([
      scopes.business ? businessLocations(accessToken).catch(() => null) : null,
      scopes.merchant ? merchantProducts(accessToken).catch(() => null) : null
    ]);
    const { listing } = pickListing(business?.locations || [], safeHostname(job.target_url));
    if (listing) {
      const [reviews, extras, performance] = await Promise.all([
        businessReviews(accessToken, listing).catch(() => null),
        listingPathOk(listing) ? listingExtras(accessToken, listing).catch(() => null) : null,
        businessPerformance(accessToken, listing).catch(() => null)
      ]);
      Object.assign(listing, { reviews, performance }, extras || {});
    }
    const watched = siteLocations(business?.locations || [], safeHostname(job.target_url)).slice(
      0,
      MAX_LOCATION_REVIEWS
    );
    if (listing && !watched.includes(listing)) watched.unshift(listing);
    await Promise.all(
      watched.map(async (location) => {
        const status = await locationStatus(accessToken, location).catch(() => null);
        if (status) location.profileStatus = status;
      })
    );
    const others = siteLocations(business?.locations || [], safeHostname(job.target_url))
      .filter((location) => location !== listing)
      .slice(0, MAX_LOCATION_REVIEWS);
    if (listing && others.length) {
      await Promise.all(
        others.map(async (location) => {
          location.reviews = await businessReviews(accessToken, location).catch(() => null);
        })
      );
    }
    return { business, merchant };
  } catch {
    return null;
  }
}
