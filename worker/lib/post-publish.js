import * as postStack from "../../shared/post-stack.js";
import { cleanText } from "../../shared/text.js";
import { accessTokenFor, googleConfigured, grantedScopes, loadGoogleConnection } from "./google.js";
import { paidPlanKey } from "./spend-budget.js";
import { openJson, sealJson, secretBoxConfigured, signState, verifyState } from "./secret-box.js";
import { safeFetch } from "../../shared/url-safety.js";

const TIMEOUT_MS = 20_000;
const GITHUB_API = "https://api.github.com";
const DRIVE_UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
const DRIVE_API = "https://www.googleapis.com/drive/v3/files";
const LINKEDIN_AUTH = "https://www.linkedin.com/oauth/v2/authorization";
const LINKEDIN_TOKEN = "https://www.linkedin.com/oauth/v2/accessToken";
const LINKEDIN_USERINFO = "https://api.linkedin.com/v2/userinfo";
const LINKEDIN_POSTS = "https://api.linkedin.com/rest/posts";
export const LINKEDIN_CALLBACK_PATH = "/api/post-publish/linkedin/callback";
const DEFAULT_LINKEDIN_VERSION = "202607";

/** @typedef {(input: string, init?: RequestInit) => Promise<Response>} PublishFetcher */
/** @typedef {{ fetcher?: PublishFetcher, now?: number }} PublishOptions */
/** @typedef {{ channel: string, title: string, body: string, status: string, postUrl: string | null, fileName?: string }} PublishPost */
/** @typedef {{ token?: string, author?: string }} PublishSecret The sealed secret saved for a channel */
/** @typedef {{ channel: string, secret_enc: string, account_label: string, expires_at: string | null, status: string }} PublishAccountRow */

