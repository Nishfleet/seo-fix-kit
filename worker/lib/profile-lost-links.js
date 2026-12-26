import {
  LOST_LINK_WEEKLY_CAP,
  LOST_REASON_LABELS,
  NEW_LINK_WEEKLY_CAP,
  profileLostLinks,
  profileNewLinks
} from "../../shared/profile-lost-links.js";
import { linkKey } from "../../shared/backlinks.js";
import { emailPreferencesFor } from "./audit-emails.js";
import { checkedSourcesFor } from "./backlinks.js";
import { emailSender, sendWorkerEmail } from "./email.js";
import { deliverApiWebhooks } from "./webhooks.js";
import { buildLostLinkEmail, buildNewLinkEmail } from "./won-link-watch.js";

/** @typedef {ReturnType<typeof profileNewLinks>["links"][number]} NewLinkGroup A new linking site and its pages */
/** @typedef {NewLinkGroup["entries"][number]} NewLinkEntry */
/** @typedef {{ source?: string, verified?: string, nofollow?: boolean, target?: unknown, anchor?: unknown, authority?: number | null, vendorRank?: number | null }} LiveLink A backlink that is live now */
/** @typedef {{ key: string, alerted: number, at: string, url: boolean }} SiteSeen What new_link_alerts holds for a linking site */
/** @typedef {NewLinkGroup & { reason: string, regained: boolean, site: SiteSeen | undefined, fresh: NewLinkEntry[] }} DueNewLink */
/** @typedef {{ domain: string, source: string, target: string, anchor: string, nofollow: boolean, authority: number | null, pages: number, regained: true, reason: string }} RestoredLink */

const WEEK_MS = 7 * 86_400_000;
/** @param {unknown} site */
const bare = (site) =>
  String(site || "")
    .toLowerCase()
    .replace(/^www\./, "");

const BASELINE = "";
/** @param {string} url */
const linkDomain = (url) => {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
};

/** @template {{ source: string, reason: string }} L
 * @param {Env} env @param {string} table @param {string} ownerEmail @param {string} host @param {L[]} links @param {number} cap @param {number} now
 * @param {{ removed?: Set<string> | null, liveKeys?: Set<string> | null }} [state]
 * @returns {Promise<L[]>} */
