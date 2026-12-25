import {
  REVIEW_SOURCES,
  addHistory,
  facebookReviews,
  newLowReviews,
  sourceVelocity,
  trustpilotReviews,
  tripadvisorReviews
} from "../../shared/review-sources.js";
import { cleanText } from "../../shared/text.js";
import { openSecret, sealSecret } from "./google.js";
import { parseJson } from "./text.js";
import { safeFetch } from "../../shared/url-safety.js";

/** @typedef {Env & { META_APP_ID?: string, META_APP_SECRET?: string, TRIPADVISOR_API_KEY?: string, TRUSTPILOT_API_KEY?: string, TRUSTPILOT_API_SECRET?: string, FACEBOOK_DAILY_CALLS?: string, TRIPADVISOR_DAILY_CALLS?: string, TRUSTPILOT_DAILY_CALLS?: string }} ReviewEnv The bindings this file reads; the review site keys are secrets that Env does not list yet */
/** @typedef {"facebook" | "tripadvisor" | "trustpilot"} ReviewSource */
/** @typedef {any} VendorJson A Facebook Graph, Tripadvisor or Trustpilot API payload (vendor JSON) */
/** @typedef {(input: string, init?: RequestInit) => Promise<Response>} ReviewFetcher */
/** @typedef {{ fetcher?: ReviewFetcher, now?: number }} ReviewOptions */
/** @typedef {{ id: string, stars: number, reviewer: string, comment: string, createTime: string }} SourceReview A review as shared/review-sources.js cleans it */
/** @typedef {{ label: string, url: string, rating: number | null, count: number, reviews: SourceReview[] }} SourceRead */
/** @typedef {{ owner_email: string, site: string, source: string, external_id: string, label: string | null, url: string | null, token_enc: string | null, seen_json: string | null, history_json: string | null, reviews_json: string | null, rating: number | null, review_count: number | null, checked_at: string | null, error: string | null, created_at: string, updated_at: string }} ReviewSourceRow A review_sources row */
/** @typedef {{ owner_email: string, site: unknown, source: string, external_id: string, token_enc: string, label?: string, url?: string }} NewReviewSource */
/** @typedef {{ source: string, review_id: string, reply: string, posted_at: string }} ReviewReplyRow */
/** @typedef {{ owner_email: string, token_enc: string, refresh_enc: string, expires_at: string, created_at: string, updated_at: string }} TrustpilotConnectionRow */
/** @typedef {{ id: string, name: string, token: string }} FacebookPage */
/** @typedef {{ code: string, redirectUri: string }} OAuthReturn */

const TRIPADVISOR = "https://api.content.tripadvisor.com/api/v1/location";
const TRUSTPILOT = "https://api.trustpilot.com/v1/business-units";
const GRAPH = "https://graph.facebook.com/v25.0";
const FACEBOOK_DIALOG = "https://www.facebook.com/v25.0/dialog/oauth";
export const FACEBOOK_CALLBACK_PATH = "/api/review-sources/facebook/callback";
export const FACEBOOK_STATE_COOKIE = "sfk_fb_state";
export const FACEBOOK_SCOPES = [
  "pages_show_list",
  "pages_read_engagement",
  "pages_read_user_content",
  "pages_manage_engagement"
];
const TRUSTPILOT_PRIVATE = "https://api.trustpilot.com/v1/private/reviews";
const TRUSTPILOT_OAUTH = "https://api.trustpilot.com/v1/oauth/oauth-business-users-for-applications";
const TRUSTPILOT_AUTHORIZE = "https://authenticate.trustpilot.com";
export const TRUSTPILOT_CALLBACK_PATH = "/api/review-sources/trustpilot/callback";
export const TRUSTPILOT_STATE_COOKIE = "sfk_tp_state";
export const trustpilotStateContext = () => "trustpilot-oauth-state";
/** @param {unknown} ownerEmail */
const trustpilotContext = (ownerEmail) => `trustpilot-tokens:${String(ownerEmail).toLowerCase()}`;
const KEPT_REVIEWS = 25;
/** @type {Record<string, number>} */
const DAILY_CALLS = { tripadvisor: 150, trustpilot: 500, facebook: 5000 };
const DAY_MS = 86_400_000;
/** @param {unknown} ownerEmail */
const pageContext = (ownerEmail) => `facebook-page-tokens:${String(ownerEmail).toLowerCase()}`;
export const facebookStateContext = () => "facebook-oauth-state";
const SOURCE_NAMES = /** @type {Record<string, string>} */ (REVIEW_SOURCES);

