import { registrableDomain } from "../../shared/link-graph.js";
import {
  DAILY_SEND_CAP,
  base64Url,
  cleanBody,
  followUpPlan,
  followUpSubject,
  isEmail,
  disposableAddress,
  mimeMessage,
  replyFromThread,
  threadOutcome,
  unfilledFields
} from "../../shared/outreach-mail.js";
import { cleanText } from "../../shared/text.js";
import { classifyReply, replySnippet } from "../../shared/outreach-replies.js";
import { optOutReply } from "../../shared/do-not-contact.js";
import { addDoNotContact, contactedElsewhere, doNotContactMatch, DO_NOT_CONTACT_STOP } from "./do-not-contact.js";
import { openSecret, sealSecret, sealingConfigured } from "./google.js";
import { saveOutreach } from "./link-opportunities.js";
import { SUBSCRIPTION_OWNERS_SQL } from "./paid-features.js";
import { safeFetch } from "../../shared/url-safety.js";

/** @typedef {Env & { MAIL_GMAIL_READ?: string, MAIL_MICROSOFT_CLIENT_ID?: string, MAIL_MICROSOFT_CLIENT_SECRET?: string }} MailEnv The bindings this file reads; the mailbox keys are settings Env does not list yet */
/** @typedef {any} MailJson A Gmail, Microsoft Graph, OAuth token or DNS-over-HTTPS answer (vendor JSON) */
/** @typedef {(input: string, init?: RequestInit) => Promise<Response>} MailFetcher */
/** @typedef {"google" | "microsoft"} MailProvider */
/** @typedef {{ owner_email: string, provider: string, mail_email: string, can_read: number, refresh_token_enc: string, status: string, last_error: string | null, last_used_at?: string | null, created_at: string, updated_at: string }} MailConnectionRow A mail_connections row */
/** @typedef {{ to: string, subject: string, body: string, threadId?: string, replyTo?: { providerMessageId: string, rfcMessageId: string } | null }} OutgoingMail */
/** @typedef {{ messageId: string, threadId: string, rfcMessageId: string }} SentMail */
/** @typedef {{ from: string, subject: string, snippet: string }} ThreadMessage */
/** @typedef {{ token: string, connection: MailConnectionRow }} Mailbox */
/** @typedef {{ id: string, owner_email: string, site_domain: string, prospect_domain: string, to_email: string, thread_id: string }} OpenThreadRow The first sent message of a prospect that may have replied */
/** @typedef {OpenThreadRow & { subject: string, body: string, step: number, status: string, send_at: string }} DueMessageRow A scheduled follow-up */
/** @typedef {{ optedOut: string, replied?: undefined } | { replied: string, optedOut?: undefined }} ReplyFound */
/** @typedef {"bounced" | ReplyFound | null} ProspectReply */
/** @typedef {{ ownerEmail: string, site: string, prospect: string, to: string, subject: string, body: string, step: number, provider: string, messageId?: string, threadId?: string, rfcMessageId?: string, status: string, sendAt: string, sentAt?: string, error?: string, createdAt: string }} NewMessage */

export const MAIL_CALLBACK_PATH = "/api/outreach/mailbox/callback";
export const MAIL_STATE_COOKIE = "sfk_mail_state";
const GMAIL_SEND = "https://www.googleapis.com/auth/gmail.send";
const GMAIL_METADATA = "https://www.googleapis.com/auth/gmail.metadata";
/** @param {MailEnv | null | undefined} env */
export const gmailScopes = (env) => [
  "openid",
  "email",
  GMAIL_SEND,
  ...(String(env?.MAIL_GMAIL_READ || "").toLowerCase() === "true" ? [GMAIL_METADATA] : [])
];
export const OUTLOOK_SCOPES = ["openid", "email", "offline_access", "User.Read", "Mail.Send", "Mail.ReadWrite"];

const GOOGLE_AUTH = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";
const GMAIL_API = "https://gmail.googleapis.com/gmail/v1/users/me";
const MS_AUTH = "https://login.microsoftonline.com/common/oauth2/v2.0/authorize";
const MS_TOKEN = "https://login.microsoftonline.com/common/oauth2/v2.0/token";
const GRAPH = "https://graph.microsoft.com/v1.0/me";
const TIMEOUT_MS = 20_000;
const FOLLOW_UPS_PER_RUN = 50;
const REPLY_CHECKS_PER_RUN = 60;
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const STALE_FOLLOW_UP_DAYS = 14;
export const PAUSED_REASON = "Waiting for you to reconnect your mailbox.";
export const PLAN_REASON = "Follow-ups are paused until Pro or Agency Workspace is active again.";
export const CAP_REASON = "Held back by the daily sending limit. It goes out when a slot frees up.";
const STALE_REASON = "Too late to follow up, so it was not sent.";
const BOUNCE_REASON = "The address bounced, so the follow-ups were stopped. Find another contact.";
const DOH = "https://cloudflare-dns.com/dns-query";
const DNS_TIMEOUT_MS = 5_000;

export class MailError extends Error {
  /** @param {string} message @param {string} [code] */
  constructor(message, code = "") {
    super(message);
    this.code = code;
  }
}

/** @param {MailEnv} env */
const microsoftClient = (env) => ({
  id: String(env.MAIL_MICROSOFT_CLIENT_ID || env.MICROSOFT_ADS_CLIENT_ID || ""),
  secret: String(env.MAIL_MICROSOFT_CLIENT_SECRET || env.MICROSOFT_ADS_CLIENT_SECRET || "")
});

/** @param {MailEnv} env */
export function mailProvidersOn(env) {
  const sealing = sealingConfigured(env);
  const microsoft = microsoftClient(env);
  return {
    google: Boolean(sealing && env.GOOGLE_OAUTH_CLIENT_ID && env.GOOGLE_OAUTH_CLIENT_SECRET),
    microsoft: Boolean(sealing && microsoft.id && microsoft.secret)
  };
}

