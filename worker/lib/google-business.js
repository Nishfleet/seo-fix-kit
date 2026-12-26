import {
  keywordQuery,
  performanceQuery,
  performanceRanges,
  summarizePerformance
} from "../../shared/gbp-performance.js";
import { listingStatus } from "../../shared/gbp-status.js";
import { pickListing } from "../../shared/google-listing-rules.js";
import { siteLocations } from "../../shared/multi-location.js";
import { cleanPlaceActions, linkAttributeValues } from "../../shared/profile-actions.js";
import { googleConfigured } from "./google-config.js";
import { cleanText } from "./text.js";
import { accessTokenFor, loadGoogleConnection } from "./google-connection.js";
import { GoogleApiError, googleApi, googleError, googleFetch } from "./google-http.js";
import { grantedScopes } from "./google-oauth.js";

const BUSINESS_ACCOUNTS_API = "https://mybusinessaccountmanagement.googleapis.com/v1/accounts";
const BUSINESS_INFO_API = "https://mybusinessbusinessinformation.googleapis.com/v1";
const BUSINESS_READ_MASK =
  "name,title,phoneNumbers,storefrontAddress,websiteUri,regularHours,specialHours,categories,profile,metadata,serviceItems,serviceArea";
const BUSINESS_REVIEWS_API = "https://mybusiness.googleapis.com/v4";
const BUSINESS_PERFORMANCE_API = "https://businessprofileperformance.googleapis.com/v1";
const BUSINESS_VERIFICATIONS_API = "https://mybusinessverifications.googleapis.com/v1";
const PLACE_ACTIONS_API = "https://mybusinessplaceactions.googleapis.com/v1";
export const MAX_LISTING_ACCOUNTS = 5;

/** @typedef {any} GbpLocation A Business Profile location as Google sends it, plus the account it came from (vendor JSON) */
/** @typedef {any} GbpPayload A Business Profile API answer (vendor JSON) */
/** @typedef {{ uri?: unknown, type?: unknown, preferred?: unknown }} PlaceActionInput */
/** @typedef {NonNullable<Awaited<ReturnType<typeof businessReviews>>>["reviews"][number]} BusinessReview */

/** @param {string | undefined} accessToken */
export async function businessLocations(accessToken) {
  const accounts = await googleApi(accessToken, `${BUSINESS_ACCOUNTS_API}?pageSize=20`);
  const names = (accounts?.accounts || [])
    .map((/** @type {GbpPayload} */ account) => String(account?.name || ""))
    .filter((/** @type {string} */ name) => /^accounts\/\d+$/.test(name))
    .slice(0, MAX_LISTING_ACCOUNTS);
  const pages = await Promise.all(
    names.map((/** @type {string} */ name) =>
      googleApi(
        accessToken,
        `${BUSINESS_INFO_API}/${name}/locations?pageSize=100&readMask=${encodeURIComponent(BUSINESS_READ_MASK)}`
      ).then(
        (payload) =>
          (payload?.locations || []).map((/** @type {GbpLocation} */ location) => ({ ...location, account: name })),
        () => []
      )
    )
  );
  return { checked: true, locations: pages.flat() };
}

/** @param {GbpLocation} listing */
export const listingPathOk = (listing) =>
  /^accounts\/\d+$/.test(listing?.account || "") && /^locations\/\d+$/.test(listing?.name || "");

export const MAX_LOCATION_REVIEWS = 25;

/** @param {string | undefined} accessToken @param {GbpLocation} location */
export async function locationStatus(accessToken, location) {
  if (!/^locations\/\d+$/.test(location?.name || "")) return null;
  const voice = await googleApi(
    accessToken,
    `${BUSINESS_VERIFICATIONS_API}/${location.name}:getVoiceOfMerchantState`
  ).catch(() => null);
  return {
    name: location.name,
    title: cleanText(location.title || "", 120),
    ...listingStatus(voice, location.metadata)
  };
}

