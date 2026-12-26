import {
  AMAZON_LISTING_LIMIT,
  auditAmazonListing,
  spApiHost,
  summarizeAmazonListings
} from "../../shared/amazon-listings.js";
import { ETSY_LISTING_LIMIT, auditEtsyListing, summarizeEtsyAudit } from "../../shared/etsy-audit.js";
import { PINTEREST_TOP_PINS, pinsByPage } from "../../shared/pinterest.js";
import { youtubeEmbedsByVideo } from "../../shared/youtube-embeds.js";
import { runBounded } from "./bounded.js";
import { VendorError, vendorFetch } from "./vendor-oauth.js";
import { safeFetch } from "../../shared/url-safety.js";

const GOOGLE_HOSTS = new Set(["www.googleapis.com", "youtubeanalytics.googleapis.com"]);
const YOUTUBE_UPLOAD_PAGES = 4;
const YOUTUBE_TERM_VIDEOS = 10;
const ETSY_ATTRIBUTE_CHECKS = 30;
const AMAZON_PAGE_SIZE = 20;

/** @typedef {{ pin_id?: string, metrics?: { IMPRESSION?: number, SAVE?: number, OUTBOUND_CLICK?: number } }} PinJson A Pinterest pin (vendor JSON) */
/** @typedef {{ listing_id: number, title?: string, url?: string, tags?: string[], images?: unknown[], image_count?: number, videos?: unknown[], description?: string }} EtsyJson An Etsy listing (vendor JSON) */

export function googleApiFetch(/** @type {string} */ url, init = {}) {
  const host = new URL(url).hostname;
  if (!GOOGLE_HOSTS.has(host)) return Promise.reject(new VendorError(`Refusing to call ${host}.`));
  return safeFetch(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(15_000) });
}

async function getJson(
  /** @type {typeof googleApiFetch} */ fetcher,
  /** @type {string} */ url,
  /** @type {Record<string, string>} */ headers,
  /** @type {string} */ label
) {
  let response;
  try {
    response = await fetcher(url, { headers: { accept: "application/json", ...headers } });
  } catch {
    throw new VendorError(`${label} didn’t answer in time. Try again.`, 0, "network");
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = payload?.error?.message || payload?.message || payload?.errors?.[0]?.message || payload?.error;
    throw new VendorError(
      `${label}: ${String(message || `answered ${response.status}`).slice(0, 200)}`,
      response.status
    );
  }
  return payload;
}

const isoDay = (/** @type {number} */ offsetDays) =>
  new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);
const siteHost = (/** @type {string} */ host) =>
  String(host || "")
    .replace(/^www\./, "")
    .toLowerCase();

export function linksBackTo(description = "", host = "") {
  const site = siteHost(host);
  if (!site) return false;
  return (String(description).match(/https?:\/\/[^\s)]+/gi) || []).some((link) => {
    try {
      const linkHost = siteHost(new URL(link).hostname);
      return linkHost === site || linkHost.endsWith(`.${site}`);
    } catch {
      return false;
    }
  });
}