/** @param {unknown} ownerEmail */
export const tokenContext = (ownerEmail) => `mail-refresh-token:${String(ownerEmail).toLowerCase()}`;
export const mailStateContext = () => "mail-oauth-state";

/** @param {MailEnv} env @param {string} provider @param {{ redirectUri: string, state: string, challenge: string, loginHint?: string }} request */
export function mailAuthorizationUrl(env, provider, { redirectUri, state, challenge, loginHint = "" }) {
  const google = provider === "google";
  const url = new URL(google ? GOOGLE_AUTH : MS_AUTH);
  url.search = new URLSearchParams({
    client_id: google ? String(env.GOOGLE_OAUTH_CLIENT_ID || "") : microsoftClient(env).id,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: (google ? gmailScopes(env) : OUTLOOK_SCOPES).join(" "),
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    ...(google ? { access_type: "offline", prompt: "consent" } : { response_mode: "query", prompt: "select_account" }),
    ...(loginHint ? { login_hint: loginHint } : {})
  }).toString();
  return url.toString();
}

/** @param {MailFetcher} fetcher @param {string} url @param {RequestInit} [init] @returns {Promise<MailJson>} */
async function call(fetcher, url, init = {}) {
  let response;
  try {
    response = await fetcher(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new MailError("The mailbox did not answer. Try again.", "network");
  }
  /** @type {MailJson} */
  const payload = response.status === 202 || response.status === 204 ? {} : await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = String(payload?.error?.code || payload?.error?.status || payload?.error || "");
    const message = cleanText(
      payload?.error?.message || payload?.error_description || `The mailbox answered ${response.status}.`,
      240
    );
    throw new MailError(message, code || String(response.status));
  }
  return payload;
}

/** @param {MailEnv} env @param {string} provider @param {Record<string, string>} params @param {MailFetcher} fetcher */
async function tokenRequest(env, provider, params, fetcher) {
  const google = provider === "google";
  const client = google
    ? { id: String(env.GOOGLE_OAUTH_CLIENT_ID || ""), secret: String(env.GOOGLE_OAUTH_CLIENT_SECRET || "") }
    : microsoftClient(env);
  return call(fetcher, google ? GOOGLE_TOKEN : MS_TOKEN, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: client.id,
      client_secret: client.secret,
      ...(google ? {} : { scope: OUTLOOK_SCOPES.join(" ") }),
      ...params
    }).toString()
  });
}

/** @param {unknown} idToken */
function idTokenEmail(idToken) {
  try {
    const part = String(idToken || "").split(".")[1] || "";
    const claims = JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/")));
    return cleanText(claims.email || claims.preferred_username || "", 200).toLowerCase();
  } catch {
    return "";
  }
}

/** @param {MailEnv} env @param {string} provider @param {{ code: string, verifier: string, redirectUri: string }} grant @param {MailFetcher} [fetcher] */
export async function exchangeMailCode(env, provider, { code, verifier, redirectUri }, fetcher = safeFetch) {
  const payload = await tokenRequest(
    env,
    provider,
    { grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: redirectUri },
    fetcher
  );
  const scope = String(payload.scope || "");
  if (provider === "google" && !scope.split(/\s+/).includes(GMAIL_SEND)) {
    throw new MailError("Tick “Send email on your behalf” on Google's screen to send from Gmail.", "scope");
  }
  return {
    refreshToken: String(payload.refresh_token || ""),
    email: idTokenEmail(payload.id_token),
    canRead: provider === "microsoft" || scope.split(/\s+/).includes(GMAIL_METADATA)
  };
}

/** @param {MailEnv} env @param {string} ownerEmail @returns {Promise<MailConnectionRow | null>} */
export function loadMailConnection(env, ownerEmail) {
  return env.WAITLIST_DB.prepare(`SELECT * FROM mail_connections WHERE owner_email = ? LIMIT 1`)
    .bind(ownerEmail)
    .first();
}

/** @param {MailEnv} env @param {string} ownerEmail @param {string} provider @param {{ refreshToken: string, email: string, canRead?: boolean }} connection */
export async function saveMailConnection(env, ownerEmail, provider, { refreshToken, email, canRead = false }) {
  const now = new Date().toISOString();
  const sealed = await sealSecret(env, refreshToken, tokenContext(ownerEmail));
  await env.WAITLIST_DB.prepare(
    `INSERT INTO mail_connections (owner_email, provider, mail_email, can_read, refresh_token_enc, status, last_error,
      created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'active', NULL, ?, ?) ON CONFLICT(owner_email) DO UPDATE SET
      provider = excluded.provider, mail_email = excluded.mail_email, can_read = excluded.can_read,
      refresh_token_enc = excluded.refresh_token_enc, status = 'active', last_error = NULL,
      updated_at = excluded.updated_at`
  )
    .bind(ownerEmail, provider, email, canRead ? 1 : 0, sealed, now, now)
    .run();
  await env.WAITLIST_DB.prepare(
    `UPDATE outreach_messages SET error = NULL WHERE owner_email = ? AND status = 'scheduled' AND error = ?`
  )
    .bind(ownerEmail, PAUSED_REASON)
    .run();
}

/** @param {MailEnv} env @param {string} ownerEmail */
export async function deleteMailConnection(env, ownerEmail) {
  await env.WAITLIST_DB.prepare(`DELETE FROM mail_connections WHERE owner_email = ?`).bind(ownerEmail).run();
  await env.WAITLIST_DB.prepare(
    `UPDATE outreach_messages SET status = 'cancelled', error = 'Mailbox disconnected.' WHERE owner_email = ? AND
      status = 'scheduled'`
  )
    .bind(ownerEmail)
    .run();
}