export class PublishError extends Error {
  /** @param {string} message @param {number} status @param {string} code @param {Record<string, unknown>} [extra] */
  constructor(message, status, code, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

/** @type {PublishFetcher} */
function vendorFetch(input, init) {
  return safeFetch(input, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
}

/** @param {string} ownerEmail @param {string} channel */
const context = (ownerEmail, channel) => `post-publish:${channel}:${String(ownerEmail).toLowerCase()}`;

/** @param {Partial<Env> | null | undefined} env */
export const linkedinConfigured = (env) => Boolean(env?.LINKEDIN_CLIENT_ID && env?.LINKEDIN_CLIENT_SECRET);

/** @param {Env} env @param {string} ownerEmail @param {string} channel @returns {Promise<PublishAccountRow | null>} */
async function loadAccount(env, ownerEmail, channel) {
  return env.WAITLIST_DB.prepare(
    `SELECT channel, secret_enc, account_label, expires_at, status FROM post_publish_accounts
      WHERE owner_email = ? AND channel = ?`
  )
    .bind(ownerEmail, channel)
    .first();
}

/** @param {Env} env @param {string} ownerEmail @param {string} channel @param {PublishSecret} secret @param {string} label @param {string | null} [expiresAt] @param {number} [now] */
async function saveAccount(env, ownerEmail, channel, secret, label, expiresAt = null, now = Date.now()) {
  const stamp = new Date(now).toISOString();
  const sealed = await sealJson(env, secret, context(ownerEmail, channel));
  await env.WAITLIST_DB.prepare(
    `INSERT INTO post_publish_accounts (owner_email, channel, secret_enc, account_label, expires_at, status, created_at,
      updated_at) VALUES (?, ?, ?, ?, ?, 'active', ?, ?)
      ON CONFLICT(owner_email, channel) DO UPDATE SET secret_enc = excluded.secret_enc,
        account_label = excluded.account_label, expires_at = excluded.expires_at, status = 'active',
        updated_at = excluded.updated_at`
  )
    .bind(ownerEmail, channel, sealed, cleanText(label, 120), expiresAt, stamp, stamp)
    .run();
}

/** @param {Env} env @param {string} ownerEmail @param {string} channel */
async function markBroken(env, ownerEmail, channel) {
  await env.WAITLIST_DB.prepare(
    `UPDATE post_publish_accounts SET status = 'needs-reconnect', updated_at = ? WHERE owner_email = ? AND channel = ?`
  )
    .bind(new Date().toISOString(), ownerEmail, channel)
    .run();
}

/** @param {Env} env @param {string} ownerEmail @param {unknown} channel */
export async function deletePublishAccount(env, ownerEmail, channel) {
  await env.WAITLIST_DB.prepare(`DELETE FROM post_publish_accounts WHERE owner_email = ? AND channel = ?`)
    .bind(ownerEmail, String(channel || ""))
    .run();
}

/** @param {Env} env @param {string} ownerEmail @param {number} [now] */
export async function publishStatus(env, ownerEmail, now = Date.now()) {
  /** @type {D1Result<{ channel: string, account_label: string, expires_at: string | null, status: string }>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT channel, account_label, expires_at, status FROM post_publish_accounts WHERE owner_email = ?`
  )
    .bind(ownerEmail)
    .all();
  const byChannel = new Map((rows.results || []).map((row) => [row.channel, row]));
  const account = (/** @type {string} */ channel) => {
    const row = byChannel.get(channel);
    const expired = row?.expires_at && Date.parse(row.expires_at) <= now;
    return row
      ? {
          connected: row.status === "active" && !expired,
          account: row.account_label,
          expiresAt: row.expires_at || null
        }
      : { connected: false, account: "", expiresAt: null };
  };
  const google = googleConfigured(env) ? await loadGoogleConnection(env, ownerEmail).catch(() => null) : null;
  return {
    github_gist: { available: secretBoxConfigured(env), how: "token", ...account("github_gist") },
    google_doc: {
      available: googleConfigured(env),
      how: "google",
      connected: Boolean(google && google.status === "active" && grantedScopes(google.scopes).docs),
      account: google?.google_email || "",
      expiresAt: null
    },
    linkedin: { available: linkedinConfigured(env) && secretBoxConfigured(env), how: "oauth", ...account("linkedin") }
  };
}

/** @param {Env} env @param {string} ownerEmail @param {unknown} tokenInput @param {PublishOptions} [options] */
export async function saveGistToken(env, ownerEmail, tokenInput, { fetcher = vendorFetch, now = Date.now() } = {}) {
  const token = String(tokenInput || "").trim();
  if (!/^(ghp_[A-Za-z0-9]{20,}|gho_[A-Za-z0-9]{20,})$/.test(token))
    throw new PublishError("Paste a classic GitHub token that starts with ghp_.", 400, "BAD_TOKEN");
  if (!secretBoxConfigured(env)) throw new PublishError("Publishing isn't set up on this server yet.", 503, "OFF");
  const response = await fetcher(`${GITHUB_API}/user`, {
    headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "seofixkit" }
  });
  if (!response.ok) throw new PublishError("GitHub didn't accept that token.", 400, "BAD_TOKEN");
  if (!postStack.gistTokenScopesOk(response.headers.get("x-oauth-scopes")))
    throw new PublishError(
      "Make a token with only the gist scope ticked. We don't take tokens that can touch your code.",
      400,
      "TOO_MANY_SCOPES"
    );
  const user = await response.json().catch(() => ({}));
  await saveAccount(env, ownerEmail, "github_gist", { token }, user?.login || "GitHub", null, now);
  return { account: cleanText(user?.login || "GitHub", 120) };
}

/** @param {Env} env @param {string} ownerEmail @param {string} origin @param {string} [returnTo] */
export async function linkedinConnectUrl(env, ownerEmail, origin, returnTo = "/beta/reports") {
  if (!linkedinConfigured(env) || !secretBoxConfigured(env))
    throw new PublishError("LinkedIn publishing isn't set up on this server yet.", 503, "LINKEDIN_OFF");
  const state = await signState(env, { ownerEmail, purpose: "post-publish-linkedin", returnTo }, 600);
  const url = new URL(LINKEDIN_AUTH);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: String(env.LINKEDIN_CLIENT_ID),
    redirect_uri: `${origin}${LINKEDIN_CALLBACK_PATH}`,
    state,
    scope: "openid profile w_member_social"
  }).toString();
  return url.href;
}

