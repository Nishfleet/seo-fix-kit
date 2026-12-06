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

const TRIPADVISOR = "https://api.content.tripadvisor.com/api/v1/location";
const TRUSTPILOT = "https://api.trustpilot.com/v1/business-units";
const GRAPH = "https://graph.facebook.com/v25.0";
const FACEBOOK_DIALOG = "https://www.facebook.com/v25.0/dialog/oauth";
export const FACEBOOK_CALLBACK_PATH = "/api/review-sources/facebook/callback";
export const FACEBOOK_STATE_COOKIE = "sfk_fb_state";
export const FACEBOOK_SCOPES = ["pages_show_list", "pages_read_engagement", "pages_read_user_content"];
const DAILY_CALLS = { tripadvisor: 150, trustpilot: 500, facebook: 5000 };
const DAY_MS = 86_400_000;
const pageContext = (ownerEmail) => `facebook-page-tokens:${String(ownerEmail).toLowerCase()}`;
export const facebookStateContext = () => "facebook-oauth-state";

export class ReviewSourceError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function vendorFetch(input, init) {
  // eslint-disable-next-line no-restricted-globals -- fixed Tripadvisor, Trustpilot and Facebook Graph API hosts
  return fetch(input, init);
}

const bare = (site) =>
  String(site || "")
    .toLowerCase()
    .replace(/^www\./, "");

export function reviewSourcesOn(env) {
  return {
    facebook: Boolean(env.META_APP_ID && env.META_APP_SECRET),
    tripadvisor: Boolean(env.TRIPADVISOR_API_KEY),
    trustpilot: Boolean(env.TRUSTPILOT_API_KEY)
  };
}

async function takeCall(env, source, now) {
  const day = new Date(now).toISOString().slice(0, 10);
  const cap = Number(env[`${source.toUpperCase()}_DAILY_CALLS`] || DAILY_CALLS[source]);
  const row = await env.WAITLIST_DB.prepare(
    `INSERT INTO review_source_calls (day, source, calls) VALUES (?, ?, 1) ON CONFLICT(day, source) DO UPDATE SET
      calls = calls + 1 WHERE calls < ? RETURNING calls`
  )
    .bind(day, source, cap)
    .first();
  if (!row)
    throw new ReviewSourceError(`${REVIEW_SOURCES[source]} checks are used up for today. They resume tomorrow.`, 429);
}

async function getJson(env, source, url, init, fetcher, now) {
  await takeCall(env, source, now);
  const response = await fetcher(url, init);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      payload?.error?.message || payload?.message || `${REVIEW_SOURCES[source]} answered ${response.status}.`;
    throw new ReviewSourceError(cleanText(message, 240), response.status === 404 ? 404 : 502);
  }
  return payload;
}

const tripadvisorUrl = (env, id, rest) =>
  `${TRIPADVISOR}/${encodeURIComponent(id)}/${rest}?key=${encodeURIComponent(env.TRIPADVISOR_API_KEY)}&language=en`;
const trustpilotInit = (env) => ({ headers: { apikey: env.TRUSTPILOT_API_KEY } });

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

export async function listReviewSources(env, ownerEmail, site, now = Date.now()) {
  const rows = await env.WAITLIST_DB.prepare(`SELECT * FROM review_sources WHERE owner_email = ? AND site = ?`)
    .bind(ownerEmail, bare(site))
    .all();
  return (rows.results || []).map((row) => {
    const history = parseJson(row.history_json, []);
    return {
      source: row.source,
      label: row.label,
      url: row.url,
      rating: row.rating,
      count: row.review_count,
      velocity: sourceVelocity(history, now),
      checkedAt: row.checked_at || "",
      error: row.error || ""
    };
  });
}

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

export async function linkReviewSource(env, ownerEmail, site, input, { fetcher = vendorFetch, now = Date.now() } = {}) {
  const source = String(input?.source || "");
  if (!Object.hasOwn(REVIEW_SOURCES, source)) throw new ReviewSourceError("Pick Facebook, Tripadvisor or Trustpilot.");
  if (!reviewSourcesOn(env)[source])
    throw new ReviewSourceError(`${REVIEW_SOURCES[source]} reviews aren't switched on yet.`, 503);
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
    if (error.status === 404) throw new ReviewSourceError(`${REVIEW_SOURCES[source]} couldn't find that page.`, 404);
    throw error;
  });
  row.label = cleanText(read.label || row.label || "", 160);
  row.url = String(read.url || "").slice(0, 500);
  await saveSource(env, row, now);
  await storeRead(env, { ...row, site: bare(site), seen_json: "[]", history_json: "[]" }, read, now);
  return listReviewSources(env, ownerEmail, site, now);
}