/** @param {MailEnv} env @param {MailConnectionRow} connection @param {MailFetcher} fetcher @returns {Promise<string>} */
async function accessToken(env, connection, fetcher) {
  const refreshToken = await openSecret(env, connection.refresh_token_enc, tokenContext(connection.owner_email));
  let reason = "The saved mailbox sign-in can no longer be read. Reconnect your mailbox.";
  if (refreshToken) {
    try {
      const payload = await tokenRequest(
        env,
        connection.provider,
        { grant_type: "refresh_token", refresh_token: refreshToken },
        fetcher
      );
      const rotated = payload.refresh_token && payload.refresh_token !== refreshToken;
      const sealed = rotated
        ? await sealSecret(env, payload.refresh_token, tokenContext(connection.owner_email))
        : null;
      await env.WAITLIST_DB.prepare(
        `UPDATE mail_connections SET last_used_at = ?, refresh_token_enc = COALESCE(?, refresh_token_enc)
          WHERE owner_email = ?`
      )
        .bind(new Date().toISOString(), sealed, connection.owner_email)
        .run();
      return String(payload.access_token || "");
    } catch (error) {
      if (!(error instanceof MailError && /invalid_grant|interaction_required/.test(error.code))) throw error;
      reason = "Mailbox access was revoked or expired. Reconnect your mailbox.";
    }
  }
  await env.WAITLIST_DB.prepare(
    `UPDATE mail_connections SET status = 'needs_reconnect', last_error = ?, updated_at = ? WHERE owner_email = ?`
  )
    .bind(reason, new Date().toISOString(), connection.owner_email)
    .run();
  throw new MailError(reason, "needs_reconnect");
}

/** @param {string} token @param {boolean} [json] @returns {Record<string, string>} */
const bearer = (token, json = true) => ({
  authorization: `Bearer ${token}`,
  ...(json ? { "content-type": "application/json" } : {})
});

/** @param {unknown} address */
const mailHost = (address) => String(address || "").split("@")[1] || "seofixkit.com";

/** @param {string} token @param {string} id @param {MailFetcher} fetcher */
async function gmailMessageId(token, id, fetcher) {
  const payload = await call(
    fetcher,
    `${GMAIL_API}/messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=Message-ID`,
    { headers: bearer(token, false) }
  );
  const row = (payload.payload?.headers || []).find(
    (/** @type {MailJson} */ header) => String(header.name).toLowerCase() === "message-id"
  );
  return String(row?.value || "");
}

/** @param {string} token @param {MailConnectionRow} connection @param {OutgoingMail} message @param {MailFetcher} fetcher
 * @returns {Promise<SentMail>} */
async function sendWithGmail(token, connection, message, fetcher) {
  const replyTo = message.threadId ? String(message.replyTo?.rfcMessageId || "") : "";
  const own = replyTo ? "" : `<${crypto.randomUUID()}@${mailHost(connection.mail_email)}>`;
  const raw = base64Url(
    mimeMessage({
      from: connection.mail_email,
      to: message.to,
      subject: message.subject,
      body: message.body,
      messageId: own,
      inReplyTo: replyTo
    })
  );
  const payload = await call(fetcher, `${GMAIL_API}/messages/send`, {
    method: "POST",
    headers: bearer(token),
    body: JSON.stringify({ raw, ...(message.threadId ? { threadId: message.threadId } : {}) })
  });
  const messageId = String(payload.id || "");
  let rfcMessageId = own;
  if (own && messageId && Number(connection.can_read) === 1) {
    rfcMessageId = (await gmailMessageId(token, messageId, fetcher).catch(() => "")) || own;
  }
  return { messageId, threadId: String(payload.threadId || message.threadId || ""), rfcMessageId };
}

/** @param {string} token @param {boolean} [json] */
const immutable = (token, json = true) => ({ ...bearer(token, json), prefer: 'IdType="ImmutableId"' });

/** @param {string} token @param {OutgoingMail} message @param {MailFetcher} fetcher @returns {Promise<MailJson>} */
async function outlookReply(token, message, fetcher) {
  const firstId = String(message.replyTo?.providerMessageId || "");
  if (!message.threadId || !firstId) return null;
  try {
    return await call(fetcher, `${GRAPH}/messages/${encodeURIComponent(firstId)}/createReply`, {
      method: "POST",
      headers: immutable(token),
      body: JSON.stringify({
        message: {
          toRecipients: [{ emailAddress: { address: message.to } }],
          body: { contentType: "Text", content: message.body }
        }
      })
    });
  } catch (error) {
    if (error instanceof MailError && /^(404|ErrorItemNotFound|ErrorInvalidIdMalformed)$/.test(error.code)) return null;
    throw error;
  }
}

/** @param {string} token @param {MailConnectionRow} connection @param {OutgoingMail} message @param {MailFetcher} fetcher
 * @returns {Promise<SentMail>} */
async function sendWithOutlook(token, connection, message, fetcher) {
  const draft =
    (await outlookReply(token, message, fetcher)) ||
    (await call(fetcher, `${GRAPH}/messages`, {
      method: "POST",
      headers: immutable(token),
      body: JSON.stringify({
        subject: message.subject,
        body: { contentType: "Text", content: message.body },
        toRecipients: [{ emailAddress: { address: message.to } }]
      })
    }));
  await call(fetcher, `${GRAPH}/messages/${encodeURIComponent(draft.id)}/send`, {
    method: "POST",
    headers: immutable(token, false)
  });
  return {
    messageId: String(draft.id || ""),
    threadId: String(draft.conversationId || message.threadId || ""),
    rfcMessageId: String(draft.internetMessageId || "")
  };
}

/** @param {MailEnv} env @param {string} ownerEmail @param {OutgoingMail} message @param {MailFetcher} [fetcher] */
export async function sendFromMailbox(env, ownerEmail, message, fetcher = safeFetch) {
  const connection = await loadMailConnection(env, ownerEmail);
  if (!connection || connection.status !== "active")
    throw new MailError("Connect Gmail or Outlook first.", "needs_reconnect");
  const token = await accessToken(env, connection, fetcher);
  const send = connection.provider === "google" ? sendWithGmail : sendWithOutlook;
  return send(token, connection, message, fetcher);
}