export class ReviewSourceError extends Error {
  /** @param {string} message @param {number} [status] */
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/** @param {unknown} site */
const bare = (site) =>
  String(site || "")
    .toLowerCase()
    .replace(/^www\./, "");

/** @param {ReviewEnv} env @returns {Record<string, boolean>} */
export function reviewSourcesOn(env) {
  return {
    facebook: Boolean(env.META_APP_ID && env.META_APP_SECRET),
    tripadvisor: Boolean(env.TRIPADVISOR_API_KEY),
    trustpilot: Boolean(env.TRUSTPILOT_API_KEY)
  };
}

/** @param {ReviewEnv} env */
export const trustpilotRepliesOn = (env) => Boolean(env.TRUSTPILOT_API_KEY && env.TRUSTPILOT_API_SECRET);

/** @param {ReviewEnv} env @param {ReviewSource} source @param {number} now */
async function takeCall(env, source, now) {
  const day = new Date(now).toISOString().slice(0, 10);
  const cap = Number(
    env[/** @type {`${Uppercase<ReviewSource>}_DAILY_CALLS`} */ (`${source.toUpperCase()}_DAILY_CALLS`)] ||
      DAILY_CALLS[source]
  );
  const row = await env.WAITLIST_DB.prepare(
    `INSERT INTO review_source_calls (day, source, calls) VALUES (?, ?, 1) ON CONFLICT(day, source) DO UPDATE SET
      calls = calls + 1 WHERE calls < ? RETURNING calls`
  )
    .bind(day, source, cap)
    .first();
  if (!row)
    throw new ReviewSourceError(`${SOURCE_NAMES[source]} checks are used up for today. They resume tomorrow.`, 429);
}

/** @param {ReviewEnv} env @param {ReviewSource} source @param {string} url @param {RequestInit} init @param {ReviewFetcher} fetcher @param {number} now
 * @returns {Promise<VendorJson>} */
async function getJson(env, source, url, init, fetcher, now) {
  await takeCall(env, source, now);
  const response = await fetcher(url, init);
  /** @type {VendorJson} */
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      payload?.error?.message || payload?.message || `${SOURCE_NAMES[source]} answered ${response.status}.`;
    throw new ReviewSourceError(cleanText(message, 240), response.status === 404 ? 404 : 502);
  }
  return payload;
}

/** @param {ReviewEnv} env @param {string} id @param {string} rest */
const tripadvisorUrl = (env, id, rest) =>
  `${TRIPADVISOR}/${encodeURIComponent(id)}/${rest}?key=${encodeURIComponent(/** @type {string} */ (env.TRIPADVISOR_API_KEY))}&language=en`;
/** @param {ReviewEnv} env @returns {RequestInit} */
const trustpilotInit = (env) => ({ headers: { apikey: /** @type {string} */ (env.TRUSTPILOT_API_KEY) } });

/** @param {ReviewEnv} env @param {{ source: string, external_id: string, token_enc?: string | null, owner_email: string }} row @param {ReviewFetcher} fetcher @param {number} now
 * @returns {Promise<SourceRead>} */