export async function youtubeChannelData(
  /** @type {string} */ accessToken,
  /** @type {{ url?: string, origin?: string, pages?: Parameters<typeof youtubeEmbedsByVideo>[0], youtubeEmbeds?: { videos?: { id: string, pages?: string[] }[] } }} */ report,
  { analytics = false, fetcher = googleApiFetch } = {}
) {
  const headers = { authorization: `Bearer ${accessToken}` };
  const api = "https://www.googleapis.com/youtube/v3";
  const channels = await getJson(fetcher, `${api}/channels?part=snippet,contentDetails&mine=true`, headers, "YouTube");
  const channel = channels.items?.[0];
  if (!channel) return { channel: null, uploads: 0, videos: [], notEmbedded: [], missingLinkBack: [] };
  const playlistId = channel.contentDetails?.relatedPlaylists?.uploads;
  const uploads = [];
  let pageToken = "";
  for (let page = 0; page < YOUTUBE_UPLOAD_PAGES && playlistId; page += 1) {
    const listing = await getJson(
      fetcher,
      `${api}/playlistItems?part=snippet,contentDetails&maxResults=50&playlistId=${encodeURIComponent(playlistId)}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`,
      headers,
      "YouTube"
    );
    for (const item of listing.items || []) {
      const id = item.contentDetails?.videoId || item.snippet?.resourceId?.videoId;
      if (id)
        uploads.push({
          id,
          title: String(item.snippet?.title || ""),
          description: String(item.snippet?.description || "")
        });
    }
    pageToken = listing.nextPageToken || "";
    if (!pageToken) break;
  }
  const host = (() => {
    try {
      return new URL(/** @type {string} */ (report.url || report.origin)).hostname;
    } catch {
      return "";
    }
  })();
  const embedded = new Map((report.youtubeEmbeds?.videos || []).map((video) => [video.id, video.pages || []]));
  if (!embedded.size) for (const [id, pages] of youtubeEmbedsByVideo(report.pages || [])) embedded.set(id, pages);
  const videos = uploads.map((video) => ({
    id: video.id,
    title: video.title,
    embeddedOn: embedded.get(video.id) || [],
    linksBack: linksBackTo(video.description, host),
    searchTerms: []
  }));
  if (analytics) {
    const picked = [
      ...videos.filter((video) => video.embeddedOn.length),
      ...videos.filter((video) => !video.embeddedOn.length)
    ].slice(0, YOUTUBE_TERM_VIDEOS);
    await runBounded(picked, 4, async (video) => {
      const params = new URLSearchParams({
        ids: "channel==MINE",
        startDate: isoDay(-90),
        endDate: isoDay(-1),
        metrics: "views",
        dimensions: "insightTrafficSourceDetail",
        filters: `video==${video.id};insightTrafficSourceType==YT_SEARCH`,
        sort: "-views",
        maxResults: "10"
      });
      try {
        const result = await getJson(
          fetcher,
          `https://youtubeanalytics.googleapis.com/v2/reports?${params}`,
          headers,
          "YouTube Analytics"
        );
        video.searchTerms = (result.rows || []).map((/** @type {[unknown, unknown]} */ [term, views]) => ({
          term: String(term),
          views: Number(views) || 0
        }));
      } catch {
        video.searchTerms = [];
      }
    });
  }
  return {
    channel: { id: String(channel.id), title: String(channel.snippet?.title || "") },
    uploads: uploads.length,
    videos,
    notEmbedded: videos.filter((video) => !video.embeddedOn.length).map(({ id, title }) => ({ id, title })),
    missingLinkBack: videos
      .filter((video) => video.embeddedOn.length && !video.linksBack)
      .map(({ id, title, embeddedOn }) => ({ id, title, pages: embeddedOn }))
  };
}

export async function pinterestTopPages(
  /** @type {string} */ accessToken,
  /** @type {string} */ host,
  { fetcher = vendorFetch } = {}
) {
  const headers = { authorization: `Bearer ${accessToken}` };
  const params = new URLSearchParams({
    start_date: isoDay(-90),
    end_date: isoDay(-1),
    sort_by: "OUTBOUND_CLICK",
    metric_types: "IMPRESSION,SAVE,OUTBOUND_CLICK",
    num_of_pins: String(PINTEREST_TOP_PINS)
  });
  const top = await getJson(
    fetcher,
    `https://api.pinterest.com/v5/user_account/analytics/top_pins?${params}`,
    headers,
    "Pinterest"
  );
  const pins = (top.pins || [])
    .slice(0, PINTEREST_TOP_PINS)
    .map((/** @type {PinJson} */ pin) => ({ id: String(pin.pin_id || ""), metrics: pin.metrics || {}, link: "" }));
  await runBounded(pins, 6, async (pin) => {
    try {
      const detail = await getJson(
        fetcher,
        `https://api.pinterest.com/v5/pins/${encodeURIComponent(pin.id)}`,
        headers,
        "Pinterest"
      );
      pin.link = String(detail.link || "");
    } catch {
      pin.link = "";
    }
  });
  return { pinsChecked: pins.length, ...pinsByPage(pins, host) };
}