/** @param {Env} env @param {string} ownerEmail @param {string} host */
export async function businessProfileStatuses(env, ownerEmail, host) {
  const found = await businessSiteListings(env, ownerEmail, host).catch(() => ({ error: "unreadable" }));
  if (found.error) return { connected: false, statuses: [] };
  const statuses = await Promise.all(
    /** @type {{ listings: GbpLocation[] }} */ (found).listings
      .slice(0, MAX_LOCATION_REVIEWS)
      .map((/** @type {GbpLocation} */ listing) =>
        locationStatus(/** @type {{ accessToken: string }} */ (found).accessToken, listing)
      )
  );
  return {
    connected: true,
    statuses: /** @type {import("../../shared/gbp-status.js").ListingStatusRow[]} empty ones filtered out */ (
      statuses.filter(Boolean)
    )
  };
}

/** @param {string | undefined} accessToken @param {GbpLocation} listing @param {number} [now] */
export async function businessPerformance(accessToken, listing, now = Date.now()) {
  if (!/^locations\/\d+$/.test(listing?.name || "")) return null;
  const ranges = performanceRanges(now);
  const [series, keywords] = await Promise.all([
    googleApi(
      accessToken,
      `${BUSINESS_PERFORMANCE_API}/${listing.name}:fetchMultiDailyMetricsTimeSeries?${performanceQuery(ranges)}`
    ).catch(() => null),
    googleApi(
      accessToken,
      `${BUSINESS_PERFORMANCE_API}/${listing.name}/searchkeywords/impressions/monthly?${keywordQuery(ranges)}`
    ).catch(() => null)
  ]);
  return summarizePerformance(series, keywords, ranges);
}

/** @param {GbpPayload} reply A review's reviewReply */
export function reviewReplyStatus(reply) {
  const state = String(reply?.reviewReplyState || reply?.state || "").toUpperCase();
  const violation = reply?.policyViolation;
  const reason = typeof violation === "string" ? violation : violation?.type || violation?.reason || "";
  const rejected = Boolean(reply?.comment) && state === "REJECTED";
  return {
    replied: Boolean(reply?.comment) && !rejected,
    ...(state === "PENDING" ? { replyState: "pending" } : {}),
    ...(rejected
      ? {
          replyState: "rejected",
          rejectedReason: cleanText(String(reason).replace(/_/g, " ").toLowerCase(), 120)
        }
      : {})
  };
}

/** @param {string | undefined} accessToken @param {GbpLocation} listing @param {boolean} [withText] */
export async function businessReviews(accessToken, listing, withText = false) {
  if (!listingPathOk(listing)) return null;
  const payload = await googleApi(
    accessToken,
    `${BUSINESS_REVIEWS_API}/${listing.account}/${listing.name}/reviews?pageSize=50&orderBy=updateTime%20desc`
  );
  return {
    averageRating: Number(payload?.averageRating || 0),
    totalReviewCount: Number(payload?.totalReviewCount || 0),
    reviews: (payload?.reviews || []).map((/** @type {GbpPayload} */ review) => ({
      id: String(review?.reviewId || ""),
      starRating: String(review?.starRating || ""),
      createTime: String(review?.createTime || ""),
      ...reviewReplyStatus(review?.reviewReply),
      ...(withText
        ? {
            reviewer: cleanText(review?.reviewer?.displayName || "", 80),
            comment: cleanText(review?.comment || "", 2000)
          }
        : {})
    }))
  };
}

/** @param {GbpPayload[]} items @param {string} field */
const newest = (items, field) =>
  items
    .map((item) => String(item?.[field] || ""))
    .filter(Boolean)
    .sort()
    .at(-1) || "";