async function readSource(env, row, fetcher, now) {
  if (row.source === "tripadvisor") {
    const details = await getJson(
      env,
      "tripadvisor",
      tripadvisorUrl(env, row.external_id, "details"),
      {},
      fetcher,
      now
    );
    const reviews = await getJson(
      env,
      "tripadvisor",
      tripadvisorUrl(env, row.external_id, "reviews"),
      {},
      fetcher,
      now
    );
    return {
      label: details.name,
      url: details.web_url,
      rating: Number(details.rating) || null,
      count: Number(details.num_reviews) || 0,
      reviews: tripadvisorReviews(reviews)
    };
  }
  if (row.source === "trustpilot") {
    const unit = await getJson(
      env,
      "trustpilot",
      `${TRUSTPILOT}/${encodeURIComponent(row.external_id)}`,
      trustpilotInit(env),
      fetcher,
      now
    );
    const reviews = await getJson(
      env,
      "trustpilot",
      `${TRUSTPILOT}/${encodeURIComponent(row.external_id)}/reviews?orderBy=createdat.desc&perPage=20`,
      trustpilotInit(env),
      fetcher,
      now
    );
    return {
      label: unit.displayName || unit.name?.identifying,
      url: `https://www.trustpilot.com/review/${unit.name?.identifying || ""}`,
      rating: Number(unit.score?.stars ?? unit.trustScore) || null,
      count: Number(unit.numberOfReviews?.total) || 0,
      reviews: trustpilotReviews(reviews)
    };
  }
  const token = await openSecret(env, row.token_enc, pageContext(row.owner_email));
  if (!token) throw new ReviewSourceError("Reconnect Facebook: the saved Page access can't be read.", 409);
  const page = await getJson(
    env,
    "facebook",
    `${GRAPH}/${encodeURIComponent(row.external_id)}?fields=name,link,overall_star_rating,rating_count&access_token=${encodeURIComponent(token)}`,
    {},
    fetcher,
    now
  );
  const ratings = await getJson(
    env,
    "facebook",
    `${GRAPH}/${encodeURIComponent(row.external_id)}/ratings?fields=created_time,recommendation_type,review_text,rating,reviewer,open_graph_story{id}&limit=25&access_token=${encodeURIComponent(token)}`,
    {},
    fetcher,
    now
  );
  return {
    label: page.name,
    url: page.link,
    rating: Number(page.overall_star_rating) || null,
    count: Number(page.rating_count) || 0,
    reviews: facebookReviews(ratings)
  };
}

/** @param {ReviewEnv} env @param {string} ownerEmail @param {unknown} site @param {number} [now] */
export async function listReviewSources(env, ownerEmail, site, now = Date.now()) {
  /** @type {D1Result<ReviewSourceRow>} */
  const rows = await env.WAITLIST_DB.prepare(`SELECT * FROM review_sources WHERE owner_email = ? AND site = ?`)
    .bind(ownerEmail, bare(site))
    .all();
  const [replies, trustpilot] = await Promise.all([
    /** @type {Promise<D1Result<ReviewReplyRow>>} */ (
      env.WAITLIST_DB.prepare(
        `SELECT source, review_id, reply, posted_at FROM review_source_replies WHERE owner_email = ? AND site = ?`
      )
        .bind(ownerEmail, bare(site))
        .all()
    ),
    trustpilotConnection(env, ownerEmail)
  ]);
  const replied = new Map((replies.results || []).map((row) => [`${row.source}:${row.review_id}`, row]));
  return (rows.results || []).map((row) => {
    const history = parseJson(row.history_json, []);
    const canReply = row.source === "facebook" || (row.source === "trustpilot" && Boolean(trustpilot));
    return {
      source: row.source,
      label: row.label,
      url: row.url,
      rating: row.rating,
      count: row.review_count,
      velocity: sourceVelocity(history, now),
      checkedAt: row.checked_at || "",
      error: row.error || "",
      canReply,
      reviews: parseJson(row.reviews_json, [])
        .slice(0, 10)
        .map((/** @type {SourceReview} */ review) => {
          const mine = replied.get(`${row.source}:${review.id}`);
          return {
            ...review,
            replyable: canReply && replyableId(row.source, review.id),
            reply: mine ? { text: mine.reply, postedAt: mine.posted_at } : null
          };
        })
    };
  });
}

/** @param {string} source @param {unknown} id */
const replyableId = (source, id) =>
  source === "facebook" ? /^[\w.-]+$/.test(String(id || "")) : source === "trustpilot" && Boolean(id);