/** @param {string} token @param {MailConnectionRow} connection @param {string} threadId @param {MailFetcher} fetcher
 * @returns {Promise<ThreadMessage[]>} */
async function threadMessages(token, connection, threadId, fetcher) {
  if (connection.provider === "google") {
    const payload = await call(
      fetcher,
      `${GMAIL_API}/threads/${encodeURIComponent(threadId)}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`,
      { headers: bearer(token, false) }
    );
    /** @param {MailJson} message @param {string} name */
    const header = (message, name) =>
      (message.payload?.headers || []).find((/** @type {MailJson} */ row) => String(row.name).toLowerCase() === name)
        ?.value || "";
    return (payload.messages || []).map((/** @type {MailJson} */ message) => ({
      from: header(message, "from"),
      subject: header(message, "subject"),
      snippet: String(message.snippet || "")
    }));
  }
  const filter = encodeURIComponent(`conversationId eq '${String(threadId).replace(/'/g, "''")}'`);
  const payload = await call(fetcher, `${GRAPH}/messages?$filter=${filter}&$select=from,subject,bodyPreview&$top=25`, {
    headers: bearer(token, false)
  });
  return (payload.value || []).map((/** @type {MailJson} */ message) => ({
    from: message.from?.emailAddress?.address || "",
    subject: String(message.subject || ""),
    snippet: String(message.bodyPreview || "")
  }));
}

/** @param {MailEnv} env @param {string} ownerEmail @param {number} now */
async function sentToday(env, ownerEmail, now) {
  /** @type {{ sent: number } | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT COUNT(*) AS sent FROM outreach_messages WHERE owner_email = ? AND status = 'sent' AND sent_at >= ?`
  )
    .bind(ownerEmail, new Date(now - DAY_MS).toISOString())
    .first();
  return Number(row?.sent || 0);
}

/** @param {MailEnv} env @param {NewMessage} row */
async function insertMessage(env, row) {
  await env.WAITLIST_DB.prepare(
    `INSERT INTO outreach_messages (id, owner_email, site_domain, prospect_domain, to_email, subject, body, step,
      provider, provider_message_id, thread_id, rfc_message_id, status, send_at, sent_at, error, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      crypto.randomUUID(),
      row.ownerEmail,
      row.site,
      row.prospect,
      row.to,
      row.subject,
      row.body,
      row.step,
      row.provider,
      row.messageId || "",
      row.threadId || "",
      row.rfcMessageId || "",
      row.status,
      row.sendAt,
      row.sentAt || null,
      row.error || null,
      row.createdAt
    )
    .run();
}

/** @param {MailEnv} env @param {string} ownerEmail @param {string} site
 * @param {{ domain?: unknown, to?: unknown, subject?: unknown, body?: unknown, followUps?: unknown } | null | undefined} input
 * @param {{ fetcher?: MailFetcher, now?: number }} [options] */
export async function sendOutreach(env, ownerEmail, site, input, { fetcher = safeFetch, now = Date.now() } = {}) {
  const prospect = registrableDomain(input?.domain);
  const to = String(input?.to || "")
    .trim()
    .toLowerCase();
  const subject = cleanText(input?.subject || "", 200);
  const body = cleanBody(input?.body);
  if (!prospect || prospect === site) return { ok: false, status: 400, error: "Pick the site you're writing to." };
  if (!isEmail(to)) return { ok: false, status: 400, error: "Enter the email address to write to." };
  if (!subject || !body) return { ok: false, status: 400, error: "Write a subject and a message." };
  const bounced = await env.WAITLIST_DB.prepare(
    `SELECT 1 AS hit FROM outreach_bounces WHERE owner_email = ? AND address = ?`
  )
    .bind(ownerEmail, to)
    .first()
    .catch(() => null);
  if (bounced) return { ok: false, status: 400, error: `Email to ${to} bounced before. Find another address.` };
  const blocked = await doNotContactMatch(env, ownerEmail, { to, domain: prospect });
  if (blocked) {
    return {
      ok: false,
      status: 409,
      code: "DO_NOT_CONTACT",
      error: `${blocked.entry} is on your do-not-contact list (${blocked.reasonLabel.toLowerCase()}${
        blocked.sourceSite ? `, from ${blocked.sourceSite}` : ""
      }). Take it off the list first if they've agreed to hear from you.`,
      doNotContact: blocked
    };
  }
  const blanks = unfilledFields(`${subject}\n${body}`);
  if (blanks.length) {
    return {
      ok: false,
      status: 400,
      error: `Fill in or remove ${blanks.map((/** @type {string} */ key) => `{${key}}`).join(", ")}.`
    };
  }
  const stamp = new Date(now).toISOString();
  const domainProblem = await mailDomainProblem(to, fetcher);
  if (domainProblem) return { ok: false, status: 400, error: domainProblem, code: "UNDELIVERABLE" };
  const followUps = followUpPlan(input?.followUps, stamp);
  if (!followUps.plan) return { ok: false, status: 400, error: followUps.error };
  const connection = await loadMailConnection(env, ownerEmail);
  if (!connection || connection.status !== "active") {
    return { ok: false, status: 409, error: "Connect Gmail or Outlook first.", code: "MAILBOX_NOT_CONNECTED" };
  }
  if ((await sentToday(env, ownerEmail, now)) >= DAILY_SEND_CAP) {
    return {
      ok: false,
      status: 429,
      error: `You've sent ${DAILY_SEND_CAP} outreach emails in the last 24 hours. More a day hurts how your mailbox lands in inboxes, so the rest wait until tomorrow.`
    };
  }
  const earlier = await env.WAITLIST_DB.prepare(
    `SELECT id FROM outreach_messages WHERE owner_email = ? AND site_domain = ? AND prospect_domain = ? AND step = 0 AND
      status = 'sent' LIMIT 1`
  )
    .bind(ownerEmail, site, prospect)
    .first();
  const already = { ok: false, status: 409, error: `You've already emailed ${prospect} from here.` };
  if (earlier) return already;
  const claim = await env.WAITLIST_DB.prepare(
    `INSERT OR IGNORE INTO outreach_send_claims (owner_email, site_domain, prospect_domain, created_at) VALUES
      (?, ?, ?, ?)`
  )
    .bind(ownerEmail, site, prospect, stamp)
    .run();
  if (Number(claim?.meta?.changes || 0) !== 1) return already;
  const elsewhere = await contactedElsewhere(env, ownerEmail, site, { to, domain: prospect }, now).catch(() => null);
  /** @type {SentMail} */
  let sent;
  try {
    const token = await accessToken(env, connection, fetcher);
    const send = connection.provider === "google" ? sendWithGmail : sendWithOutlook;
    sent = await send(token, connection, { to, subject, body }, fetcher);
  } catch (error) {
    await env.WAITLIST_DB.prepare(
      `DELETE FROM outreach_send_claims WHERE owner_email = ? AND site_domain = ? AND prospect_domain = ?`
    )
      .bind(ownerEmail, site, prospect)
      .run();
    return {
      ok: false,
      status: 502,
      error: cleanText(/** @type {Error | undefined} */ (error)?.message || "The email didn't send.", 240)
    };
  }
  const base = { ownerEmail, site, prospect, to, provider: connection.provider, createdAt: stamp };
  await insertMessage(env, {
    ...base,
    subject,
    body,
    step: 0,
    ...sent,
    status: "sent",
    sendAt: stamp,
    sentAt: stamp
  });
  for (const row of followUps.plan) {
    await insertMessage(env, {
      ...base,
      subject: followUpSubject(subject),
      body: row.body,
      step: row.step,
      threadId: sent.threadId,
      status: "scheduled",
      sendAt: row.sendAt
    });
  }
  await saveOutreach(env, ownerEmail, site, { domain: prospect, status: "contacted", note: `Emailed ${to}` }, stamp);
  await env.WAITLIST_DB.prepare(
    `UPDATE outreach_prospects SET contact_email = ? WHERE owner_email = ? AND site_domain = ? AND prospect_domain = ?`
  )
    .bind(to, ownerEmail, site, prospect)
    .run()
    .catch(() => null);
  return {
    ok: true,
    sent: {
      to,
      threadId: sent.threadId,
      followUps: followUps.plan.length,
      ...(elsewhere ? { contactedElsewhere: elsewhere } : {})
    }
  };
}