/** @param {string | undefined} accessToken @param {GbpLocation} listing */
export async function listingExtras(accessToken, listing) {
  const base = `${BUSINESS_REVIEWS_API}/${listing.account}/${listing.name}`;
  const [attributes, media, posts, updated, placeActions] = await Promise.all([
    googleApi(accessToken, `${BUSINESS_INFO_API}/${listing.name}/attributes`).catch(() => null),
    googleApi(accessToken, `${base}/media?pageSize=100`).catch(() => null),
    googleApi(accessToken, `${base}/localPosts?pageSize=10`).catch(() => null),
    listing.metadata?.hasGoogleUpdated
      ? googleApi(
          accessToken,
          `${BUSINESS_INFO_API}/${listing.name}:getGoogleUpdated?readMask=${encodeURIComponent("title,phoneNumbers,storefrontAddress,websiteUri,regularHours,categories")}`
        ).catch(() => null)
      : null,
    listPlaceActionLinks(accessToken, listing.name).catch(() => null)
  ]);
  return {
    attributeCount: attributes ? (attributes.attributes || []).length : null,
    links: attributes ? linkAttributeValues(attributes.attributes || []) : null,
    placeActions,
    media: media
      ? {
          count: Number(media.totalMediaItemCount || (media.mediaItems || []).length),
          latest: newest(media.mediaItems || [], "createTime")
        }
      : null,
    posts: posts ? { latest: newest(posts.localPosts || [], "createTime") } : null,
    googleUpdated: String(updated?.diffMask || "")
      .split(",")
      .map((field) => field.trim())
      .filter(Boolean)
  };
}

/** @param {Env} env @param {string} ownerEmail @param {string} host */
async function businessListingFor(env, ownerEmail, host) {
  if (!googleConfigured(env) || !ownerEmail) return { error: "Connect Google Business Profile first." };
  const connection = await loadGoogleConnection(env, ownerEmail);
  if (!connection || connection.status !== "active" || !grantedScopes(connection.scopes).business) {
    return { error: "Connect Google Business Profile first." };
  }
  const accessToken = await accessTokenFor(env, connection);
  const business = await businessLocations(accessToken);
  const { listing } = pickListing(business.locations || [], host);
  if (!listing || !listingPathOk(listing)) return { error: "No Business Profile for this site was found." };
  return { accessToken, listing };
}

/** @param {Env} env @param {string} ownerEmail @param {string} host */
export async function businessProfileAddress(env, ownerEmail, host) {
  const found = await businessListingFor(env, ownerEmail, host).catch(() => ({ error: "unreadable" }));
  if (found.error) return null;
  const address = /** @type {{ listing: GbpLocation }} */ (found).listing.storefrontAddress || {};
  const locality = String(address.locality || "").trim();
  const postalCode = String(address.postalCode || "").trim();
  return locality || postalCode
    ? { locality, postalCode, regionCode: String(address.regionCode || "").toUpperCase() }
    : null;
}

/** @param {Env} env @param {string} ownerEmail @param {string} host */
export async function businessSiteListings(env, ownerEmail, host) {
  const found = await businessListingFor(env, ownerEmail, host);
  if (found.error) return { error: found.error, listings: [] };
  const business = await businessLocations(found.accessToken);
  const others = siteLocations(business.locations || [], host).filter(
    (location) => location.name !== found.listing.name && listingPathOk(location)
  );
  return { accessToken: found.accessToken, listings: [found.listing, ...others].slice(0, 50) };
}

/** @param {unknown} name */
const locationPathOk = (name) => /^locations\/\d+$/.test(String(name || ""));

/** @param {string | undefined} accessToken @param {string} name @param {string} readMask */
export async function readBusinessLocation(accessToken, name, readMask) {
  if (!locationPathOk(name)) throw new GoogleApiError("Unknown location.", { status: 400 });
  return googleApi(accessToken, `${BUSINESS_INFO_API}/${name}?readMask=${encodeURIComponent(readMask)}`);
}

/** @param {string | undefined} accessToken @param {string} name @param {string} readMask */
export async function googleUpdatedBusinessLocation(accessToken, name, readMask) {
  if (!locationPathOk(name)) throw new GoogleApiError("Unknown location.", { status: 400 });
  return googleApi(
    accessToken,
    `${BUSINESS_INFO_API}/${name}:getGoogleUpdated?readMask=${encodeURIComponent(readMask)}`
  );
}