/** @param {ReviewEnv} env @param {NewReviewSource} row @param {number} now */
async function saveSource(env, row, now) {
  const stamp = new Date(now).toISOString();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO review_sources (owner_email, site, source, external_id, label, url, token_enc, seen_json, history_json,
      created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, '[]', '[]', ?, ?) ON CONFLICT(owner_email, site, source) DO UPDATE
      SET external_id = excluded.external_id, label = excluded.label, url = excluded.url, token_enc = excluded.token_enc,
      seen_json = '[]', history_json = '[]', checked_at = NULL, error = NULL, rating = NULL, review_count = NULL,
      updated_at = excluded.updated_at`
  )
    .bind(
      row.owner_email,
      bare(row.site),
      row.source,
      row.external_id,
      row.label || "",
      row.url || "",
      row.token_enc || "",
      stamp,
      stamp
    )
    .run();
}

/** @param {ReviewEnv} env @param {string} ownerEmail @param {unknown} site
 * @param {{ source?: unknown, locationId?: unknown, domain?: unknown, pageId?: unknown }} input @param {ReviewOptions} [options] */
export async function linkReviewSource(env, ownerEmail, site, input, { fetcher = safeFetch, now = Date.now() } = {}) {
  const source = String(input?.source || "");
  if (!Object.hasOwn(REVIEW_SOURCES, source)) throw new ReviewSourceError("Pick Facebook, Tripadvisor or Trustpilot.");
  if (!reviewSourcesOn(env)[source])
    throw new ReviewSourceError(`${SOURCE_NAMES[source]} reviews aren't switched on yet.`, 503);
  /** @type {NewReviewSource} */
  const row = { owner_email: ownerEmail, site, source, external_id: "", token_enc: "" };
  if (source === "tripadvisor") {
    row.external_id = String(input.locationId || "");
    if (!row.external_id) throw new ReviewSourceError("Paste the business's Tripadvisor page address.");
  } else if (source === "trustpilot") {
    const domain = String(input.domain || "");
    if (!domain) throw new ReviewSourceError("Enter the domain your Trustpilot page uses.");
    const unit = await getJson(
      env,
      "trustpilot",
      `${TRUSTPILOT}/find?name=${encodeURIComponent(domain)}`,
      trustpilotInit(env),
      fetcher,
      now
    ).catch((error) => {
      if (error.status === 404) throw new ReviewSourceError(`Trustpilot has no page for ${domain}.`, 404);
      throw error;
    });
    row.external_id = String(unit.id || "");
  } else {
    const pages = await facebookPages(env, ownerEmail);
    const page = pages.find((item) => item.id === String(input.pageId || ""));
    if (!page) throw new ReviewSourceError("Pick one of the Facebook Pages you manage.");
    row.external_id = page.id;
    row.label = page.name;
    row.token_enc = await sealSecret(env, page.token, pageContext(ownerEmail));
  }
  const read = await readSource(env, { ...row, token_enc: row.token_enc }, fetcher, now).catch((error) => {
    if (error.status === 404) throw new ReviewSourceError(`${SOURCE_NAMES[source]} couldn't find that page.`, 404);
    throw error;
  });
  row.label = cleanText(read.label || row.label || "", 160);
  row.url = String(read.url || "").slice(0, 500);
  await saveSource(env, row, now);
  await storeRead(env, { ...row, site: bare(site), seen_json: "[]", history_json: "[]" }, read, now);
  return listReviewSources(env, ownerEmail, site, now);
}

/** @param {ReviewEnv} env @param {string} ownerEmail @param {unknown} site @param {unknown} source */
export async function unlinkReviewSource(env, ownerEmail, site, source) {
  await env.WAITLIST_DB.prepare(`DELETE FROM review_sources WHERE owner_email = ? AND site = ? AND source = ?`)
    .bind(ownerEmail, bare(site), String(source))
    .run();
}

/** @param {ReviewEnv} env @param {{ owner_email: string, site: string, source: string, seen_json: string | null, history_json: string | null, checked_at?: string | null }} row
 * @param {SourceRead} read @param {number} now */
async function storeRead(env, row, read, now) {
  const stamp = new Date(now).toISOString();
  const seen = parseJson(row.seen_json, []);
  const sorted = newLowReviews(read.reviews, seen, { first: !seen.length && !row.checked_at });
  const history = addHistory(parseJson(row.history_json, []), { at: stamp, count: read.count, rating: read.rating });
  await env.WAITLIST_DB.prepare(
    `UPDATE review_sources SET label = COALESCE(NULLIF(?, ''), label), rating = ?, review_count = ?, seen_json = ?,
      history_json = ?, reviews_json = ?, checked_at = ?, error = NULL WHERE owner_email = ? AND site = ? AND source = ?`
  )
    .bind(
      cleanText(read.label || "", 160),
      read.rating,
      read.count,
      JSON.stringify(sorted.ids),
      JSON.stringify(history),
      JSON.stringify((read.reviews || []).slice(0, KEPT_REVIEWS)),
      stamp,
      row.owner_email,
      row.site,
      row.source
    )
    .run();
  return sorted.low.map((/** @type {SourceReview} */ review) => ({ ...review, source: row.source }));
}