/** @param {MailEnv} env @param {string} ownerEmail @param {string} site */
export async function outreachMessagesFor(env, ownerEmail, site) {
  /** @type {D1Result<{ prospect_domain: string, to_email: string, subject: string, step: number, status: string, send_at: string, sent_at: string | null, error: string | null }>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT prospect_domain, to_email, subject, step, status, send_at, sent_at, error FROM outreach_messages
      WHERE owner_email = ? AND site_domain = ? ORDER BY created_at DESC, step ASC LIMIT 300`
  )
    .bind(ownerEmail, site)
    .all();
  return (rows.results || []).map((row) => ({
    domain: row.prospect_domain,
    to: row.to_email,
    subject: row.subject,
    step: Number(row.step),
    status: row.status === "failed" && row.error === BOUNCE_REASON ? "bounced" : row.status,
    sendAt: row.send_at,
    sentAt: row.sent_at,
    error: row.error || ""
  }));
}

/** @param {MailEnv} env @param {string} ownerEmail @param {string} site @param {string} prospect @param {string} reason */
async function cancelFollowUps(env, ownerEmail, site, prospect, reason) {
  await env.WAITLIST_DB.prepare(
    `UPDATE outreach_messages SET status = 'cancelled', error = ? WHERE owner_email = ? AND site_domain = ? AND
      prospect_domain = ? AND status = 'scheduled'`
  )
    .bind(reason, ownerEmail, site, prospect)
    .run();
}

/** @param {MailEnv} env @param {string} ownerEmail @param {string} site @param {string} prospect */
async function prospectStatus(env, ownerEmail, site, prospect) {
  /** @type {{ status: string | null } | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT status FROM outreach_prospects WHERE owner_email = ? AND site_domain = ? AND prospect_domain = ? LIMIT 1`
  )
    .bind(ownerEmail, site, prospect)
    .first();
  return String(row?.status || "");
}

/** @param {Mailbox} mailbox @param {string} threadId @param {MailFetcher} fetcher @returns {Promise<string | ReplyFound>} */
async function threadReply(mailbox, threadId, fetcher) {
  const messages = await threadMessages(mailbox.token, mailbox.connection, threadId, fetcher);
  const outcome = threadOutcome(messages, mailbox.connection.mail_email);
  if (outcome !== "replied") return outcome;
  const optedOut = optOutReply(messages, mailbox.connection.mail_email);
  if (optedOut) return { optedOut };
  const reply = replyFromThread(messages, mailbox.connection.mail_email);
  return { replied: replySnippet(reply?.snippet || "") };
}

/** @param {MailEnv} env @param {OpenThreadRow} row @returns {Promise<string[]>} */
async function prospectThreads(env, row) {
  /** @type {D1Result<{ thread_id: string }>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT DISTINCT thread_id FROM outreach_messages WHERE owner_email = ? AND site_domain = ? AND
      prospect_domain = ? AND status = 'sent' AND thread_id != '' ORDER BY thread_id LIMIT 6`
  )
    .bind(row.owner_email, row.site_domain, row.prospect_domain)
    .all();
  return [...new Set([row.thread_id, ...(rows.results || []).map((item) => item.thread_id)].filter(Boolean))];
}

/** @param {MailEnv} env @param {Mailbox} mailbox @param {OpenThreadRow} row @param {MailFetcher} fetcher @returns {Promise<ProspectReply>} */
async function prospectReply(env, mailbox, row, fetcher) {
  /** @type {ProspectReply} */
  let outcome = null;
  for (const threadId of await prospectThreads(env, row)) {
    const found = await threadReply(mailbox, threadId, fetcher);
    if (found === "bounced" || (typeof found === "object" && found.optedOut)) return found;
    if (typeof found === "object" && typeof found.replied === "string") outcome = found;
  }
  return outcome;
}

/** @param {MailEnv} env @param {OpenThreadRow} row */
async function firstMessage(env, row) {
  /** @type {{ provider_message_id: string | null, rfc_message_id: string | null } | null} */
  const first = await env.WAITLIST_DB.prepare(
    `SELECT provider_message_id, rfc_message_id FROM outreach_messages WHERE owner_email = ? AND site_domain = ? AND
      prospect_domain = ? AND step = 0 AND status = 'sent' LIMIT 1`
  )
    .bind(row.owner_email, row.site_domain, row.prospect_domain)
    .first();
  return {
    providerMessageId: String(first?.provider_message_id || ""),
    rfcMessageId: String(first?.rfc_message_id || "")
  };
}

/** @param {MailEnv} env @param {OpenThreadRow} row @param {string} address @param {string} stamp */
async function markOptedOut(env, row, address, stamp) {
  await saveOutreach(
    env,
    row.owner_email,
    row.site_domain,
    { domain: row.prospect_domain, status: "lost", note: `${address} asked not to be contacted again.` },
    stamp
  );
  await cancelFollowUps(env, row.owner_email, row.site_domain, row.prospect_domain, DO_NOT_CONTACT_STOP);
  await addDoNotContact(env, row.owner_email, [...new Set([row.to_email, address].filter(Boolean))], {
    reason: "opted_out",
    site: row.site_domain,
    note: "Their reply asked to be removed.",
    now: stamp
  });
}

/** @param {MailEnv} env @param {OpenThreadRow} row @param {string} stamp */
async function markBounced(env, row, stamp) {
  /** @type {{ to_email: string | null } | null} */
  const first = await env.WAITLIST_DB.prepare(
    `SELECT to_email FROM outreach_messages WHERE owner_email = ? AND site_domain = ? AND prospect_domain = ? AND
      step = 0 AND status = 'sent' LIMIT 1`
  )
    .bind(row.owner_email, row.site_domain, row.prospect_domain)
    .first();
  const to = String(first?.to_email || row.to_email || "");
  await env.WAITLIST_DB.prepare(
    `UPDATE outreach_messages SET status = 'failed', error = ? WHERE owner_email = ? AND site_domain = ? AND
      prospect_domain = ? AND step = 0 AND status = 'sent'`
  )
    .bind(BOUNCE_REASON, row.owner_email, row.site_domain, row.prospect_domain)
    .run();
  await cancelFollowUps(env, row.owner_email, row.site_domain, row.prospect_domain, BOUNCE_REASON);
  if (to) {
    await env.WAITLIST_DB.prepare(
      `INSERT OR IGNORE INTO outreach_bounces (owner_email, address, prospect_domain, created_at) VALUES (?, ?, ?, ?)`
    )
      .bind(row.owner_email, to, row.prospect_domain, stamp)
      .run();
  }
  await env.WAITLIST_DB.prepare(
    `DELETE FROM outreach_send_claims WHERE owner_email = ? AND site_domain = ? AND prospect_domain = ?`
  )
    .bind(row.owner_email, row.site_domain, row.prospect_domain)
    .run();
  await env.WAITLIST_DB.prepare(
    `UPDATE outreach_prospects SET contact_email = '' WHERE owner_email = ? AND site_domain = ? AND prospect_domain = ?`
  )
    .bind(row.owner_email, row.site_domain, row.prospect_domain)
    .run()
    .catch(() => null);
}

/** @param {MailFetcher} fetcher @param {string} name @param {string} type @returns {Promise<MailJson | null>} */
const dohAnswer = async (fetcher, name, type) => {
  try {
    const response = await fetcher(`${DOH}?name=${encodeURIComponent(name)}&type=${type}`, {
      headers: { accept: "application/dns-json" },
      signal: AbortSignal.timeout(DNS_TIMEOUT_MS)
    });
    if (!response.ok) return null;
    const payload = await response.json();
    return typeof payload?.Status === "number" ? payload : null;
  } catch {
    return null;
  }
};

/** @param {string} address @param {MailFetcher} [fetcher] */
export async function mailDomainProblem(address, fetcher = safeFetch) {
  const domain = String(address).split("@")[1] || "";
  if (disposableAddress(address)) return `${domain} is a throwaway mail service, so nobody reads mail sent there.`;
  const mx = await dohAnswer(fetcher, domain, "MX");
  if (!mx) return "";
  const noDomain = `${domain} doesn't exist, so the email would bounce. Check the address.`;
  if (mx.Status === 3) return noDomain;
  if (mx.Status !== 0) return "";
  /** @type {string[]} */
  const records = (mx.Answer || [])
    .filter((/** @type {MailJson} */ row) => row?.type === 15)
    .map((/** @type {MailJson} */ row) => String(row.data || ""));
  if (records.length && records.every((data) => /^\d+\s+\.?$/.test(data.trim())))
    return `${domain} says it accepts no email, so the message would bounce.`;
  if (records.length) return "";
  const a = await dohAnswer(fetcher, domain, "A");
  if (a && a.Status === 0 && !(a.Answer || []).some((/** @type {MailJson} */ row) => row?.type === 1))
    return `${domain} has no mail server, so the email would bounce. Check the address.`;
  return "";
}

/** @param {MailEnv} env @param {OpenThreadRow} row @param {string} stamp @param {string} [snippet] */
async function markReplied(env, row, stamp, snippet = "") {
  await saveOutreach(env, row.owner_email, row.site_domain, { domain: row.prospect_domain, status: "replied" }, stamp);
  await env.WAITLIST_DB.prepare(
    `UPDATE outreach_prospects SET reply_kind = ?, reply_snippet = ? WHERE owner_email = ? AND site_domain = ? AND
      prospect_domain = ?`
  )
    .bind(classifyReply(snippet), snippet, row.owner_email, row.site_domain, row.prospect_domain)
    .run();
  await cancelFollowUps(env, row.owner_email, row.site_domain, row.prospect_domain, "They replied.");
}

/** @param {MailEnv} env @param {string} ownerEmail @param {string} until @param {string} reason @param {string} stamp */
async function deferOwner(env, ownerEmail, until, reason, stamp) {
  await env.WAITLIST_DB.prepare(
    `UPDATE outreach_messages SET send_at = ?, error = ? WHERE owner_email = ? AND status = 'scheduled' AND send_at <= ?`
  )
    .bind(until, reason, ownerEmail, stamp)
    .run();
}

/** @param {MailEnv} env @param {string} id @param {string} until @param {string} reason */
async function deferRow(env, id, until, reason) {
  await env.WAITLIST_DB.prepare(`UPDATE outreach_messages SET send_at = ?, error = ? WHERE id = ?`)
    .bind(until, reason, id)
    .run();
}

/** @param {MailEnv} env @param {string} ownerEmail @param {number} now */
async function capFreesAt(env, ownerEmail, now) {
  /** @type {{ oldest: string | null } | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT MIN(sent_at) AS oldest FROM outreach_messages WHERE owner_email = ? AND status = 'sent' AND sent_at >= ?`
  )
    .bind(ownerEmail, new Date(now - DAY_MS).toISOString())
    .first();
  const oldest = Date.parse(row?.oldest || "");
  return new Date((Number.isFinite(oldest) ? oldest + DAY_MS : now + HOUR_MS) + 60_000).toISOString();
}

/** @param {MailEnv} env @param {{ fetcher?: MailFetcher, now?: number }} [options] */
export async function runOutreachMail(env, { fetcher = safeFetch, now = Date.now() } = {}) {
  if (!env?.WAITLIST_DB || !sealingConfigured(env)) return { sent: 0, replies: 0 };
  const stamp = new Date(now).toISOString();
  /** @type {Map<string, Promise<Mailbox | null>>} */
  const tokens = new Map();
  /** @param {string} ownerEmail @returns {Promise<Mailbox | null>} */
  const tokenFor = async (ownerEmail) => {
    if (!tokens.has(ownerEmail)) {
      const connection = await loadMailConnection(env, ownerEmail);
      tokens.set(
        ownerEmail,
        connection?.status === "active"
          ? accessToken(env, connection, fetcher).then(
              (token) => ({ token, connection }),
              () => null
            )
          : Promise.resolve(null)
      );
    }
    return /** @type {Promise<Mailbox | null>} */ (tokens.get(ownerEmail));
  };

  await env.WAITLIST_DB.prepare(
    `UPDATE outreach_messages SET status = 'cancelled', error = ? WHERE status = 'scheduled' AND send_at < ?`
  )
    .bind(STALE_REASON, new Date(now - STALE_FOLLOW_UP_DAYS * DAY_MS).toISOString())
    .run();
  await env.WAITLIST_DB.prepare(
    `UPDATE outreach_messages SET error = ? WHERE status = 'scheduled' AND (error IS NULL OR error != ?) AND
      owner_email NOT IN (SELECT owner_email FROM mail_connections WHERE status = 'active')`
  )
    .bind(PAUSED_REASON, PAUSED_REASON)
    .run();
  await env.WAITLIST_DB.prepare(
    `UPDATE outreach_messages SET error = ? WHERE status = 'scheduled' AND (error IS NULL OR error != ?) AND
      owner_email NOT IN (${SUBSCRIPTION_OWNERS_SQL})`
  )
    .bind(PLAN_REASON, PLAN_REASON)
    .run();

  let replies = 0;
  /** @type {D1Result<OpenThreadRow>} */
  const open = await env.WAITLIST_DB.prepare(
    `SELECT m.id, m.owner_email, m.site_domain, m.prospect_domain, m.to_email, m.thread_id FROM outreach_messages m
      JOIN outreach_prospects p ON p.owner_email = m.owner_email AND p.site_domain = m.site_domain AND
      p.prospect_domain = m.prospect_domain JOIN mail_connections c ON c.owner_email = m.owner_email AND
      c.can_read = 1 AND c.status = 'active' WHERE m.step = 0 AND m.status = 'sent' AND m.thread_id != '' AND
      p.status = 'contacted' AND m.sent_at >= ? AND m.owner_email IN (${SUBSCRIPTION_OWNERS_SQL}) ORDER BY COALESCE(m.reply_checked_at, '') ASC, m.sent_at ASC LIMIT ?`
  )
    .bind(new Date(now - 45 * DAY_MS).toISOString(), REPLY_CHECKS_PER_RUN)
    .all();
  for (const row of open.results || []) {
    const mailbox = await tokenFor(row.owner_email);
    if (!mailbox) continue;
    const replied = await prospectReply(env, mailbox, row, fetcher).catch((error) => {
      console.error("Outreach reply check failed", /** @type {Error | undefined} */ (error)?.message || error);
      return null;
    });
    await env.WAITLIST_DB.prepare(`UPDATE outreach_messages SET reply_checked_at = ? WHERE id = ?`)
      .bind(stamp, row.id)
      .run();
    if (replied === "bounced") {
      await markBounced(env, row, stamp);
      continue;
    }
    if (replied?.optedOut) {
      replies += 1;
      await markOptedOut(env, row, replied.optedOut, stamp);
      continue;
    }
    if (typeof replied?.replied !== "string") continue;
    replies += 1;
    await markReplied(env, row, stamp, replied.replied);
  }

  let sent = 0;
  /** @type {D1Result<DueMessageRow>} */
  const due = await env.WAITLIST_DB.prepare(
    `SELECT * FROM (SELECT m.*, ROW_NUMBER() OVER (PARTITION BY m.owner_email ORDER BY m.send_at) AS owner_rank
      FROM outreach_messages m JOIN mail_connections c ON c.owner_email = m.owner_email AND c.status = 'active'
      WHERE m.status = 'scheduled' AND m.send_at <= ? AND m.owner_email IN (${SUBSCRIPTION_OWNERS_SQL})) ORDER BY owner_rank, send_at LIMIT ?`
  )
    .bind(stamp, FOLLOW_UPS_PER_RUN)
    .all();
  /** @type {Set<string>} */
  const held = new Set();
  for (const row of due.results || []) {
    if (held.has(row.owner_email)) continue;
    const status = await prospectStatus(env, row.owner_email, row.site_domain, row.prospect_domain);
    if (status !== "contacted") {
      await cancelFollowUps(env, row.owner_email, row.site_domain, row.prospect_domain, "Prospect closed or replied.");
      continue;
    }
    if (await doNotContactMatch(env, row.owner_email, { to: row.to_email, domain: row.prospect_domain })) {
      await cancelFollowUps(env, row.owner_email, row.site_domain, row.prospect_domain, DO_NOT_CONTACT_STOP);
      continue;
    }
    const mailbox = await tokenFor(row.owner_email);
    if (!mailbox) {
      held.add(row.owner_email);
      continue;
    }
    if ((await sentToday(env, row.owner_email, now)) >= DAILY_SEND_CAP) {
      held.add(row.owner_email);
      await deferOwner(env, row.owner_email, await capFreesAt(env, row.owner_email, now), CAP_REASON, stamp);
      continue;
    }
    if (Number(mailbox.connection.can_read) === 1 && row.thread_id) {
      let replied;
      try {
        replied = await prospectReply(env, mailbox, row, fetcher);
      } catch (error) {
        await deferRow(
          env,
          row.id,
          new Date(now + HOUR_MS).toISOString(),
          cleanText(
            `Couldn’t check for a reply first, so this waits an hour. ${/** @type {Error | undefined} */ (error)?.message || ""}`,
            240
          )
        );
        continue;
      }
      if (replied === "bounced") {
        await markBounced(env, row, stamp);
        continue;
      }
      if (replied?.optedOut) {
        replies += 1;
        await markOptedOut(env, row, replied.optedOut, stamp);
        continue;
      }
      if (typeof replied?.replied === "string") {
        replies += 1;
        await markReplied(env, row, stamp, replied.replied);
        continue;
      }
    }
    const claimed = await env.WAITLIST_DB.prepare(
      `UPDATE outreach_messages SET status = 'sent', sent_at = ?, error = NULL WHERE id = ? AND status = 'scheduled'`
    )
      .bind(stamp, row.id)
      .run();
    if (Number(claimed?.meta?.changes || 0) !== 1) continue;
    try {
      const send = mailbox.connection.provider === "google" ? sendWithGmail : sendWithOutlook;
      const result = await send(
        mailbox.token,
        mailbox.connection,
        {
          to: row.to_email,
          subject: row.subject,
          body: row.body,
          threadId: row.thread_id,
          replyTo: row.thread_id ? await firstMessage(env, row) : null
        },
        fetcher
      );
      await env.WAITLIST_DB.prepare(
        `UPDATE outreach_messages SET provider_message_id = ?, thread_id = COALESCE(NULLIF(?, ''), thread_id),
          rfc_message_id = ? WHERE id = ?`
      )
        .bind(result.messageId, result.threadId || "", result.rfcMessageId || "", row.id)
        .run();
      sent += 1;
    } catch (error) {
      await env.WAITLIST_DB.prepare(`UPDATE outreach_messages SET status = 'failed', error = ? WHERE id = ?`)
        .bind(cleanText(/** @type {Error | undefined} */ (error)?.message || "Send failed.", 240), row.id)
        .run();
    }
  }
  return { sent, replies };
}

/** @param {MailEnv} env @param {string} ownerEmail */
export async function listTemplates(env, ownerEmail) {
  /** @type {D1Result<{ id: string, name: string, subject: string, body: string }>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT id, name, subject, body FROM outreach_templates WHERE owner_email = ? ORDER BY updated_at DESC LIMIT 50`
  )
    .bind(ownerEmail)
    .all();
  return rows.results || [];
}

/** @param {MailEnv} env @param {string} ownerEmail @param {{ id?: unknown, name?: unknown, subject?: unknown, body?: unknown }} input */
export async function saveTemplate(env, ownerEmail, input) {
  const name = cleanText(input?.name || "", 80);
  const subject = cleanText(input?.subject || "", 200);
  const body = cleanBody(input?.body);
  if (!name || !subject || !body) return { ok: false, error: "A template needs a name, a subject and a message." };
  const now = new Date().toISOString();
  const id = /^[a-f0-9-]{36}$/.test(String(input?.id || "")) ? String(input.id) : crypto.randomUUID();
  /** @type {{ n: number } | null} */
  const count = await env.WAITLIST_DB.prepare(`SELECT COUNT(*) AS n FROM outreach_templates WHERE owner_email = ?`)
    .bind(ownerEmail)
    .first();
  if (Number(count?.n || 0) >= 50 && id !== input?.id) return { ok: false, error: "You can keep up to 50 templates." };
  await env.WAITLIST_DB.prepare(
    `INSERT INTO outreach_templates (id, owner_email, name, subject, body, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, subject = excluded.subject,
      body = excluded.body, updated_at = excluded.updated_at WHERE outreach_templates.owner_email = excluded.owner_email`
  )
    .bind(id, ownerEmail, name, subject, body, now, now)
    .run();
  return { ok: true, template: { id, name, subject, body } };
}

/** @param {MailEnv} env @param {string} ownerEmail @param {unknown} id */
export async function deleteTemplate(env, ownerEmail, id) {
  await env.WAITLIST_DB.prepare(`DELETE FROM outreach_templates WHERE id = ? AND owner_email = ?`)
    .bind(String(id || ""), ownerEmail)
    .run();
}