/** @param {string | undefined} accessToken @param {string | undefined} name @param {unknown} body
 * @param {string | undefined} updateMask */
export async function patchBusinessLocation(accessToken, name, body, updateMask) {
  if (!locationPathOk(name)) throw new GoogleApiError("Unknown location.", { status: 400 });
  const response = await googleFetch(
    `${BUSINESS_INFO_API}/${name}?updateMask=${encodeURIComponent(/** @type {string} set for every edit that patches */ (updateMask))}`,
    {
      method: "PATCH",
      headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
      body: JSON.stringify(body)
    }
  );
  if (!response.ok) throw await googleError(response);
  return response.json();
}

/** @param {string | undefined} accessToken @param {string} name */
export async function readBusinessAttributes(accessToken, name) {
  if (!locationPathOk(name)) throw new GoogleApiError("Unknown location.", { status: 400 });
  const payload = await googleApi(accessToken, `${BUSINESS_INFO_API}/${name}/attributes`);
  return Array.isArray(payload?.attributes) ? payload.attributes : [];
}

/** @param {string | undefined} accessToken @param {string | undefined} name @param {unknown} attributes
 * @param {string | undefined} attributeMask */
export async function updateBusinessAttributes(accessToken, name, attributes, attributeMask) {
  if (!locationPathOk(name)) throw new GoogleApiError("Unknown location.", { status: 400 });
  const response = await googleFetch(
    `${BUSINESS_INFO_API}/${name}/attributes?attributeMask=${encodeURIComponent(/** @type {string} set for every attribute edit */ (attributeMask))}`,
    {
      method: "PATCH",
      headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
      body: JSON.stringify({ name: `${name}/attributes`, attributes })
    }
  );
  if (!response.ok) throw await googleError(response);
  return response.json();
}

/** @param {string | undefined} accessToken @param {string} name */
export async function listPlaceActionLinks(accessToken, name) {
  if (!locationPathOk(name)) throw new GoogleApiError("Unknown location.", { status: 400 });
  const rows = [];
  let pageToken = "";
  for (let page = 0; page < 3; page += 1) {
    const params = new URLSearchParams({ pageSize: "50", ...(pageToken ? { pageToken } : {}) });
    const payload = await googleApi(accessToken, `${PLACE_ACTIONS_API}/${name}/placeActionLinks?${params}`);
    rows.push(...(payload?.placeActionLinks || []));
    pageToken = String(payload?.nextPageToken || "");
    if (!pageToken) break;
  }
  return cleanPlaceActions(rows);
}

/** @param {unknown} name */
const placeActionPathOk = (name) => /^locations\/\d+\/placeActionLinks\/[A-Za-z0-9_-]{1,200}$/.test(String(name || ""));

/** @param {string | undefined} accessToken @param {string} name @param {PlaceActionInput} link */
export async function createPlaceActionLink(accessToken, name, link) {
  if (!locationPathOk(name)) throw new GoogleApiError("Unknown location.", { status: 400 });
  const payload = await googleApi(accessToken, `${PLACE_ACTIONS_API}/${name}/placeActionLinks`, {
    uri: link.uri,
    placeActionType: link.type,
    isPreferred: Boolean(link.preferred)
  });
  return cleanPlaceActions([payload])[0] || null;
}

/** @param {string | undefined} accessToken @param {string} linkName @param {PlaceActionInput} link */
export async function patchPlaceActionLink(accessToken, linkName, link) {
  if (!placeActionPathOk(linkName)) throw new GoogleApiError("Unknown link.", { status: 400 });
  const response = await googleFetch(`${PLACE_ACTIONS_API}/${linkName}?updateMask=uri,isPreferred`, {
    method: "PATCH",
    headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
    body: JSON.stringify({ uri: link.uri, isPreferred: Boolean(link.preferred) })
  });
  if (!response.ok) throw await googleError(response);
  return cleanPlaceActions([await response.json()])[0] || null;
}