/** @param {ReviewEnv} env @param {string} ownerEmail @param {unknown} site @param {ReviewOptions} [options] */
export async function checkReviewSources(env, ownerEmail, site, { fetcher = safeFetch, now = Date.now() } = {}) {
  const dayAgo = new Date(now - DAY_MS + 60_000).toISOString();
  /** @type {D1Result<ReviewSourceRow>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM review_sources WHERE owner_email = ? AND site = ? AND (checked_at IS NULL OR checked_at < ?)`
  )
    .bind(ownerEmail, bare(site), dayAgo)
    .all();
  const low = [];
  for (const row of rows.results || []) {
    if (!reviewSourcesOn(env)[row.source]) {
      await env.WAITLIST_DB.prepare(
        `UPDATE review_sources SET checked_at = ? WHERE owner_email = ? AND site = ? AND source = ?`
      )
        .bind(new Date(now).toISOString(), row.owner_email, row.site, row.source)
        .run();
      continue;
    }
    try {
      low.push(...(await storeRead(env, row, await readSource(env, row, fetcher, now), now)));
    } catch (error) {
      await env.WAITLIST_DB.prepare(
        `UPDATE review_sources SET error = ?, checked_at = ? WHERE owner_email = ? AND site = ? AND source = ?`
      )
        .bind(
          cleanText(/** @type {Error | undefined} */ (error)?.message || "It didn't answer.", 240),
          new Date(now).toISOString(),
          row.owner_email,
          row.site,
          row.source
        )
        .run();
    }
  }
  return low;
}

/** @param {ReviewEnv} env @param {{ redirectUri: string, state: string }} options */
export function facebookAuthorizationUrl(env, { redirectUri, state }) {
  const url = new URL(FACEBOOK_DIALOG);
  url.searchParams.set("client_id", /** @type {string} */ (env.META_APP_ID));
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("state", state);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", FACEBOOK_SCOPES.join(","));
  return url.toString();
}