/** @param {Env} env @param {{ code: unknown, state: unknown, origin: string }} callback @param {PublishOptions} [options] */
export async function finishLinkedinConnect(
  env,
  { code, state, origin },
  { fetcher = vendorFetch, now = Date.now() } = {}
) {
  const payload = await verifyState(env, state, now);
  const ownerEmail = String(payload?.ownerEmail || "");
  if (!payload || payload.purpose !== "post-publish-linkedin" || !ownerEmail)
    throw new PublishError("That LinkedIn sign-in expired. Try again.", 400, "BAD_STATE");
  const tokenResponse = await fetcher(LINKEDIN_TOKEN, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: String(code || ""),
      redirect_uri: `${origin}${LINKEDIN_CALLBACK_PATH}`,
      client_id: String(env.LINKEDIN_CLIENT_ID),
      client_secret: String(env.LINKEDIN_CLIENT_SECRET)
    }).toString()
  });
  const token = tokenResponse.ok ? await tokenResponse.json().catch(() => null) : null;
  if (!token?.access_token) throw new PublishError("LinkedIn didn't finish the sign-in.", 502, "LINKEDIN_TOKEN");
  const infoResponse = await fetcher(LINKEDIN_USERINFO, { headers: { authorization: `Bearer ${token.access_token}` } });
  const info = infoResponse.ok ? await infoResponse.json().catch(() => null) : null;
  if (!info?.sub) throw new PublishError("LinkedIn didn't say who signed in.", 502, "LINKEDIN_USER");
  const expiresAt = new Date(now + Number(token.expires_in || 0) * 1000).toISOString();
  await saveAccount(
    env,
    ownerEmail,
    "linkedin",
    { token: token.access_token, author: `urn:li:person:${info.sub}` },
    info.name || "LinkedIn",
    expiresAt,
    now
  );
  return { returnTo: String(payload.returnTo || "") };
}

/** @param {Env} env @param {string} ownerEmail @param {string} channel @param {number} now */
async function secretFor(env, ownerEmail, channel, now) {
  const row = await loadAccount(env, ownerEmail, channel);
  if (!row || row.status !== "active" || (row.expires_at && Date.parse(row.expires_at) <= now)) return null;
  return /** @type {Promise<PublishSecret | null>} */ (
    openJson(env, row.secret_enc, context(ownerEmail, channel)).catch(() => null)
  );
}

/** @param {string} channel */
const notConnected = (channel) =>
  new PublishError(
    /** @type {Record<string, string | undefined>} */ ({
      github_gist: "Connect GitHub first: paste a token with only the gist scope.",
      linkedin: "Connect LinkedIn first.",
      google_doc: "Allow SEO Fix Kit to create Google Docs first."
    })[channel] || "That channel can't be published from here.",
    409,
    "NOT_CONNECTED",
    { channel }
  );

/** @param {Env} env @param {string} ownerEmail @param {PublishPost} post @param {PublishFetcher} fetcher @param {number} now */
async function publishGist(env, ownerEmail, post, fetcher, now) {
  const secret = await secretFor(env, ownerEmail, "github_gist", now);
  if (!secret?.token) throw notConnected("github_gist");
  const response = await fetcher(`${GITHUB_API}/gists`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${secret.token}`,
      accept: "application/vnd.github+json",
      "content-type": "application/json",
      "user-agent": "seofixkit"
    },
    body: JSON.stringify({
      description: post.title,
      public: true,
      files: { [post.fileName || "guide.md"]: { content: post.body } }
    })
  });
  if (response.status === 401) {
    await markBroken(env, ownerEmail, "github_gist");
    throw notConnected("github_gist");
  }
  const gist = response.ok ? await response.json().catch(() => null) : null;
  if (!gist?.html_url) throw new PublishError("GitHub didn't create the gist. Try again.", 502, "PUBLISH_FAILED");
  return gist.html_url;
}

/** @param {Env} env @param {string} ownerEmail @param {PublishPost} post @param {PublishFetcher} fetcher */
async function publishGoogleDoc(env, ownerEmail, post, fetcher) {
  const connection = googleConfigured(env) ? await loadGoogleConnection(env, ownerEmail) : null;
  if (!connection || connection.status !== "active" || !grantedScopes(connection.scopes).docs)
    throw notConnected("google_doc");
  const accessToken = await accessTokenFor(env, connection).catch(() => null);
  if (!accessToken) throw notConnected("google_doc");
  const auth = { authorization: `Bearer ${accessToken}` };
  const boundary = `sfk${crypto.randomUUID().replace(/-/g, "")}`;
  const body = [
    `--${boundary}`,
    "Content-Type: application/json; charset=UTF-8",
    "",
    JSON.stringify({ name: post.title, mimeType: "application/vnd.google-apps.document" }),
    `--${boundary}`,
    "Content-Type: text/html; charset=UTF-8",
    "",
    postStack.markdownToHtml(post.body, post.title),
    `--${boundary}--`
  ].join("\r\n");
  const created = await fetcher(`${DRIVE_UPLOAD}?uploadType=multipart&fields=id`, {
    method: "POST",
    headers: { ...auth, "content-type": `multipart/related; boundary=${boundary}` },
    body
  });
  const file = created.ok ? await created.json().catch(() => null) : null;
  if (!file?.id) throw new PublishError("Google didn't create the doc. Try again.", 502, "PUBLISH_FAILED");
  const id = encodeURIComponent(file.id);
  await fetcher(`${DRIVE_API}/${id}/permissions`, {
    method: "POST",
    headers: { ...auth, "content-type": "application/json" },
    body: JSON.stringify({ role: "reader", type: "anyone" })
  });
  const revisions = await fetcher(`${DRIVE_API}/${id}/revisions?fields=revisions(id)`, { headers: auth });
  const list = revisions.ok ? (await revisions.json().catch(() => null))?.revisions || [] : [];
  const head = list.at(-1)?.id;
  if (head) {
    const published = await fetcher(`${DRIVE_API}/${id}/revisions/${encodeURIComponent(head)}`, {
      method: "PATCH",
      headers: { ...auth, "content-type": "application/json" },
      body: JSON.stringify({ published: true, publishAuto: true, publishedOutsideDomain: true })
    });
    if (published.ok) return `https://docs.google.com/document/d/${file.id}/pub`;
  }
  return `https://docs.google.com/document/d/${file.id}/edit`;
}