async function pickDue(env, table, ownerEmail, host, links, cap, now, { removed = null, liveKeys = null } = {}) {
  const stamp = new Date(now).toISOString();
  /** @type {D1Result<{ source_url: string, alerted: number }>} */
  const known = await env.WAITLIST_DB.prepare(
    `SELECT source_url, alerted FROM ${table} WHERE owner_email = ? AND site = ?`
  )
    .bind(ownerEmail, host)
    .all();
  const current = new Set([...links.map((link) => linkKey(link.source)), ...(removed || [])]);
  const rows = [];
  for (const row of known.results || []) {
    const key = linkKey(row.source_url);
    const settled = Number(row.alerted) === RESTORED || Number(row.alerted) === REGAINED;
    if (settled && (!current.has(key) || (Number(row.alerted) === RESTORED && liveKeys && !liveKeys.has(key)))) {
      await env.WAITLIST_DB.prepare(`DELETE FROM ${table} WHERE owner_email = ? AND site = ? AND source_url = ?`)
        .bind(ownerEmail, host, row.source_url)
        .run();
      continue;
    }
    rows.push(row);
  }
  const first = !(known.results || []).length;
  const seen = new Set(rows.map((row) => linkKey(row.source_url) || row.source_url));
  const held = new Map(
    rows.filter((row) => Number(row.alerted) === 0).map((row) => [linkKey(row.source_url), row.source_url])
  );
  /** @param {L} link */
  const keyOf = (link) => linkKey(link.source);
  if (first)
    await env.WAITLIST_DB.prepare(
      `INSERT OR IGNORE INTO ${table} (owner_email, site, source_url, reason, alerted, created_at) VALUES
        (?, ?, ?, 'baseline', -1, ?)`
    )
      .bind(ownerEmail, host, BASELINE, stamp)
      .run();
  const due = [
    ...new Map(
      links
        .filter((link) => link.source && (!seen.has(keyOf(link)) || held.has(keyOf(link))))
        .map((link) => [keyOf(link), link])
    ).values()
  ];
  if (!due.length) return [];
  /** @type {{ sent: number } | null} */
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
  const alerted = new Set(picked.map(keyOf));
  for (const link of due) {
    const state = first ? -1 : alerted.has(keyOf(link)) ? 1 : 0;
    if (held.has(keyOf(link))) {
      if (state === 1)
        await env.WAITLIST_DB.prepare(
          `UPDATE ${table} SET alerted = 1, alerted_at = ? WHERE owner_email = ? AND site = ? AND source_url = ?`
        )
          .bind(stamp, ownerEmail, host, held.get(keyOf(link)))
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
const RESTORED = 2;
const REGAINED = 3;
/** @param {{ alerted: number }} row */
const isSettled = (row) => Number(row.alerted) === RESTORED || Number(row.alerted) === REGAINED;
/** @param {unknown} value */
const isUrl = (value) => /^https?:\/\//i.test(String(value || ""));

/** @param {Env} env @param {string} ownerEmail @param {string} host @param {NewLinkGroup[]} groups @param {number} now @param {LiveLink[]} [liveLinks] @param {Set<string>} [lostNow]
 * @returns {Promise<Array<RestoredLink | DueNewLink>>} */
async function pickNewLinks(env, ownerEmail, host, groups, now, liveLinks = [], lostNow = new Set()) {
  const stamp = new Date(now).toISOString();
  /** @type {D1Result<{ source_url: string, reason: string, alerted: number, alerted_at: string | null, created_at: string }>} */
  const known = await env.WAITLIST_DB.prepare(
    `SELECT source_url, reason, alerted, alerted_at, created_at FROM new_link_alerts WHERE owner_email = ? AND site = ?`
  )
    .bind(ownerEmail, host)
    .all();
  const rows = known.results || [];
  const first = !rows.length;
  const pagesSeen = new Set(rows.filter((row) => isUrl(row.source_url)).map((row) => linkKey(row.source_url)));
  /** @type {Map<string, SiteSeen>} */
  const sites = new Map();
  for (const row of rows) {
    if (!row.source_url || row.reason === "page") continue;
    const domain = isUrl(row.source_url) ? linkDomain(row.source_url) : row.source_url;
    const at = row.alerted_at || row.created_at || "";
    const current = sites.get(domain);
    if (!current || Number(row.alerted) === 0 || (Number(current.alerted) !== 0 && at > current.at))
      sites.set(domain, { key: row.source_url, alerted: Number(row.alerted), at, url: isUrl(row.source_url) });
  }
  const lost = /** @type {{ results?: { source_url: string, reason: string, alerted: number }[] }} */ (
    await env.WAITLIST_DB.prepare(
      `SELECT source_url, reason, alerted FROM lost_link_alerts WHERE owner_email = ? AND site = ? AND source_url != ''`
    )
      .bind(ownerEmail, host)
      .all()
      .catch(() => ({ results: [] }))
  );
  const live = new Map(
    liveLinks.filter((link) => link?.source && link.verified === "live").map((link) => [linkKey(link.source), link])
  );
  /** @type {RestoredLink[]} */
  const restored = [];
  const lostDomains = new Set();
  const stillLost = new Set();
  /** @param {string} source @param {number} [state] */
  const settle = (source, state = RESTORED) =>
    env.WAITLIST_DB.prepare(
      lostNow.has(linkKey(source))
        ? `UPDATE lost_link_alerts SET alerted = ${state} WHERE owner_email = ? AND site = ? AND source_url = ?`
        : `DELETE FROM lost_link_alerts WHERE owner_email = ? AND site = ? AND source_url = ?`
    )
      .bind(ownerEmail, host, source)
      .run();
  for (const row of lost.results || []) {
    const link = live.get(linkKey(row.source_url));
    const back = link && !(row.reason === "now-nofollow" && link.nofollow);
    if (isSettled(row)) {
      if (!back) stillLost.add(linkKey(row.source_url));
      continue;
    }
    if (!back) {
      stillLost.add(linkKey(row.source_url));
      if (Number(row.alerted) === 1) lostDomains.add(linkDomain(row.source_url));
      continue;
    }
    await settle(row.source_url);
    if (Number(row.alerted) !== 1 || first) continue;
    restored.push({
      domain: linkDomain(row.source_url),
      source: row.source_url,
      target: String(link.target || ""),
      anchor: String(link.anchor || "").slice(0, 200),
      nofollow: Boolean(link.nofollow),
      authority: link.authority ?? link.vendorRank ?? null,
      pages: 1,
      regained: true,
      reason: "restored"
    });
    pagesSeen.add(linkKey(row.source_url));
  }
  for (const link of restored)
    await env.WAITLIST_DB.prepare(
      `INSERT OR IGNORE INTO new_link_alerts (owner_email, site, source_url, reason, alerted, created_at)
        VALUES (?, ?, ?, 'page', -1, ?)`
    )
      .bind(ownerEmail, host, link.source, stamp)
      .run();
  /** @type {DueNewLink[]} */
  const due = [];
  for (const group of groups) {
    const site = sites.get(group.domain);
    const restoredKeys = new Set(restored.map((link) => linkKey(link.source)));
    if ((group.entries || [group]).every((entry) => restoredKeys.has(linkKey(entry.source)))) continue;
    const fresh = (group.entries || [group]).filter((entry) => !pagesSeen.has(linkKey(entry.source)));
    const freshPages = new Set(fresh.map((entry) => linkKey(entry.source)));
    const regained =
      lostDomains.has(group.domain) &&
      fresh.length > 0 &&
      !liveLinks.some(
        (link) =>
          link?.source &&
          linkDomain(link.source) === group.domain &&
          !freshPages.has(linkKey(link.source)) &&
          !stillLost.has(linkKey(link.source))
      );
    const quiet = site?.alerted === 1 && now - Date.parse(site.at) < REARM_MS && !regained;
    if (!fresh.length && site?.alerted !== 0) continue;
    if (site && site.alerted !== 0 && quiet) continue;
    const pick = fresh[0] || group;
    due.push({ ...group, ...pick, reason: pick.nofollow ? "nofollow" : "follow", regained, site, fresh });
  }
  /** @param {DueNewLink} link @param {number} alerted */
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
  if (!due.length) return restored;
  /** @type {{ sent: number } | null} */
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
    if (link.regained && index < slots)
      for (const row of lost.results || [])
        if (Number(row.alerted) === 1 && linkDomain(row.source_url) === link.domain)
          await settle(row.source_url, REGAINED);
  }
  return [...restored, ...picked];
}

/** @param {any} env @param {any} linkProfile @param {string} host @param {any[] | null | undefined} [checked] */
export async function linkStateFor(env, linkProfile, host, checked) {
  const sources =
    checked === undefined
      ? await checkedSourcesFor(env, linkProfile?.target?.domain || host).catch(() => null)
      : checked;
  const gone = (/** @type {any} */ link) => link.verified === "removed" || link.verified === "page-gone";
  const liveLinks = [...(sources || []).filter((link) => !gone(link)), ...(linkProfile?.backlinks?.links || [])];
  const keysOf = (/** @type {any[]} */ links) =>
    new Set(links.filter((link) => link?.source).map((link) => linkKey(link.source)));
  return {
    sources,
    liveLinks,
    removed: sources ? keysOf(sources.filter(gone)) : null,
    liveKeys: sources ? keysOf(liveLinks.filter((link) => link.verified === "live")) : null
  };
}

/** @param {Env} env @param {string} ownerEmail @param {unknown} site @param {unknown} linkProfile @param {{ now?: number, checked?: unknown[] | null }} [options] */
export async function alertProfileLostLinks(env, ownerEmail, site, linkProfile, { now = Date.now(), checked } = {}) {
  const host = bare(site);
  if (!host) return [];
  const state = await linkStateFor(env, linkProfile, host, checked);
  const picked = await pickDue(
    env,
    "lost_link_alerts",
    ownerEmail,
    host,
    profileLostLinks(/** @type {import("../../shared/profile-lost-links.js").LinkProfile} */ (linkProfile)).links,
    LOST_LINK_WEEKLY_CAP,
    now,
    state
  );
  if (!picked.length) return [];
  const lost = picked.map((link) => ({
    domain: link.domain,
    page: link.source,
    reason: link.reason,
    label: /** @type {Readonly<Record<string, string | undefined>>} */ (LOST_REASON_LABELS)[link.reason] || link.reason,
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

/** @param {Env} env @param {string} ownerEmail @param {unknown} site @param {unknown} linkProfile @param {{ now?: number, checked?: unknown[] | null }} [options] */
export async function alertProfileNewLinks(env, ownerEmail, site, linkProfile, { now = Date.now(), checked } = {}) {
  const host = bare(site);
  if (!host) return [];
  const state = await linkStateFor(env, linkProfile, host, checked);
  const preferences = await emailPreferencesFor(env, ownerEmail).catch(() => null);
  const all = preferences?.newLinkScope === "all";
  const picked = await pickNewLinks(
    env,
    ownerEmail,
    host,
    profileNewLinks(/** @type {import("../../shared/profile-lost-links.js").LinkProfile} */ (linkProfile), { all })
      .links,
    now,
    state.liveLinks,
    new Set([
      ...profileLostLinks(
        /** @type {import("../../shared/profile-lost-links.js").LinkProfile} */ (linkProfile)
      ).links.map((link) => linkKey(link.source)),
      ...(state.removed || [])
    ])
  );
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
