import {
  REASK_DAYS,
  REVIEW_REQUEST_BATCH_MAX,
  REVIEW_REQUEST_DAILY_CAP,
  cleanRequestSettings,
  normalizePhone,
  parseCustomers,
  reviewEmail,
  reviewSms
} from "../../shared/review-request-send.js";
import {
  REVIEW_SITE_NAMES,
  retargetText,
  reviewRequestTemplates,
  sourceReviewLink
} from "../../shared/review-requests.js";
import { cleanText } from "../../shared/text.js";
import { openSecret, sealSecret, sealingConfigured } from "./google.js";
import { MailError, loadMailConnection, mailDomainProblem, sendFromMailbox } from "./outreach-mail.js";
import { SUBSCRIPTION_OWNERS_SQL } from "./paid-features.js";
import { safeFetch } from "../../shared/url-safety.js";

/** @typedef {import("./outreach-mail.js").MailFetcher} SendFetcher */
/** @typedef {{ owner_email: string, provider: string, account_sid: string, auth_token_enc: string, from_number: string, created_at: string, updated_at: string }} SmsConnectionRow An sms_connections row */
/** @typedef {{ id: string, owner_email: string, site: string, name: string, contact: string, channel: "email" | "sms", token: string, target: string, status: string, send_at: string, remind_at: string | null, reminded: number, sent_at: string | null, clicked_at: string | null, error: string | null, created_at: string }} ReviewRequestRow A review_requests row */
/** @typedef {{ businessName?: string, link?: string, site?: string } | null | undefined} ReportKit The review kit from the report: the business name and its Google review link */
/** @typedef {{ id: string, label: string, link: string }} Destination A review site a request can point to */
/** @typedef {{ businessName: string, link: string, destination: string, site: string }} ChosenKit */
/** @typedef {{ subject: string, body: string, sms: string, remindDays: number }} RequestSettings */

const DAY_MS = 86_400_000;
const RUN_LIMIT = 60;
const TWILIO = "https://api.twilio.com/2010-04-01/Accounts";
const SID = /^AC[0-9a-f]{32}$/;
/** @param {unknown} ownerEmail */
const smsContext = (ownerEmail) => `sms-auth-token:${String(ownerEmail).toLowerCase()}`;
/** @param {unknown} site */
const bare = (site) =>
  String(site || "")
    .toLowerCase()
    .replace(/^www\./, "");