/** @param {ReviewEnv} env @param {string} ownerEmail @param {OAuthReturn} oauth @param {ReviewFetcher} [fetcher] */
export async function connectFacebook(env, ownerEmail, { code, redirectUri }, fetcher = safeFetch) {
  /** @type {VendorJson} */
  const short = await fetcher(
    `${GRAPH}/oauth/access_token?${new URLSearchParams({
      client_id: /** @type {string} */ (env.META_APP_ID),
      client_secret: /** @type {string} */ (env.META_APP_SECRET),
      redirect_uri: redirectUri,
      code
    })}`
  ).then((response) => response.json());
  if (!short?.access_token) throw new ReviewSourceError("Facebook didn't finish the sign-in.");
  /** @type {VendorJson} */
  const long = await fetcher(
    `${GRAPH}/oauth/access_token?${new URLSearchParams({
      grant_type: "fb_exchange_token",
      client_id: /** @type {string} */ (env.META_APP_ID),
      client_secret: /** @type {string} */ (env.META_APP_SECRET),
      fb_exchange_token: short.access_token
    })}`
  ).then((response) => response.json());
  const userToken = long?.access_token || short.access_token;
  /** @type {VendorJson} */
  const accounts = await fetcher(
    `${GRAPH}/me/accounts?fields=id,name,access_token&limit=100&access_token=${encodeURIComponent(userToken)}`
  ).then((response) => response.json());
  /** @type {FacebookPage[]} */
  const pages = (accounts?.data || [])
    .filter((/** @type {VendorJson} */ page) => page.id && page.access_token)
    .map((/** @type {VendorJson} */ page) => ({
      id: String(page.id),
      name: cleanText(page.name || "", 160),
      token: String(page.access_token)
    }));
  const stamp = new Date().toISOString();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO meta_connections (owner_email, pages_enc, created_at, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(owner_email) DO UPDATE SET pages_enc = excluded.pages_enc, updated_at = excluded.updated_at`
  )
    .bind(ownerEmail, await sealSecret(env, JSON.stringify(pages), pageContext(ownerEmail)), stamp, stamp)
    .run();
  return pages.length;
}

/** @param {ReviewEnv} env @param {string} ownerEmail @returns {Promise<FacebookPage[]>} */
export async function facebookPages(env, ownerEmail) {
  /** @type {{ pages_enc: string } | null} */
  const row = await env.WAITLIST_DB.prepare(`SELECT pages_enc FROM meta_connections WHERE owner_email = ?`)
    .bind(ownerEmail)
    .first();
  if (!row) return [];
  return parseJson((await openSecret(env, row.pages_enc, pageContext(ownerEmail))) || "", []);
}

/** @param {ReviewEnv} env @param {string} ownerEmail */
export async function disconnectFacebook(env, ownerEmail) {
  await env.WAITLIST_DB.prepare(`DELETE FROM meta_connections WHERE owner_email = ?`).bind(ownerEmail).run();
  await env.WAITLIST_DB.prepare(`DELETE FROM review_sources WHERE owner_email = ? AND source = 'facebook'`)
    .bind(ownerEmail)
    .run();
}

/** @param {ReviewEnv} env @param {string} ownerEmail @returns {Promise<TrustpilotConnectionRow | null>} */
async function trustpilotConnection(env, ownerEmail) {
  return env.WAITLIST_DB.prepare(`SELECT * FROM trustpilot_connections WHERE owner_email = ?`).bind(ownerEmail).first();
}

/** @param {ReviewEnv} env @param {{ redirectUri: string, state: string }} options */
export function trustpilotAuthorizationUrl(env, { redirectUri, state }) {
  const url = new URL(TRUSTPILOT_AUTHORIZE);
  url.searchParams.set("client_id", /** @type {string} */ (env.TRUSTPILOT_API_KEY));
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("state", state);
  return url.toString();
}

/** @param {ReviewEnv} env @param {string} ownerEmail @param {VendorJson} payload Trustpilot's token answer @param {number} now */
async function saveTrustpilotTokens(env, ownerEmail, payload, now) {
  if (!payload?.access_token || !payload?.refresh_token)
    throw new ReviewSourceError("Trustpilot didn't finish the sign-in.", 502);
  const stamp = new Date(now).toISOString();
  const expires = new Date(now + Math.max(60, Number(payload.expires_in) || 0) * 1000 - 300_000).toISOString();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO trustpilot_connections (owner_email, token_enc, refresh_enc, expires_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(owner_email) DO UPDATE SET token_enc = excluded.token_enc,
      refresh_enc = excluded.refresh_enc, expires_at = excluded.expires_at, updated_at = excluded.updated_at`
  )
    .bind(
      ownerEmail,
      await sealSecret(env, String(payload.access_token), trustpilotContext(ownerEmail)),
      await sealSecret(env, String(payload.refresh_token), trustpilotContext(ownerEmail)),
      expires,
      stamp,
      stamp
    )
    .run();
  return String(payload.access_token);
}

/** @param {ReviewEnv} env @param {string} path @param {Record<string, string>} params @param {ReviewFetcher} fetcher
 * @returns {Promise<VendorJson>} */
async function trustpilotTokenCall(env, path, params, fetcher) {
  const response = await fetcher(`${TRUSTPILOT_OAUTH}/${path}`, {
    method: "POST",
    headers: {
      authorization: `Basic ${btoa(`${env.TRUSTPILOT_API_KEY}:${env.TRUSTPILOT_API_SECRET}`)}`,
      "content-type": "application/x-www-form-urlencoded"
    },
    body: new URLSearchParams(params).toString()
  });
  return response.ok ? response.json().catch(() => null) : null;
}

/** @param {ReviewEnv} env @param {string} ownerEmail @param {OAuthReturn} oauth @param {ReviewOptions} [options] */
export async function connectTrustpilot(
  env,
  ownerEmail,
  { code, redirectUri },
  { fetcher = safeFetch, now = Date.now() } = {}
) {
  const payload = await trustpilotTokenCall(
    env,
    "accesstoken",
    { grant_type: "authorization_code", code, redirect_uri: redirectUri },
    fetcher
  );
  await saveTrustpilotTokens(env, ownerEmail, payload, now);
}

/** @param {ReviewEnv} env @param {string} ownerEmail */
export async function disconnectTrustpilot(env, ownerEmail) {
  await env.WAITLIST_DB.prepare(`DELETE FROM trustpilot_connections WHERE owner_email = ?`).bind(ownerEmail).run();
}

