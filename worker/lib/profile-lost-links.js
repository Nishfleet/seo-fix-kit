import {
  LOST_LINK_WEEKLY_CAP,
  LOST_REASON_LABELS,
  NEW_LINK_WEEKLY_CAP,
  profileLostLinks,
  profileNewLinks
} from "../../shared/profile-lost-links.js";
import { emailPreferencesFor } from "./audit-emails.js";
import { emailSender, sendWorkerEmail } from "./email.js";
import { deliverApiWebhooks } from "./webhooks.js";
import { buildLostLinkEmail, buildNewLinkEmail } from "./won-link-watch.js";

const WEEK_MS = 7 * 86_400_000;
const bare = (site) =>
  String(site || "")
    .toLowerCase()
    .replace(/^www\./, "");

const BASELINE = "";
const linkDomain = (url) => {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
};

/** @param {(value: string) => string} [keyOf] */
async function pickDue(env, table, ownerEmail, host, links, cap, now, keyOf = (value) => value) {
  const stamp = new Date(now).toISOString();
  const known = await env.WAITLIST_DB.prepare(
    `SELECT source_url, alerted FROM ${table} WHERE owner_email = ? AND site = ?`
  )
    .bind(ownerEmail, host)
    .all();
  const rows = (known.results || []).map((row) => ({ ...row, key: row.source_url && keyOf(row.source_url) }));
  const first = !rows.length;
  const seen = new Set(rows.map((row) => row.key));
  const heldRows = new Map(rows.filter((row) => Number(row.alerted) === 0).map((row) => [row.key, row.source_url]));
  const held = new Set(heldRows.keys());
  links = links.map((link) => ({ ...link, key: keyOf(link.source) }));
  if (first)
    await env.WAITLIST_DB.prepare(
      `INSERT OR IGNORE INTO ${table} (owner_email, site, source_url, reason, alerted, created_at) VALUES
        (?, ?, ?, 'baseline', -1, ?)`
    )
      .bind(ownerEmail, host, BASELINE, stamp)
      .run();
  const due = links.filter((link) => link.key && (!seen.has(link.key) || held.has(link.key)));
  if (!due.length) return [];
  const recent = first
    ? null
    : await env.WAITLIST_DB.prepare(
        `SELECT COUNT(*) AS sent FROM ${table} WHERE owner_email = ? AND site = ? AND alerted = 1 AND
          COALESCE(alerted_at, created_at) >= ?`
      )
        .bind(ownerEmail, host, new Date(now - WEEK_MS).toISOString())
        .first();
  const slots = first ? 0 : Math.max(0, cap - Number(recent?.sent || 0));
  const picked = due.slice(0, slots);
  const alerted = new Set(picked.map((link) => link.key));
  for (const link of due) {
    const state = first ? -1 : alerted.has(link.key) ? 1 : 0;
    if (held.has(link.key)) {
      if (state === 1)
        await env.WAITLIST_DB.prepare(
          `UPDATE ${table} SET alerted = 1, alerted_at = ? WHERE owner_email = ? AND site = ? AND source_url = ?`
        )
          .bind(stamp, ownerEmail, host, heldRows.get(link.key))
          .run();
      continue;
    }
    await env.WAITLIST_DB.prepare(
      `INSERT OR IGNORE INTO ${table} (owner_email, site, source_url, reason, alerted, alerted_at, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(ownerEmail, host, link.key, link.reason, state, state === 1 ? stamp : null, stamp)
      .run();
  }
  return picked;
}

export async function alertProfileLostLinks(env, ownerEmail, site, linkProfile, { now = Date.now() } = {}) {
  const host = bare(site);
  if (!host) return [];
  const picked = await pickDue(
    env,
    "lost_link_alerts",
    ownerEmail,
    host,
    profileLostLinks(linkProfile).links,
    LOST_LINK_WEEKLY_CAP,
    now
  );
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

export async function alertProfileNewLinks(env, ownerEmail, site, linkProfile, { now = Date.now() } = {}) {
  const host = bare(site);
  if (!host) return [];
  const preferences = await emailPreferencesFor(env, ownerEmail).catch(() => null);
  const all = preferences?.newLinkScope === "all";
  const picked = await pickDue(
    env,
    "new_link_alerts",
    ownerEmail,
    host,
    profileNewLinks(linkProfile, { all }).links,
    NEW_LINK_WEEKLY_CAP,
    now,
    (value) => (/^https?:\/\//i.test(value) ? linkDomain(value) : value)
  );
  if (!picked.length) return [];
  const gained = picked.map((link) => ({
    domain: link.domain,
    page: link.source,
    target: link.target,
    anchor: link.anchor,
    nofollow: link.nofollow,
    authority: link.authority,
    pages: link.pages
  }));
  const appOrigin = String(env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com").replace(/\/+$/, "");
  await deliverApiWebhooks(env, ownerEmail, "link.gained", {
    site: { host },
    scope: all ? "all" : "strong",
    links: gained,
    dashboard_url: `${appOrigin}/beta/sites`
  }).catch((error) => console.error("New link webhook failed", error));
  if (env.EMAIL && emailSender(env) && preferences?.auditEmails && preferences.newLinkEmails) {
    try {
      const unsubscribeUrl = `${appOrigin}/email/unsubscribe/${preferences.unsubscribeToken}`;
      const message = buildNewLinkEmail(host, gained, { appOrigin, unsubscribeUrl, all });
      await sendWorkerEmail(env, { to: preferences.ownerEmail, ...message, unsubscribeUrl });
    } catch (error) {
      console.error("New link email failed", error);
    }
  }
  return gained;
}