/** @param {Env} env @param {string} ownerEmail @param {PublishPost} post @param {PublishFetcher} fetcher @param {number} now */
async function publishLinkedin(env, ownerEmail, post, fetcher, now) {
  const secret = await secretFor(env, ownerEmail, "linkedin", now);
  if (!secret?.token || !secret.author) throw notConnected("linkedin");
  const response = await fetcher(LINKEDIN_POSTS, {
    method: "POST",
    headers: {
      authorization: `Bearer ${secret.token}`,
      "content-type": "application/json",
      "linkedin-version": cleanText(env.LINKEDIN_API_VERSION || "", 6) || DEFAULT_LINKEDIN_VERSION,
      "x-restli-protocol-version": "2.0.0"
    },
    body: JSON.stringify({
      author: secret.author,
      commentary: postStack.linkedinCommentary(post.body),
      visibility: "PUBLIC",
      distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
      lifecycleState: "PUBLISHED",
      isReshareDisabledByAuthor: false
    })
  });
  if (response.status === 401) {
    await markBroken(env, ownerEmail, "linkedin");
    throw notConnected("linkedin");
  }
  const urn = response.headers.get("x-restli-id") || "";
  if (!response.ok || !urn.startsWith("urn:li:"))
    throw new PublishError("LinkedIn didn't publish the post. Try again.", 502, "PUBLISH_FAILED");
  return `https://www.linkedin.com/feed/update/${urn}/`;
}

/** @param {Env} env @param {{ ownerEmail: string, accessMode: unknown, reportId?: string, post: PublishPost }} publish @param {PublishOptions} [options] @returns {Promise<string>} the published post's URL */
export async function publishToChannel(
  env,
  { ownerEmail, accessMode, reportId = "", post },
  { fetcher = vendorFetch, now = Date.now() } = {}
) {
  if (!(await paidPlanKey(env, ownerEmail, accessMode, reportId ? { reportId } : null)))
    throw new PublishError(
      "Publishing comes with Pro and Agency Workspace, or with a Fix Pack for 30 days on its site.",
      402,
      "PAID_FEATURE_LOCKED"
    );
  if (post.status === "posted" && post.postUrl)
    throw new PublishError("This post is already live.", 409, "ALREADY_POSTED", { postUrl: post.postUrl });
  if (post.channel === "github_gist") return publishGist(env, ownerEmail, post, fetcher, now);
  if (post.channel === "google_doc") return publishGoogleDoc(env, ownerEmail, post, fetcher);
  if (post.channel === "linkedin") return publishLinkedin(env, ownerEmail, post, fetcher, now);
  throw new PublishError(
    "This channel doesn't allow publishing from other apps. Use Copy text.",
    400,
    "NOT_PUBLISHABLE"
  );
}