/** @param {string | undefined} accessToken @param {string} linkName */
export async function deletePlaceActionLink(accessToken, linkName) {
  if (!placeActionPathOk(linkName)) throw new GoogleApiError("Unknown link.", { status: 400 });
  const response = await googleFetch(`${PLACE_ACTIONS_API}/${linkName}`, {
    method: "DELETE",
    headers: { authorization: `Bearer ${accessToken}` }
  });
  if (!response.ok && response.status !== 404) throw await googleError(response);
  return true;
}

/** @param {string | undefined} accessToken @param {string} name */
export async function businessAttributeOptions(accessToken, name) {
  if (!locationPathOk(name)) throw new GoogleApiError("Unknown location.", { status: 400 });
  const params = new URLSearchParams({ parent: name, languageCode: "en", pageSize: "200" });
  const payload = await googleApi(accessToken, `${BUSINESS_INFO_API}/attributes?${params}`);
  return (payload?.attributeMetadata || [])
    .filter(
      (/** @type {GbpPayload} */ row) =>
        row?.valueType === "BOOL" && !row.deprecated && /^attributes\/[a-z0-9_]{2,100}$/.test(row.parent || "")
    )
    .map((/** @type {GbpPayload} */ row) => ({
      name: String(row.parent),
      label: cleanText(row.displayName || "", 120),
      group: cleanText(row.groupDisplayName || "", 80)
    }));
}

/** @param {string | undefined} accessToken @param {GbpLocation} listing @param {unknown} sourceUrl */
export async function addBusinessPhoto(accessToken, listing, sourceUrl) {
  if (!listingPathOk(listing)) throw new GoogleApiError("Unknown location.", { status: 400 });
  const payload = await googleApi(accessToken, `${BUSINESS_REVIEWS_API}/${listing.account}/${listing.name}/media`, {
    mediaFormat: "PHOTO",
    locationAssociation: { category: "ADDITIONAL" },
    sourceUrl
  });
  return String(payload?.name || "");
}

/** @param {string | undefined} accessToken @param {unknown} mediaName */
export async function deleteBusinessPhoto(accessToken, mediaName) {
  if (!/^accounts\/\d+\/locations\/\d+\/media\/[A-Za-z0-9_-]{4,200}$/.test(String(mediaName || "")))
    throw new GoogleApiError("Unknown photo.", { status: 400 });
  const response = await googleFetch(`${BUSINESS_REVIEWS_API}/${mediaName}`, {
    method: "DELETE",
    headers: { authorization: `Bearer ${accessToken}` }
  });
  if (!response.ok && response.status !== 404) throw await googleError(response);
  return true;
}

/** @param {string | undefined} accessToken @param {unknown} query @param {string} [regionCode] */
export async function searchBusinessCategories(accessToken, query, regionCode = "US") {
  const params = new URLSearchParams({
    regionCode: /^[A-Z]{2}$/.test(regionCode) ? regionCode : "US",
    languageCode: "en",
    view: "BASIC",
    pageSize: "20",
    filter: `displayName=${String(query)
      .replace(/[^\p{L}\p{N} &'-]/gu, "")
      .slice(0, 60)}`
  });
  const payload = await googleApi(accessToken, `${BUSINESS_INFO_API}/categories?${params}`);
  return (payload?.categories || []).map((/** @type {GbpPayload} */ row) => ({
    name: String(row?.name || ""),
    displayName: cleanText(row?.displayName || "", 120)
  }));
}

/** @param {Env} env @param {string} ownerEmail @param {string} host */
export async function unansweredBusinessReviews(env, ownerEmail, host) {
  const found = await businessListingFor(env, ownerEmail, host);
  if (found.error) return { connected: false, error: found.error, reviews: [] };
  const reviews = await businessReviews(found.accessToken, found.listing, true);
  return {
    connected: true,
    business: String(found.listing.title || ""),
    reviews: (reviews?.reviews || []).filter((/** @type {BusinessReview} */ review) => !review.replied && review.id),
    waiting: (reviews?.reviews || []).filter((/** @type {BusinessReview} */ review) => review.replyState === "pending")
      .length
  };
}