export const etsyHeaders = (/** @type {Env} */ env, /** @type {string} */ accessToken) => ({
  "x-api-key": `${env.ETSY_KEYSTRING}:${env.ETSY_SHARED_SECRET}`,
  authorization: `Bearer ${accessToken}`
});

export async function etsyShopId(
  /** @type {Env} */ env,
  /** @type {string} */ accessToken,
  { fetcher = vendorFetch } = {}
) {
  const me = await getJson(
    fetcher,
    "https://openapi.etsy.com/v3/application/users/me",
    etsyHeaders(env, accessToken),
    "Etsy"
  );
  return { shopId: String(me.shop_id || ""), userId: String(me.user_id || "") };
}

export async function etsyListingAudit(
  /** @type {Env} */ env,
  /** @type {{ shopId?: string, accessToken: string }} */ session,
  { fetcher = vendorFetch } = {}
) {
  if (!session.shopId) throw new VendorError("This Etsy account has no shop yet.", 404);
  const headers = etsyHeaders(env, session.accessToken);
  const base = `https://openapi.etsy.com/v3/application/shops/${encodeURIComponent(session.shopId)}`;
  const page = await getJson(
    fetcher,
    `${base}/listings?state=active&limit=${ETSY_LISTING_LIMIT}&includes=Images,Videos`,
    headers,
    "Etsy"
  );
  /** @type {EtsyJson[]} */
  const listings = (page.results || []).slice(0, ETSY_LISTING_LIMIT);
  const properties = new Map();
  await runBounded(listings.slice(0, ETSY_ATTRIBUTE_CHECKS), 4, async (listing) => {
    try {
      const result = await getJson(
        fetcher,
        `${base}/listings/${encodeURIComponent(listing.listing_id)}/properties`,
        headers,
        "Etsy"
      );
      properties.set(listing.listing_id, Number(result.count ?? result.results?.length ?? 0));
    } catch {
      properties.set(listing.listing_id, null);
    }
  });
  const audited = listings
    .map((/** @type {EtsyJson} */ listing) =>
      auditEtsyListing(listing, {
        properties: properties.has(listing.listing_id) ? properties.get(listing.listing_id) : null
      })
    )
    .sort((/** @type {{ score: number }} */ a, /** @type {{ score: number }} */ b) => a.score - b.score);
  return {
    summary: summarizeEtsyAudit(audited),
    attributesChecked: Math.min(listings.length, ETSY_ATTRIBUTE_CHECKS),
    listings: audited
  };
}

export async function amazonListingAudit(
  /** @type {{ sellerId?: string, region?: string, accessToken: string, marketplaceId: string }} */ session,
  { fetcher = vendorFetch } = {}
) {
  if (!session.sellerId) throw new VendorError("Connect Amazon again so we know your seller ID.", 401, "reconnect");
  const host = spApiHost(session.region);
  const headers = { "x-amz-access-token": session.accessToken, "user-agent": "SEO-Fix-Kit/1.0 (Language=JavaScript)" };
  const items = [];
  let pageToken = "";
  while (items.length < AMAZON_LISTING_LIMIT) {
    const params = new URLSearchParams({
      marketplaceIds: session.marketplaceId,
      includedData: "summaries,issues",
      pageSize: String(AMAZON_PAGE_SIZE)
    });
    if (pageToken) params.set("pageToken", pageToken);
    const page = await getJson(
      fetcher,
      `https://${host}/listings/2021-08-01/items/${encodeURIComponent(session.sellerId)}?${params}`,
      headers,
      "Amazon"
    );
    items.push(...(page.items || []));
    pageToken = page.pagination?.nextToken || "";
    if (!pageToken) break;
  }
  const listings = items.slice(0, AMAZON_LISTING_LIMIT).map((item) => auditAmazonListing(item, session.marketplaceId));
  listings.sort((a, b) => Number(b.suppressed) - Number(a.suppressed) || b.findings.length - a.findings.length);
  return { summary: summarizeAmazonListings(listings), listings };
}
