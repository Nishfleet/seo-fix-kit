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

async function pickDue(env, table, ownerEmail, host, links, cap, now) {
  const stamp = new Date(now).toISOString();
  const known = await env.WAITLIST_DB.prepare(
    `SELECT source_url, alerted FROM ${table} WHERE owner_email = ? AND site = ?`
  )
    .bind(ownerEmail, host)
    .all();
  const rows = known.results || [];
  const first = !rows.length;
  const seen = new Set(rows.map((row) => row.source_url));
  const held = new Set(rows.filter((row) => Number(row.alerted) === 0).map((row) => row.source_url));
  if (first)
    await env.WAITLIST_DB.prepare(
      `INSERT OR IGNORE INTO ${table} (owner_email, site, source_url, reason, alerted, created_at) VALUES
        (?, ?, ?, 'baseline', -1, ?)`
    )
      .bind(ownerEmail, host, BASELINE, stamp)
      .run();
  const due = links.filter((link) => link.source && (!seen.has(link.source) || held.has(link.source)));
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
  const alerted = new Set(picked.map((link) => link.source));
  for (const link of due) {
    const state = first ? -1 : alerted.has(link.source) ? 1 : 0;
    if (held.has(link.source)) {
      if (state === 1)
        await env.WAITLIST_DB.prepare(
          `UPDATE ${table} SET alerted = 1, alerted_at = ? WHERE owner_email = ? AND site = ? AND source_url = ?`
        )
          .bind(stamp, ownerEmail, host, link.source)
          .run();
      continue;
    }
    await env.WAITLIST_DB.prepare(
      `INSERT OR IGNORE INTO ${table} (owner_email, site, source_url, reason, alerted, alerted_at, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(ownerEmail, host, link.source, link.reason, state, state === 1 ? stamp : null, stamp)
      .run();
  }
  return picked;
}

const REARM_MS = 30 * 86_400_000;
const isUrl = (value) => /^https?:\/\//i.test(String(value || ""));

async function pickNewLinks(env, ownerEmail, host, groups, now) {
  const stamp = new Date(now).toISOString();
  const known = await env.WAITLIST_DB.prepare(
    `SELECT source_url, reason, alerted, alerted_at, created_at FROM new_link_alerts WHERE owner_email = ? AND site = ?`
  )
    .bind(ownerEmail, host)
    .all();
  const rows = known.results || [];
  const first = !rows.length;
  const pagesSeen = new Set(rows.filter((row) => isUrl(row.source_url)).map((row) => row.source_url));
  const sites = new Map();
  for (const row of rows) {
    if (!row.source_url || row.reason === "page") continue;
    const domain = isUrl(row.source_url) ? linkDomain(row.source_url) : row.source_url;
    const at = row.alerted_at || row.created_at || "";
    const current = sites.get(domain);
    if (!current || Number(row.alerted) === 0 || (Number(current.alerted) !== 0 && at > current.at))
      sites.set(domain, { key: row.source_url, alerted: Number(row.alerted), at, url: isUrl(row.source_url) });
  }
  const lost = await env.WAITLIST_DB.prepare(
    `SELECT source_url, COALESCE(alerted_at, created_at) AS at FROM lost_link_alerts
      WHERE owner_email = ? AND site = ? AND alerted = 1`
  )
    .bind(ownerEmail, host)
    .all()
    .catch(() => ({ results: [] }));
  const lostAt = new Map();
  for (const row of lost.results || []) {
    const domain = linkDomain(row.source_url);
    if (domain && String(row.at) > (lostAt.get(domain) || "")) lostAt.set(domain, String(row.at));
  }
  const due = [];
  for (const group of groups) {
    const site = sites.get(group.domain);
    const fresh = (group.entries || [group]).filter((entry) => !pagesSeen.has(entry.source));
    const quiet = site?.alerted === 1 && now - Date.parse(site.at) < REARM_MS;
    if (site && site.alerted !== 0 && (!fresh.length || quiet)) continue;
    const pick = fresh[0] || group;
    const regained = Boolean(lostAt.get(group.domain) && (!site || lostAt.get(group.domain) > site.at));
    due.push({ ...group, ...pick, reason: pick.nofollow ? "nofollow" : "follow", regained, site, fresh });
  }
  const remember = async (link, alerted) => {
    await env.WAITLIST_DB.prepare(
      `INSERT INTO new_link_alerts (owner_email, site, source_url, reason, alerted, alerted_at, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (owner_email, site, source_url) DO UPDATE SET
        alerted = excluded.alerted, alerted_at = excluded.alerted_at, reason = excluded.reason`
    )
      .bind(ownerEmail, host, link.domain, link.reason, alerted, alerted === 1 ? stamp : null, stamp)
      .run();
    if (alerted === 0) return;
    for (const entry of (link.entries || [link]).slice(0, 50))
      await env.WAITLIST_DB.prepare(
        `INSERT OR IGNORE INTO new_link_alerts (owner_email, site, source_url, reason, alerted, created_at)
          VALUES (?, ?, ?, 'page', -1, ?)`
      )
        .bind(ownerEmail, host, entry.source, stamp)
        .run();
  };
  if (first) {
    await env.WAITLIST_DB.prepare(
      `INSERT OR IGNORE INTO new_link_alerts (owner_email, site, source_url, reason, alerted, created_at) VALUES
        (?, ?, ?, 'baseline', -1, ?)`
    )
      .bind(ownerEmail, host, BASELINE, stamp)
      .run();
    for (const link of due) await remember(link, -1);
    return [];
  }
  if (!due.length) return [];
  const recent = await env.WAITLIST_DB.prepare(
    `SELECT COUNT(*) AS sent FROM new_link_alerts WHERE owner_email = ? AND site = ? AND alerted = 1 AND
      COALESCE(alerted_at, created_at) >= ?`
  )
    .bind(ownerEmail, host, new Date(now - WEEK_MS).toISOString())
    .first();
  const slots = Math.max(0, NEW_LINK_WEEKLY_CAP - Number(recent?.sent || 0));
  const picked = due.slice(0, slots);
  for (const [index, link] of due.entries()) {
    if (link.site?.url && index < slots)
      await env.WAITLIST_DB.prepare(
        `UPDATE new_link_alerts SET reason = 'page' WHERE owner_email = ? AND site = ? AND source_url = ?`
      )
        .bind(ownerEmail, host, link.site.key)
        .run();
    await remember(link, index < slots ? 1 : 0);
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
  const picked = await pickNewLinks(env, ownerEmail, host, profileNewLinks(linkProfile, { all }).links, now);
  if (!picked.length) return [];
  const gained = picked.map((link) => ({
    domain: link.domain,
    page: link.source,
    target: link.target,
    anchor: link.anchor,
    nofollow: link.nofollow,
    authority: link.authority,
    pages: link.pages,
    regained: link.regained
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
