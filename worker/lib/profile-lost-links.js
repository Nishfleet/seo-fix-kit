import { LOST_LINK_WEEKLY_CAP, LOST_REASON_LABELS, profileLostLinks } from "../../shared/profile-lost-links.js";
import { emailPreferencesFor } from "./audit-emails.js";
import { emailSender, sendWorkerEmail } from "./email.js";
import { deliverApiWebhooks } from "./webhooks.js";
import { buildLostLinkEmail } from "./won-link-watch.js";

const WEEK_MS = 7 * 86_400_000;
const bare = (site) =>
  String(site || "")
    .toLowerCase()
    .replace(/^www\./, "");

const BASELINE = "";

export async function alertProfileLostLinks(env, ownerEmail, site, linkProfile, { now = Date.now() } = {}) {
  const host = bare(site);
  if (!host) return [];
  const { links } = profileLostLinks(linkProfile);
  const stamp = new Date(now).toISOString();
  const known = await env.WAITLIST_DB.prepare(
    `SELECT source_url, alerted FROM lost_link_alerts WHERE owner_email = ? AND site = ?`
  )
    .bind(ownerEmail, host)
    .all();
  const rows = known.results || [];
  const first = !rows.length;
  const seen = new Set(rows.map((row) => row.source_url));
  const held = new Set(rows.filter((row) => Number(row.alerted) === 0).map((row) => row.source_url));
  if (first)
    await env.WAITLIST_DB.prepare(
      `INSERT OR IGNORE INTO lost_link_alerts (owner_email, site, source_url, reason, alerted, created_at) VALUES
        (?, ?, ?, 'baseline', -1, ?)`
    )
      .bind(ownerEmail, host, BASELINE, stamp)
      .run();
  const due = links.filter((link) => link.source && (!seen.has(link.source) || held.has(link.source)));
  if (!due.length) return [];
  const recent = first
    ? null
    : await env.WAITLIST_DB.prepare(
        `SELECT COUNT(*) AS sent FROM lost_link_alerts WHERE owner_email = ? AND site = ? AND alerted = 1 AND
          COALESCE(alerted_at, created_at) >= ?`
      )
        .bind(ownerEmail, host, new Date(now - WEEK_MS).toISOString())
        .first();
  const slots = first ? 0 : Math.max(0, LOST_LINK_WEEKLY_CAP - Number(recent?.sent || 0));
  const picked = due.slice(0, slots);
  const alerted = new Set(picked.map((link) => link.source));
  for (const link of due) {
    const state = first ? -1 : alerted.has(link.source) ? 1 : 0;
    if (held.has(link.source)) {
      if (state === 1)
        await env.WAITLIST_DB.prepare(
          `UPDATE lost_link_alerts SET alerted = 1, alerted_at = ? WHERE owner_email = ? AND site = ? AND source_url = ?`
        )
          .bind(stamp, ownerEmail, host, link.source)
          .run();
      continue;
    }
    await env.WAITLIST_DB.prepare(
      `INSERT OR IGNORE INTO lost_link_alerts (owner_email, site, source_url, reason, alerted, alerted_at, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(ownerEmail, host, link.source, link.reason, state, state === 1 ? stamp : null, stamp)
      .run();
  }
  if (!picked.length) return [];
  const lost = picked.map((link) => ({
    domain: link.domain,
    page: link.source,
    reason: link.reason,
    label: LOST_REASON_LABELS[link.reason] || link.reason,
    contact: ""
  }));
  const appOrigin = String(env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com").replace(/\/+$/, "");
  await deliverApiWebhooks(env, ownerEmail, "link.lost", {
    site: { host },
    source: "profile",
    links: lost.map((row) => ({ domain: row.domain, page: row.page, reason: row.reason, contact: "" })),
    dashboard_url: `${appOrigin}/beta/sites`
  }).catch((error) => console.error("Lost link webhook failed", error));
  if (env.EMAIL && emailSender(env)) {
    try {
      const preferences = await emailPreferencesFor(env, ownerEmail);
      if (preferences?.auditEmails && preferences.lostLinkEmails) {
        const unsubscribeUrl = `${appOrigin}/email/unsubscribe/${preferences.unsubscribeToken}`;
        const message = buildLostLinkEmail(host, lost, { appOrigin, unsubscribeUrl, profile: true });
        await sendWorkerEmail(env, { to: preferences.ownerEmail, ...message, unsubscribeUrl });
      }
    } catch (error) {
      console.error("Lost link email failed", error);
    }
  }
  return lost;
}