export class ReviewRequestError extends Error {
  /** @param {string} message @param {number} [status] */
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/** @param {Partial<Env>} env */
const originOf = (env) => String(env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com").replace(/\/+$/, "");
/** @param {Partial<Env>} env @param {string} token */
export const trackedLink = (env, token) => `${originOf(env)}/rv/${token}`;
/** @param {Partial<Env>} env @param {string} token */
export const optOutLink = (env, token) => `${originOf(env)}/email/review-unsubscribe/${token}`;

/** @param {string} sid @param {string} token */
const basicAuth = (sid, token) => `Basic ${btoa(`${sid}:${token}`)}`;

/** @param {Env} env @param {string} ownerEmail @returns {Promise<SmsConnectionRow | null>} */
export function smsConnectionFor(env, ownerEmail) {
  return env.WAITLIST_DB.prepare(`SELECT * FROM sms_connections WHERE owner_email = ?`).bind(ownerEmail).first();
}

/** @param {Env} env @param {string} ownerEmail @param {{ accountSid?: unknown, authToken?: unknown, from?: unknown } | null | undefined} input @param {SendFetcher} [fetcher] */
export async function saveSmsConnection(env, ownerEmail, input, fetcher = safeFetch) {
  const accountSid = String(input?.accountSid || "").trim();
  const authToken = String(input?.authToken || "").trim();
  const from = normalizePhone(input?.from);
  if (!SID.test(accountSid))
    throw new ReviewRequestError("Paste the Account SID from your Twilio console. It starts with AC.");
  if (!/^[0-9a-f]{32}$/i.test(authToken))
    throw new ReviewRequestError("Paste the Auth Token from your Twilio console.");
  if (!from)
    throw new ReviewRequestError("Enter the Twilio number to send from, with the country code, like +14155550100.");
  if (!sealingConfigured(env))
    throw new ReviewRequestError("Text messages aren't switched on for this service yet.", 503);
  const check = await fetcher(`${TWILIO}/${accountSid}.json`, {
    headers: { authorization: basicAuth(accountSid, authToken) }
  }).catch(() => null);
  if (!check?.ok) throw new ReviewRequestError("Twilio didn't accept that Account SID and Auth Token.");
  const stamp = new Date().toISOString();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO sms_connections (owner_email, provider, account_sid, auth_token_enc, from_number, created_at, updated_at)
      VALUES (?, 'twilio', ?, ?, ?, ?, ?) ON CONFLICT(owner_email) DO UPDATE SET account_sid = excluded.account_sid,
      auth_token_enc = excluded.auth_token_enc, from_number = excluded.from_number, updated_at = excluded.updated_at`
  )
    .bind(ownerEmail, accountSid, await sealSecret(env, authToken, smsContext(ownerEmail)), from, stamp, stamp)
    .run();
  return { provider: "twilio", from };
}

/** @param {Env} env @param {string} ownerEmail */
export async function deleteSmsConnection(env, ownerEmail) {
  await env.WAITLIST_DB.prepare(`DELETE FROM sms_connections WHERE owner_email = ?`).bind(ownerEmail).run();
}

/** @param {Env} env @param {SmsConnectionRow} connection @param {string} to @param {string} body @param {SendFetcher} fetcher */
async function sendSms(env, connection, to, body, fetcher) {
  const authToken = await openSecret(env, connection.auth_token_enc, smsContext(connection.owner_email));
  if (!authToken) throw new MailError("Reconnect Twilio: the saved token can't be read.", "needs_reconnect");
  const response = await fetcher(`${TWILIO}/${connection.account_sid}/Messages.json`, {
    method: "POST",
    headers: {
      authorization: basicAuth(connection.account_sid, authToken),
      "content-type": "application/x-www-form-urlencoded"
    },
    body: new URLSearchParams({ To: to, From: connection.from_number, Body: body }).toString()
  });
  /** @type {any} Twilio's JSON answer (vendor JSON) */
  const payload = await response.json().catch(() => ({}));
  if (response.status === 401)
    throw new MailError("Twilio refused the saved token. Reconnect Twilio.", "needs_reconnect");
  if (!response.ok) throw new Error(cleanText(payload?.message || `Twilio answered ${response.status}.`, 240));
}

/** @param {Env} env @param {string} ownerEmail @param {unknown} site @param {ReportKit} kit */
export async function reviewDestinations(env, ownerEmail, site, kit) {
  /** @type {Destination[]} */
  const list = kit?.link ? [{ id: "google", label: REVIEW_SITE_NAMES.google, link: kit.link }] : [];
  const rows =
    /** @type {{ results?: { source: string, external_id: string | null, url: string | null, label: string | null }[] }} */ (
      await env.WAITLIST_DB.prepare(
        `SELECT source, external_id, url, label FROM review_sources WHERE owner_email = ? AND site = ? ORDER BY source`
      )
        .bind(ownerEmail, bare(site))
        .all()
        .catch(() => ({ results: [] }))
    );
  for (const row of rows.results || []) {
    const link = sourceReviewLink(row.source, { externalId: row.external_id, url: row.url });
    if (link)
      list.push({
        id: row.source,
        label:
          REVIEW_SITE_NAMES[
            /** @type {keyof typeof REVIEW_SITE_NAMES} sourceReviewLink links only named sites */ (row.source)
          ],
        link
      });
  }
  return list;
}

/** @param {Destination[]} destinations @param {ReportKit} kit @param {string} id @returns {ChosenKit | null} */
function kitFor(destinations, kit, id) {
  const chosen = destinations.find((row) => row.id === id) || (id ? null : destinations[0]);
  if (!chosen) return null;
  return { businessName: kit?.businessName || "", link: chosen.link, destination: chosen.id, site: chosen.label };
}

/** @param {ReportKit | ChosenKit} kit @returns {RequestSettings} */
function defaultsFor(kit) {
  const templates = reviewRequestTemplates(kit?.businessName || "", kit?.link || "", kit?.site || "Google");
  return { subject: templates.emailSubject, body: templates.emailBody, sms: templates.sms, remindDays: 5 };
}

/** @param {Env} env @param {string} ownerEmail @param {unknown} site @param {ReportKit | ChosenKit} kit @returns {Promise<RequestSettings>} */
async function settingsFor(env, ownerEmail, site, kit) {
  /** @type {{ subject: string | null, body: string | null, sms: string | null, remind_days: number } | null} */
  const row = await env.WAITLIST_DB.prepare(`SELECT * FROM review_request_settings WHERE owner_email = ? AND site = ?`)
    .bind(ownerEmail, bare(site))
    .first();
  const fallback = defaultsFor(kit);
  return row
    ? {
        subject: row.subject || fallback.subject,
        body: row.body || fallback.body,
        sms: row.sms || fallback.sms,
        remindDays: Number(row.remind_days)
      }
    : fallback;
}

/** @param {Env} env @param {string} ownerEmail @param {unknown} site @param {ReportKit} reportKit @param {Record<string, unknown>} input @param {{ now?: number }} [options] */
export async function queueReviewRequests(env, ownerEmail, site, reportKit, input, { now = Date.now() } = {}) {
  const destinations = await reviewDestinations(env, ownerEmail, site, reportKit);
  const kit = kitFor(destinations, reportKit, input?.destination ? String(input.destination) : "");
  if (!kit)
    throw new ReviewRequestError(
      destinations.length
        ? "That review site isn't linked for this site."
        : "Add a review site first: connect your Business Profile, or link Facebook, Trustpilot or Tripadvisor under Reviews on other sites."
    );
  const channel = input?.channel === "sms" ? "sms" : "email";
  const saved = await settingsFor(env, ownerEmail, site, kit);
  const given = Object.fromEntries(
    ["subject", "body", "sms", "remindDays"].filter((key) => input?.[key] !== undefined).map((key) => [key, input[key]])
  );
  const links = destinations.map((row) => row.link);
  const merged = Object.fromEntries(
    Object.entries({ ...saved, ...given }).map(([key, value]) => [
      key,
      typeof value === "string" ? retargetText(value, links, kit.link, kit.site) : value
    ])
  );
  const cleaned = cleanRequestSettings(merged);
  if (cleaned.error) throw new ReviewRequestError(cleaned.error);
  const { customers, skipped } = parseCustomers(input?.customers);
  if (customers.length > REVIEW_REQUEST_BATCH_MAX)
    throw new ReviewRequestError(`Send up to ${REVIEW_REQUEST_BATCH_MAX} customers at a time.`);
  const wanted = customers.filter((row) => (channel === "email" ? row.email : row.phone));
  if (!wanted.length)
    throw new ReviewRequestError(
      channel === "email" ? "Add at least one email address." : "Add at least one mobile number with its country code."
    );
  if (channel === "email") {
    const mailbox = await loadMailConnection(env, ownerEmail);
    if (!mailbox || mailbox.status !== "active") throw new ReviewRequestError("Connect Gmail or Outlook first.", 409);
  } else if (!(await smsConnectionFor(env, ownerEmail))) {
    throw new ReviewRequestError("Connect Twilio first to send text messages.", 409);
  }
  const stamp = new Date(now).toISOString();
  const { settings } =
    /** @type {{ settings: RequestSettings }} cleanRequestSettings gives settings whenever it gives no error */ (
      cleaned
    );
  await env.WAITLIST_DB.prepare(
    `INSERT INTO review_request_settings (owner_email, site, subject, body, sms, remind_days, updated_at) VALUES
      (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(owner_email, site) DO UPDATE SET subject = excluded.subject, body = excluded.body,
      sms = excluded.sms, remind_days = excluded.remind_days, updated_at = excluded.updated_at`
  )
    .bind(ownerEmail, bare(site), settings.subject, settings.body, settings.sms, settings.remindDays, stamp)
    .run();
  const counts = { queued: 0, optedOut: 0, recent: 0, skipped };
  const since = new Date(now - REASK_DAYS * DAY_MS).toISOString();
  for (const customer of wanted) {
    const contact = channel === "email" ? customer.email : customer.phone;
    const optedOut = await env.WAITLIST_DB.prepare(
      `SELECT 1 AS hit FROM review_request_optouts WHERE owner_email = ? AND contact = ?`
    )
      .bind(ownerEmail, contact)
      .first();
    if (optedOut) {
      counts.optedOut += 1;
      continue;
    }
    const recent = await env.WAITLIST_DB.prepare(
      `SELECT 1 AS hit FROM review_requests WHERE owner_email = ? AND site = ? AND contact = ? AND created_at >= ? AND
        status != 'cancelled' LIMIT 1`
    )
      .bind(ownerEmail, bare(site), contact, since)
      .first();
    if (recent) {
      counts.recent += 1;
      continue;
    }
    await env.WAITLIST_DB.prepare(
      `INSERT INTO review_requests (id, owner_email, site, name, contact, channel, token, target, status, send_at,
        created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?)`
    )
      .bind(
        crypto.randomUUID(),
        ownerEmail,
        bare(site),
        customer.name,
        contact,
        channel,
        crypto.randomUUID().replace(/-/g, ""),
        kit.link,
        stamp,
        stamp
      )
      .run();
    counts.queued += 1;
  }
  return counts;
}

/** @param {Env} env @param {string} ownerEmail @param {unknown} site */
export async function cancelQueuedRequests(env, ownerEmail, site) {
  const result = await env.WAITLIST_DB.prepare(
    `UPDATE review_requests SET status = 'cancelled' WHERE owner_email = ? AND site = ? AND status = 'queued'`
  )
    .bind(ownerEmail, bare(site))
    .run();
  await env.WAITLIST_DB.prepare(
    `UPDATE review_requests SET remind_at = NULL WHERE owner_email = ? AND site = ? AND status = 'sent' AND reminded = 0`
  )
    .bind(ownerEmail, bare(site))
    .run();
  return Number(result?.meta?.changes || 0);
}

/** @param {ReviewRequestRow} row */
const rowView = (row) => ({
  id: row.id,
  name: row.name,
  contact: row.channel === "email" ? row.contact : `•••${row.contact.slice(-4)}`,
  channel: row.channel,
  status: row.status,
  reminded: Boolean(row.reminded),
  sentAt: row.sent_at || "",
  clickedAt: row.clicked_at || "",
  error: row.error || ""
});

/** @param {Env} env @param {string} ownerEmail @param {unknown} site @param {ReportKit} reportKit */
export async function reviewRequestState(env, ownerEmail, site, reportKit) {
  const destinations = await reviewDestinations(env, ownerEmail, site, reportKit);
  const kit = kitFor(destinations, reportKit, "");
  const [settings, mailbox, sms, totals, rows] =
    /** @type {[RequestSettings, import("./outreach-mail.js").MailConnectionRow | null, SmsConnectionRow | null, Record<string, number | null> | null, D1Result<ReviewRequestRow>]} */ (
      await Promise.all([
        settingsFor(env, ownerEmail, site, kit),
        loadMailConnection(env, ownerEmail),
        smsConnectionFor(env, ownerEmail),
        env.WAITLIST_DB.prepare(
          `SELECT COUNT(*) AS total, SUM(status = 'queued') AS queued, SUM(status = 'sent') AS sent,
        SUM(reminded) AS reminded, SUM(clicked_at IS NOT NULL) AS clicked, SUM(status = 'failed') AS failed,
        SUM(status = 'opted_out') AS opted_out FROM review_requests WHERE owner_email = ? AND site = ?`
        )
          .bind(ownerEmail, bare(site))
          .first(),
        env.WAITLIST_DB.prepare(
          `SELECT * FROM review_requests WHERE owner_email = ? AND site = ? ORDER BY created_at DESC, rowid DESC LIMIT 30`
        )
          .bind(ownerEmail, bare(site))
          .all()
      ])
    );
  /** @param {string} key */
  const number = (key) => Number(totals?.[key] || 0);
  return {
    destinations,
    settings,
    mailbox: mailbox?.status === "active" ? { provider: mailbox.provider, email: mailbox.mail_email } : null,
    sms: sms ? { provider: sms.provider, from: sms.from_number } : null,
    totals: {
      sent: number("sent") + number("opted_out"),
      queued: number("queued"),
      reminded: number("reminded"),
      clicked: number("clicked"),
      failed: number("failed"),
      optedOut: number("opted_out")
    },
    requests: (rows.results || []).map(rowView)
  };
}

/** @param {Env} env @param {string} ownerEmail @param {string} channel @param {number} now */
async function sentInLastDay(env, ownerEmail, channel, now) {
  const since = new Date(now - DAY_MS).toISOString();
  /** @type {{ sent: number } | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT COUNT(*) AS sent FROM review_requests WHERE owner_email = ? AND channel = ? AND
      ((sent_at >= ?) OR (reminded = 1 AND remind_at >= ?))`
  )
    .bind(ownerEmail, channel, since, since)
    .first();
  return Number(row?.sent || 0);
}

/** @param {Env} env @param {ReviewRequestRow} row @param {RequestSettings} settings @param {boolean} reminder @param {SendFetcher} fetcher */
async function deliver(env, row, settings, reminder, fetcher) {
  const tracked = trackedLink(env, row.token);
  if (row.channel === "sms") {
    const connection = await smsConnectionFor(env, row.owner_email);
    if (!connection) throw new MailError("Connect Twilio to send text messages.", "needs_reconnect");
    await sendSms(
      env,
      connection,
      row.contact,
      reviewSms({ ...settings, name: row.name, reviewLink: row.target, tracked, reminder }),
      fetcher
    );
    return;
  }
  if (!reminder) {
    const problem = await mailDomainProblem(row.contact, fetcher);
    if (problem) throw new Error(problem);
  }
  const message = reviewEmail({
    ...settings,
    name: row.name,
    reviewLink: row.target,
    tracked,
    unsubscribe: optOutLink(env, row.token),
    reminder
  });
  await sendFromMailbox(env, row.owner_email, { to: row.contact, ...message }, fetcher);
}

/** @param {Env} env @param {{ now?: number, fetcher?: SendFetcher }} [options] */
export async function runReviewRequests(env, { now = Date.now(), fetcher = safeFetch } = {}) {
  const stamp = new Date(now).toISOString();
  /** @type {D1Result<ReviewRequestRow>} */
  const due = await env.WAITLIST_DB.prepare(
    `SELECT * FROM review_requests WHERE ((status = 'queued' AND send_at <= ?) OR (status = 'sent' AND reminded = 0 AND
      clicked_at IS NULL AND remind_at IS NOT NULL AND remind_at <= ?)) AND owner_email IN (${SUBSCRIPTION_OWNERS_SQL})
      ORDER BY send_at LIMIT ?`
  )
    .bind(stamp, stamp, RUN_LIMIT)
    .all();
  /** @type {Set<string>} */
  const blocked = new Set();
  /** @type {Map<string, RequestSettings>} */
  const settingsCache = new Map();
  const result = { sent: 0, reminded: 0, failed: 0, held: 0 };
  for (const row of due.results || []) {
    const lane = `${row.owner_email}\u0000${row.channel}`;
    if (blocked.has(lane)) continue;
    if ((await sentInLastDay(env, row.owner_email, row.channel, now)) >= REVIEW_REQUEST_DAILY_CAP[row.channel]) {
      blocked.add(lane);
      result.held += 1;
      continue;
    }
    const key = `${row.owner_email}\u0000${row.site}`;
    if (!settingsCache.has(key)) settingsCache.set(key, await settingsFor(env, row.owner_email, row.site, null));
    const settings = /** @type {RequestSettings} cached just above */ (settingsCache.get(key));
    const reminder = row.status === "sent";
    try {
      await deliver(env, row, settings, reminder, fetcher);
    } catch (error) {
      if (error instanceof MailError && error.code === "needs_reconnect") {
        blocked.add(lane);
        result.held += 1;
        continue;
      }
      if (reminder) {
        await env.WAITLIST_DB.prepare(`UPDATE review_requests SET reminded = 1, remind_at = ?, error = ? WHERE id = ?`)
          .bind(
            stamp,
            cleanText(/** @type {{ message?: unknown } | null} */ (error)?.message || "The reminder didn't send.", 240),
            row.id
          )
          .run();
      } else {
        await env.WAITLIST_DB.prepare(`UPDATE review_requests SET status = 'failed', error = ? WHERE id = ?`)
          .bind(
            cleanText(/** @type {{ message?: unknown } | null} */ (error)?.message || "It didn't send.", 240),
            row.id
          )
          .run();
      }
      result.failed += 1;
      continue;
    }
    if (reminder) {
      await env.WAITLIST_DB.prepare(`UPDATE review_requests SET reminded = 1, remind_at = ? WHERE id = ?`)
        .bind(stamp, row.id)
        .run();
      result.reminded += 1;
    } else {
      const remindAt = settings.remindDays ? new Date(now + settings.remindDays * DAY_MS).toISOString() : null;
      await env.WAITLIST_DB.prepare(
        `UPDATE review_requests SET status = 'sent', sent_at = ?, remind_at = ?, error = NULL WHERE id = ?`
      )
        .bind(stamp, remindAt, row.id)
        .run();
      result.sent += 1;
    }
  }
  return result;
}

const TOKEN = /^[0-9a-f]{32}$/;

/** @param {Env} env @param {unknown} token @param {number} [now] */
export async function recordReviewClick(env, token, now = Date.now()) {
  if (!TOKEN.test(String(token || ""))) return null;
  /** @type {{ id: string, target: string, clicked_at: string | null } | null} */
  const row = await env.WAITLIST_DB.prepare(`SELECT id, target, clicked_at FROM review_requests WHERE token = ?`)
    .bind(token)
    .first();
  if (!row) return null;
  if (!row.clicked_at) {
    await env.WAITLIST_DB.prepare(`UPDATE review_requests SET clicked_at = ? WHERE id = ?`)
      .bind(new Date(now).toISOString(), row.id)
      .run();
  }
  return row.target;
}

/** @param {Env} env @param {unknown} token @returns {Promise<ReviewRequestRow | null>} */
export async function reviewRequestForToken(env, token) {
  if (!TOKEN.test(String(token || ""))) return null;
  return env.WAITLIST_DB.prepare(`SELECT * FROM review_requests WHERE token = ?`).bind(token).first();
}

/** @param {Env} env @param {{ owner_email: string, contact: string }} row @param {number} [now] */
export async function optOutReviewRequests(env, row, now = Date.now()) {
  const stamp = new Date(now).toISOString();
  await env.WAITLIST_DB.prepare(
    `INSERT OR IGNORE INTO review_request_optouts (owner_email, contact, created_at) VALUES (?, ?, ?)`
  )
    .bind(row.owner_email, row.contact, stamp)
    .run();
  await env.WAITLIST_DB.prepare(
    `UPDATE review_requests SET status = CASE WHEN status = 'queued' THEN 'cancelled' WHEN status = 'sent' THEN
      'opted_out' ELSE status END, remind_at = NULL WHERE owner_email = ? AND contact = ?`
  )
    .bind(row.owner_email, row.contact)
    .run();
}