/** @param {ReviewEnv} env @param {string} ownerEmail @param {ReviewFetcher} fetcher @param {number} now */
async function trustpilotToken(env, ownerEmail, fetcher, now) {
  const row = await trustpilotConnection(env, ownerEmail);
  if (!row) throw new ReviewSourceError("Sign in with Trustpilot to reply to Trustpilot reviews.", 409);
  if (Date.parse(row.expires_at) > now) {
    const token = await openSecret(env, row.token_enc, trustpilotContext(ownerEmail));
    if (token) return token;
  }
  const refresh = await openSecret(env, row.refresh_enc, trustpilotContext(ownerEmail));
  const payload = refresh
    ? await trustpilotTokenCall(env, "refresh", { grant_type: "refresh_token", refresh_token: refresh }, fetcher)
    : null;
  if (!payload?.access_token) {
    await disconnectTrustpilot(env, ownerEmail);
    throw new ReviewSourceError("Your Trustpilot sign-in ran out. Sign in with Trustpilot again to reply.", 409);
  }
  return saveTrustpilotTokens(env, ownerEmail, { refresh_token: refresh, ...payload }, now);
}

/** @param {ReviewEnv} env @param {string} ownerEmail @param {unknown} site
 * @param {{ source?: unknown, reviewId?: unknown, comment?: unknown } | null | undefined} input @param {ReviewOptions} [options] */
export async function replyToSourceReview(
  env,
  ownerEmail,
  site,
  input,
  { fetcher = safeFetch, now = Date.now() } = {}
) {
  const source = String(input?.source || "");
  const reviewId = String(input?.reviewId || "");
  const comment = cleanText(input?.comment || "", 4000);
  if (!comment) throw new ReviewSourceError("Write the reply first.");
  /** @type {ReviewSourceRow | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT * FROM review_sources WHERE owner_email = ? AND site = ? AND source = ?`
  )
    .bind(ownerEmail, bare(site), source)
    .first();
  if (!row) throw new ReviewSourceError("Add that review site first.", 404);
  if (source === "tripadvisor")
    throw new ReviewSourceError("Tripadvisor only takes replies on its own site, from your Management Center.");
  if (
    !replyableId(source, reviewId) ||
    !parseJson(row.reviews_json, []).some((/** @type {SourceReview} */ review) => review.id === reviewId)
  )
    throw new ReviewSourceError("That review isn't in the latest reviews we read.", 404);
  if (source === "facebook") {
    const token = await openSecret(env, row.token_enc, pageContext(ownerEmail));
    if (!token) throw new ReviewSourceError("Reconnect Facebook: the saved Page access can't be read.", 409);
    const response = await fetcher(`${GRAPH}/${encodeURIComponent(reviewId)}/comments`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ message: comment, access_token: token }).toString()
    });
    /** @type {VendorJson} */
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const denied = [10, 200, 190].includes(Number(payload?.error?.code));
      throw new ReviewSourceError(
        denied
          ? "Reconnect Facebook and allow replies, so we can post on your Page."
          : cleanText(payload?.error?.message || `Facebook answered ${response.status}.`, 240),
        denied ? 409 : 502
      );
    }
  } else {
    const token = await trustpilotToken(env, ownerEmail, fetcher, now);
    const response = await fetcher(`${TRUSTPILOT_PRIVATE}/${encodeURIComponent(reviewId)}/reply`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ message: comment })
    });
    if (!response.ok) {
      /** @type {VendorJson} */
      const payload = await response.json().catch(() => ({}));

      throw new ReviewSourceError(
        cleanText(payload?.message || payload?.error || `Trustpilot answered ${response.status}.`, 240),
        response.status === 401 || response.status === 403 ? 409 : 502
      );
    }
  }
  await env.WAITLIST_DB.prepare(
    `INSERT INTO review_source_replies (owner_email, site, source, review_id, reply, posted_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(owner_email, site, source, review_id) DO UPDATE SET reply = excluded.reply, posted_at = excluded.posted_at`
  )
    .bind(ownerEmail, bare(site), source, reviewId, comment, new Date(now).toISOString())
    .run();
  return listReviewSources(env, ownerEmail, site, now);
}
