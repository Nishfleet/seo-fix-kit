import { emailButton, emailEyebrow, emailFootnote, emailHeading, emailText } from "../../shared/email-layout.js";
import { emailPreferencesFor } from "./audit-emails.js";
import { sendFailureIsRetryable } from "./email-guard.js";
import { emailSender, sendWorkerEmail } from "./email.js";
import { hasSubscriptionPlan } from "./paid-features.js";
import { deliverApiWebhooks } from "./webhooks.js";

/** @typedef {{ service: string, feeds: string, reconnect: string, lead?: string, impact?: string, path?: string, stopped?: boolean, products?: string, table?: string, label?: string | null }} BrokenService What an alert says about a connection that stopped working */
/** @typedef {{ owner_email: string, site_host?: string | null, updated_at?: string | null, broken_at?: string | null }} BrokenRow */

const PER_TICK = 25;

export const BROKEN_CONNECTIONS = [
  {
    table: "google_connections",
    service: "Google",
    feeds: "Search Console and GA4 data",
    products: "Google Search Console, Google Analytics",
    reconnect: "Reconnect Google"
  },
  {
    table: "bing_webmaster_connections",
    service: "Bing Webmaster Tools",
    feeds: "Bing search and backlink data",
    products: "Bing Webmaster Tools",
    reconnect: "Paste a new Bing API key"
  },
  {
    table: "microsoft_ads_connections",
    service: "Microsoft Advertising",
    feeds: "Microsoft Ads checks and changes",
    products: "Microsoft Advertising",
    reconnect: "Reconnect Microsoft Advertising"
  },
  {
    table: "openai_ads_connections",
    service: "OpenAI Ads",
    feeds: "ChatGPT ads checks and changes",
    products: "OpenAI Ads (ChatGPT ads)",
    reconnect: "Paste a new OpenAI Ads key"
  },
  {
    table: "mail_connections",
    service: "Your outreach mailbox",
    feeds: "mailbox",
    lead: "We can no longer send link outreach from your mailbox.",
    products: "Gmail or Outlook outreach",
    reconnect: "Reconnect your mailbox",
    impact:
      "Until you reconnect, scheduled follow-ups wait instead of sending, and replies from prospects aren’t picked up.",
    path: "/beta/reports"
  }
];

/** @type {Record<string, BrokenService>} */
export const BROKEN_SERVICES = {
  highlevel: {
    service: "HighLevel",
    feeds: "HighLevel lead sync",
    lead: "Your HighLevel lead sync stopped working.",
    impact: "Until you reconnect, audit leads and scores stop reaching HighLevel.",
    reconnect: "Reconnect HighLevel",
    path: "/beta/developers/integrations"
  },
  gitlab: {
    service: "GitLab",
    feeds: "GitLab merge requests",
    lead: "We can no longer open GitLab merge requests for you.",
    impact: "Until you reconnect, fixes can't be sent to GitLab as merge requests.",
    reconnect: "Connect GitLab again",
    path: "/beta/reports"
  },
  analytics: {
    service: "Your analytics tool",
    feeds: "visits and conversions",
    lead: "Your analytics tool turned away the saved key.",
    impact: "Until you paste a new key, audits for this site go without its visits and conversions.",
    reconnect: "Paste a new key",
    path: "/beta/sites"
  },
  cms: {
    service: "CMS",
    feeds: "one-click CMS fixes",
    lead: "Your CMS turned away our saved sign-in.",
    impact: "Until you reconnect it, one-click fixes and weekly template updates can't be applied to this site.",
    reconnect: "Reconnect your CMS",
    path: "/beta/reports"
  },
  "meta-templates": {
    service: "Title and description templates",
    feeds: "weekly title and description updates",
    lead: "The last weekly run of your title and description templates failed.",
    impact: "Nothing more is applied until you check the templates and their CMS connection.",
    reconnect: "Check the templates",
    path: "/beta/reports",
    stopped: true
  }
};

/** @param {Partial<Env> | null | undefined} env @param {string | null | undefined} ownerEmail @param {string} service @param {unknown} ref
 * @param {{ label?: unknown, reason?: unknown, site?: unknown }} [details] */
export async function markConnectionBroken(env, ownerEmail, service, ref, { label = "", reason = "", site = "" } = {}) {
  if (!env?.WAITLIST_DB || !ownerEmail || !BROKEN_SERVICES[service]) return;
  await env.WAITLIST_DB.prepare(
    `INSERT INTO broken_connections (owner_email, service, ref, label, reason, site_host, broken_at)
      VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (owner_email, service, ref) DO UPDATE SET label = excluded.label,
      reason = excluded.reason, site_host = excluded.site_host`
  )
    .bind(
      ownerEmail,
      service,
      String(ref || ""),
      String(label).slice(0, 120),
      String(reason).slice(0, 300),
      String(site || "").slice(0, 253),
      new Date().toISOString()
    )
    .run()
    .catch((error) => console.error("Could not record a broken connection", error));
}

/** @param {Partial<Env> | null | undefined} env @param {string | null | undefined} ownerEmail @param {string} service @param {unknown} ref */
export async function clearConnectionBroken(env, ownerEmail, service, ref) {
  if (!env?.WAITLIST_DB || !ownerEmail) return;
  await env.WAITLIST_DB.prepare(`DELETE FROM broken_connections WHERE owner_email = ? AND service = ? AND ref = ?`)
    .bind(ownerEmail, service, String(ref || ""))
    .run()
    .catch((error) => console.error("Could not clear a broken connection", error));
}