export async function unlinkReviewSource(env, ownerEmail, site, source) {
  await env.WAITLIST_DB.prepare(`DELETE FROM review_sources WHERE owner_email = ? AND site = ? AND source = ?`)
    .bind(ownerEmail, bare(site), String(source))
    .run();
}

async function storeRead(env, row, read, now) {
  const stamp = new Date(now).toISOString();
  const seen = parseJson(row.seen_json, []);
  const sorted = newLowReviews(read.reviews, seen, { first: !seen.length && !row.checked_at });
  const history = addHistory(parseJson(row.history_json, []), { at: stamp, count: read.count, rating: read.rating });
  await env.WAITLIST_DB.prepare(
    `UPDATE review_sources SET label = COALESCE(NULLIF(?, ''), label), rating = ?, review_count = ?, seen_json = ?,
      history_json = ?, checked_at = ?, error = NULL WHERE owner_email = ? AND site = ? AND source = ?`
  )
    .bind(
      cleanText(read.label || "", 160),
      read.rating,
      read.count,
      JSON.stringify(sorted.ids),
      JSON.stringify(history),
      stamp,
      row.owner_email,
      row.site,
      row.source
    )
    .run();
  return sorted.low.map((review) => ({ ...review, source: row.source }));
}

export async function checkReviewSources(env, ownerEmail, site, { fetcher = vendorFetch, now = Date.now() } = {}) {
  const dayAgo = new Date(now - DAY_MS + 60_000).toISOString();
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM review_sources WHERE owner_email = ? AND site = ? AND (checked_at IS NULL OR checked_at < ?)`
  )
    .bind(ownerEmail, bare(site), dayAgo)
    .all();
  const low = [];
  for (const row of rows.results || []) {
    if (!reviewSourcesOn(env)[row.source]) continue;
    try {
      low.push(...(await storeRead(env, row, await readSource(env, row, fetcher, now), now)));
    } catch (error) {
      await env.WAITLIST_DB.prepare(
        `UPDATE review_sources SET error = ?, checked_at = ? WHERE owner_email = ? AND site = ? AND source = ?`
      )
        .bind(
          cleanText(error?.message || "It didn't answer.", 240),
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

export function facebookAuthorizationUrl(env, { redirectUri, state }) {
  const url = new URL(FACEBOOK_DIALOG);
  url.searchParams.set("client_id", env.META_APP_ID);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("state", state);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", FACEBOOK_SCOPES.join(","));
  return url.toString();
}

export async function connectFacebook(env, ownerEmail, { code, redirectUri }, fetcher = vendorFetch) {
  const short = await fetcher(
    `${GRAPH}/oauth/access_token?${new URLSearchParams({
      client_id: env.META_APP_ID,
      client_secret: env.META_APP_SECRET,
      redirect_uri: redirectUri,
      code
    })}`
  ).then((response) => response.json());
  if (!short?.access_token) throw new ReviewSourceError("Facebook didn't finish the sign-in.");
  const long = await fetcher(
    `${GRAPH}/oauth/access_token?${new URLSearchParams({
      grant_type: "fb_exchange_token",
      client_id: env.META_APP_ID,
      client_secret: env.META_APP_SECRET,
      fb_exchange_token: short.access_token
    })}`
  ).then((response) => response.json());
  const userToken = long?.access_token || short.access_token;
  const accounts = await fetcher(
    `${GRAPH}/me/accounts?fields=id,name,access_token&limit=100&access_token=${encodeURIComponent(userToken)}`
  ).then((response) => response.json());
  const pages = (accounts?.data || [])
    .filter((page) => page.id && page.access_token)
    .map((page) => ({ id: String(page.id), name: cleanText(page.name || "", 160), token: String(page.access_token) }));
  const stamp = new Date().toISOString();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO meta_connections (owner_email, pages_enc, created_at, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(owner_email) DO UPDATE SET pages_enc = excluded.pages_enc, updated_at = excluded.updated_at`
  )
    .bind(ownerEmail, await sealSecret(env, JSON.stringify(pages), pageContext(ownerEmail)), stamp, stamp)
    .run();
  return pages.length;
}

export async function facebookPages(env, ownerEmail) {
  const row = await env.WAITLIST_DB.prepare(`SELECT pages_enc FROM meta_connections WHERE owner_email = ?`)
    .bind(ownerEmail)
    .first();
  if (!row) return [];
  return parseJson((await openSecret(env, row.pages_enc, pageContext(ownerEmail))) || "", []);
}

export async function disconnectFacebook(env, ownerEmail) {
  await env.WAITLIST_DB.prepare(`DELETE FROM meta_connections WHERE owner_email = ?`).bind(ownerEmail).run();
  await env.WAITLIST_DB.prepare(`DELETE FROM review_sources WHERE owner_email = ? AND source = 'facebook'`)
    .bind(ownerEmail)
    .run();
}