/** @param {Env} env @param {string} ownerEmail @param {string} host @param {number} [limit] */
export async function businessReviewTexts(env, ownerEmail, host, limit = 150) {
  const found = await businessListingFor(env, ownerEmail, host);
  if (found.error) return { connected: false, reviews: [] };
  const reviews = [];
  let pageToken = "";
  for (let page = 0; page < 4 && reviews.length < limit; page += 1) {
    const params = new URLSearchParams({
      pageSize: "50",
      orderBy: "updateTime desc",
      ...(pageToken ? { pageToken } : {})
    });
    const payload = await googleApi(
      found.accessToken,
      `${BUSINESS_REVIEWS_API}/${found.listing.account}/${found.listing.name}/reviews?${params}`
    );
    for (const review of payload?.reviews || [])
      reviews.push({
        id: String(review?.reviewId || ""),
        stars:
          /** @type {Record<string, number | undefined>} */ ({ ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 })[
            review?.starRating
          ] || 0,
        text: cleanText(review?.comment || "", 2000)
      });
    pageToken = String(payload?.nextPageToken || "");
    if (!pageToken) break;
  }
  return { connected: true, business: String(found.listing.title || ""), reviews: reviews.slice(0, limit) };
}

/** @param {Env} env @param {string} ownerEmail @param {string} host @param {string} reviewId */
export async function deleteBusinessReviewReply(env, ownerEmail, host, reviewId) {
  if (!/^[A-Za-z0-9_-]{4,200}$/.test(reviewId)) return { ok: false, error: "Unknown review." };
  const found = await businessListingFor(env, ownerEmail, host);
  if (found.error) return { ok: false, error: found.error };
  const response = await googleFetch(
    `${BUSINESS_REVIEWS_API}/${found.listing.account}/${found.listing.name}/reviews/${reviewId}/reply`,
    { method: "DELETE", headers: { authorization: `Bearer ${found.accessToken}` } }
  );
  if (!response.ok && response.status !== 404) return { ok: false, error: (await googleError(response)).message };
  return { ok: true };
}

/** @param {Env} env @param {string} ownerEmail @param {string} host @param {string} reviewId @param {string} comment */
export async function replyToBusinessReview(env, ownerEmail, host, reviewId, comment) {
  if (!/^[A-Za-z0-9_-]{4,200}$/.test(reviewId)) return { ok: false, error: "Unknown review." };
  const found = await businessListingFor(env, ownerEmail, host);
  if (found.error) return { ok: false, error: found.error };
  const response = await googleFetch(
    `${BUSINESS_REVIEWS_API}/${found.listing.account}/${found.listing.name}/reviews/${reviewId}/reply`,
    {
      method: "PUT",
      headers: { authorization: `Bearer ${found.accessToken}`, "content-type": "application/json" },
      body: JSON.stringify({ comment })
    }
  );
  if (!response.ok) return { ok: false, error: (await googleError(response)).message };
  return { ok: true };
}

/** @param {Env} env @param {string} ownerEmail @param {string} host @param {unknown} body */
export async function publishBusinessPost(env, ownerEmail, host, body) {
  const found = await businessListingFor(env, ownerEmail, host);
  if (found.error) return { ok: false, error: found.error };
  const response = await googleFetch(
    `${BUSINESS_REVIEWS_API}/${found.listing.account}/${found.listing.name}/localPosts`,
    {
      method: "POST",
      headers: { authorization: `Bearer ${found.accessToken}`, "content-type": "application/json" },
      body: JSON.stringify(body)
    }
  );
  if (!response.ok)
    return { ok: false, error: (await googleError(response)).message || "Google didn't take the post." };
  const payload = await response.json().catch(() => ({}));
  return { ok: true, name: String(payload?.name || ""), url: String(payload?.searchUrl || "") };
}