/** @param {BrokenService} connection @param {string} reason @param {{ appOrigin: string, unsubscribeUrl?: string }} links */
export function connectionBrokenMessage(connection, reason, { appOrigin, unsubscribeUrl = "" }) {
  const subject = connection.stopped
    ? `${connection.service} stopped${connection.label ? ` for ${connection.label}` : ""}`
    : `${connection.service}${connection.label ? ` (${connection.label})` : ""} disconnected from SEO Fix Kit`;
  const lead = connection.stopped
    ? `${connection.lead} ${reason}`.trim()
    : `${connection.lead || `We can no longer read your ${connection.feeds}.`} ${reason || "The sign-in was revoked or expired."}`;
  const impact =
    connection.impact ||
    "Until you reconnect, audits, alerts and charts go without this data, and scheduled client reports tell your clients this data is missing.";
  const href = `${appOrigin}${connection.path || "/beta/sites"}`;
  const why = "You get this once each time a connected account stops working.";
  const html = [
    emailEyebrow("Connection broken", "bad"),
    emailHeading(subject),
    emailText(lead),
    emailText(impact),
    emailButton(href, connection.reconnect),
    emailFootnote(why, { unsubscribeUrl })
  ].join("");
  const text = [
    subject,
    "",
    lead,
    "",
    impact,
    "",
    `${connection.reconnect}: ${href}`,
    "",
    why,
    ...(unsubscribeUrl ? [`Stop these emails: ${unsubscribeUrl}`] : [])
  ].join("\n");
  return { subject, html, text, preheader: lead, tag: "connection-broken" };
}

/** @param {Env} env @param {BrokenRow} row @param {BrokenService} connection @param {string} reason @param {string} appOrigin */
async function alertOwner(env, row, connection, reason, appOrigin) {
  if (!(await hasSubscriptionPlan(env, row.owner_email).catch(() => false))) return "skipped";
  try {
    await sendBrokenEmail(env, row.owner_email, connection, reason, appOrigin);
  } catch (error) {
    console.error("Connection alert email failed", error);
    if (sendFailureIsRetryable(error)) return "failed";
  }
  await deliverApiWebhooks(env, row.owner_email, "connection.broken", {
    ...(row.site_host ? { site: { host: row.site_host } } : {}),
    connection: {
      service: connection.service,
      ...(connection.label ? { label: connection.label } : {}),
      reason,
      since: row.updated_at || row.broken_at,
      reconnect_url: `${appOrigin}${connection.path || "/beta/sites"}`
    }
  }).catch((error) => console.error("Connection alert webhooks failed", error));
  return "alerted";
}

/** @param {Env} env @param {string} ownerEmail @param {BrokenService} connection @param {string} reason @param {string} appOrigin */
async function sendBrokenEmail(env, ownerEmail, connection, reason, appOrigin) {
  if (!env.EMAIL || !emailSender(env)) return;
  const preferences = await emailPreferencesFor(env, ownerEmail);
  if (!preferences?.auditEmails) return;
  const unsubscribeUrl = `${appOrigin}/email/unsubscribe/${preferences.unsubscribeToken}`;
  const message = connectionBrokenMessage(connection, reason, { appOrigin, unsubscribeUrl });
  await sendWorkerEmail(env, { to: preferences.ownerEmail, ...message, unsubscribeUrl });
}

/** @param {Env} env @param {number} [now] */
export async function runConnectionAlerts(env, now = Date.now()) {
  const appOrigin = env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com";
  const stamp = new Date(now).toISOString();
  /** @type {{ service: string, outcome: string }[]} */
  const outcomes = [];
  for (const connection of BROKEN_CONNECTIONS) {
    /** @type {D1Result<{ owner_email: string, last_error: string | null, updated_at: string | null }>} */
    const rows = await env.WAITLIST_DB.prepare(
      `SELECT owner_email, last_error, updated_at FROM ${connection.table} WHERE status = 'needs_reconnect' AND
        (broken_alerted_at IS NULL OR broken_alerted_at < updated_at) LIMIT ?`
    )
      .bind(PER_TICK)
      .all();
    for (const row of rows.results || []) {
      const outcome = await alertOwner(env, row, connection, String(row.last_error || ""), appOrigin);
      if (outcome !== "failed")
        await env.WAITLIST_DB.prepare(`UPDATE ${connection.table} SET broken_alerted_at = ? WHERE owner_email = ?`)
          .bind(stamp, row.owner_email)
          .run();
      outcomes.push({ service: connection.service, outcome });
    }
  }
  const broken =
    /** @type {{ results: { owner_email: string, service: string, ref: string, label: string | null, reason: string, site_host: string | null, broken_at: string }[] }} */ (
      await env.WAITLIST_DB.prepare(
        `SELECT owner_email, service, ref, label, reason, site_host, broken_at FROM broken_connections WHERE alerted_at IS NULL
      ORDER BY broken_at LIMIT ?`
      )
        .bind(PER_TICK)
        .all()
        .catch(() => ({ results: [] }))
    );
  for (const row of broken.results || []) {
    const connection = { ...BROKEN_SERVICES[row.service], label: row.label };
    const outcome = connection.service ? await alertOwner(env, row, connection, row.reason, appOrigin) : "skipped";
    if (outcome !== "failed")
      await env.WAITLIST_DB.prepare(
        `UPDATE broken_connections SET alerted_at = ? WHERE owner_email = ? AND service = ? AND ref = ?`
      )
        .bind(stamp, row.owner_email, row.service, row.ref)
        .run();
    outcomes.push({ service: connection.service || row.service, outcome });
  }
  return outcomes;
}
