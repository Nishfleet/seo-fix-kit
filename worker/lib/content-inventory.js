import { siteMarket } from "./site-market.js";
import {
  GRADE_DROP_POINTS,
  INVENTORY_LOOKBACK_DAYS,
  INVENTORY_PAGES,
  gradeDrops,
  gradeLabel,
  inventoryMonth,
  inventoryPages,
  inventorySummary,
  previousMonth
} from "../../shared/content-inventory.js";
import { buildContentScore } from "../../shared/content-score.js";
import { emailButton } from "../../shared/email-layout.js";
import { escapeHtml } from "../../shared/html.js";
import { registrableDomain } from "../../shared/link-graph.js";
import { hostKey } from "../../shared/search-data.js";
import { competitorsFromSerp, pageFacts } from "../routes/content-score.js";
import { emailPreferencesFor } from "./audit-emails.js";
import { emailSender, sendWorkerEmail } from "./email.js";
import { accessTokenFor, grantedScopes, googleConfigured, querySearchAnalytics } from "./google.js";
import { paidPlanKey } from "./spend-budget.js";
import { deliverApiWebhooks } from "./webhooks.js";

/** @typedef {{ url: string, query: string, previousScore: number, score: number }} GradeDrop */
/** @typedef {typeof import("../../shared/url-safety.js").resolvesToPrivateAddress} resolvesToPrivateAddress */
/** @typedef {{ owner_email: string, target_host: string, gsc_site_url: string }} LinkedSiteRow */
/** @typedef {{ owner_email: string, site_host: string, month: string, url: string, query: string }} PendingPageRow */
/** @typedef {{ now?: number, query?: typeof querySearchAnalytics, vendorFetcher?: typeof fetch, fetcher?: typeof fetch, privateAddressResolver?: resolvesToPrivateAddress }} GradeOptions */

const SITES_PER_TICK = 3;
const GRADES_PER_TICK = 6;
const FINISH_PER_TICK = 10;
const DAY_MS = 86_400_000;
const LAG_DAYS = 3;
const INK = "#0b0f0d";
const MUTED = "#6b6f6c";
const BAD = "#b42318";

const isoDay = (/** @type {number} */ ms) => new Date(ms).toISOString().slice(0, 10);

export const contentInventoryOn = (/** @type {Env} */ env) =>
  googleConfigured(env) && String(env?.CONTENT_INVENTORY ?? "").trim() !== "false";

async function dueSites(/** @type {Env} */ env, /** @type {string} */ month) {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT l.owner_email, l.target_host, l.gsc_site_url FROM google_site_links l
      JOIN google_connections c ON c.owner_email = l.owner_email AND c.status = 'active'
      LEFT JOIN content_inventory_sites s ON s.owner_email = l.owner_email AND s.site_host = l.target_host
      WHERE l.gsc_site_url != '' AND (s.month IS NULL OR s.month < ?) ORDER BY s.month IS NOT NULL, s.month LIMIT ?`
  )
    .bind(month, SITES_PER_TICK)
    .all();
  return /** @type {LinkedSiteRow[]} */ (rows.results || []);
}

async function markSeeded(
  /** @type {Env} */ env,
  /** @type {LinkedSiteRow} */ site,
  /** @type {string} */ month,
  /** @type {number} */ now
) {
  await env.WAITLIST_DB.prepare(
    `INSERT INTO content_inventory_sites (owner_email, site_host, gsc_site_url, month, seeded_at, alerted_at)
      VALUES (?, ?, ?, ?, ?, NULL) ON CONFLICT (owner_email, site_host) DO UPDATE SET gsc_site_url = excluded.gsc_site_url,
      month = excluded.month, seeded_at = excluded.seeded_at, alerted_at = NULL`
  )
    .bind(site.owner_email, hostKey(site.target_host), site.gsc_site_url, month, new Date(now).toISOString())
    .run();
}

async function tokenFor(/** @type {Env} */ env, /** @type {string} */ ownerEmail) {
  const connection = await env.WAITLIST_DB.prepare(
    `SELECT * FROM google_connections WHERE owner_email = ? AND status = 'active' LIMIT 1`
  )
    .bind(ownerEmail)
    .first();
  if (!connection || !grantedScopes(connection.scopes).searchConsole) return null;
  return accessTokenFor(env, connection).catch(() => null);
}

export async function seedSite(
  /** @type {Env} */ env,
  /** @type {LinkedSiteRow} */ site,
  { now = Date.now(), query = querySearchAnalytics } = {}
) {
  const month = inventoryMonth(now);
  const limit =
    INVENTORY_PAGES[/** @type {keyof typeof INVENTORY_PAGES} */ (await paidPlanKey(env, site.owner_email, ""))] || 0;
  const accessToken = limit ? await tokenFor(env, site.owner_email) : null;
  if (!accessToken) {
    await markSeeded(env, site, month, now);
    return 0;
  }
  const rows = await query(accessToken, site.gsc_site_url, {
    startDate: isoDay(now - (LAG_DAYS + INVENTORY_LOOKBACK_DAYS) * DAY_MS),
    endDate: isoDay(now - LAG_DAYS * DAY_MS),
    dimensions: ["page", "query"],
    type: "web",
    rowLimit: 25000
  });
  const host = hostKey(site.target_host);
  const pages = inventoryPages(rows, limit).filter((page) => {
    try {
      return hostKey(new URL(page.url).hostname) === host;
    } catch {
      return false;
    }
  });
  if (pages.length)
    await env.WAITLIST_DB.batch(
      pages.map((page) =>
        env.WAITLIST_DB.prepare(
          `INSERT OR IGNORE INTO content_inventory_pages (owner_email, site_host, month, url, query, clicks, impressions,
            position) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(site.owner_email, host, month, page.url, page.query, page.clicks, page.impressions, page.position)
      )
    );
  await markSeeded(env, site, month, now);
  return pages.length;
}

export async function gradePage(
  /** @type {Env} */ env,
  /** @type {PendingPageRow} */ row,
  /** @type {GradeOptions} */ options = {}
) {
  const market = await siteMarket(env, row.owner_email, row.site_host);
  const found = await competitorsFromSerp(
    env,
    {
      ownerEmail: row.owner_email,
      accessMode: "",
      keyword: row.query,
      market,
      ownDomain: registrableDomain(row.url)
    },
    { now: options.now ?? Date.now(), vendorFetcher: options.vendorFetcher }
  );
  if (!found.urls.length) return { status: "failed", note: found.note || "no-results" };
  const [own, ...rivals] = await Promise.all(
    [row.url, ...found.urls].map((url) =>
      pageFacts(url, options.fetcher, options.privateAddressResolver).catch(() => null)
    )
  );
  if (!own) return { status: "failed", note: "page-unreadable" };
  const result = buildContentScore({
    keyword: row.query,
    page: own,
    competitors: rivals.filter(Boolean),
    overview: found.overview || ""
  });
  if (result.status !== "ready") return { status: "failed", note: "competitors-unreadable" };
  return { status: "done", score: result.score, note: "" };
}

async function gradePending(/** @type {Env} */ env, /** @type {GradeOptions} */ options) {
  const rows =
    (
      await env.WAITLIST_DB.prepare(
        `SELECT owner_email, site_host, month, url, query FROM content_inventory_pages WHERE status = 'pending'
          ORDER BY month, clicks DESC LIMIT ?`
      )
        .bind(GRADES_PER_TICK)
        .all()
    ).results || [];
  for (const row of /** @type {PendingPageRow[]} */ (rows)) {
    /** @type {{ status: string, score?: number, note: string }} */
    const graded = await gradePage(env, row, options).catch((error) => ({
      status: "failed",
      note: String(error?.message || "error").slice(0, 80)
    }));
    await env.WAITLIST_DB.prepare(
      `UPDATE content_inventory_pages SET status = ?, score = ?, note = ?, checked_at = ?
        WHERE owner_email = ? AND site_host = ? AND month = ? AND url = ?`
    )
      .bind(
        graded.status,
        graded.score ?? null,
        graded.note,
        new Date(options.now ?? Date.now()).toISOString(),
        row.owner_email,
        row.site_host,
        row.month,
        row.url
      )
      .run();
  }
  return rows.length;
}

export async function inventoryRows(
  /** @type {Env} */ env,
  /** @type {string} */ ownerEmail,
  /** @type {string} */ host,
  /** @type {string} */ month
) {
  const rows =
    (
      await /** @type {Promise<{ results?: Array<{ url: string, query: string, clicks: number, impressions: number, position: number | null, score: number | null, status: string, note: string | null, checked_at: string | null }> }>} */ (
        env.WAITLIST_DB.prepare(
          `SELECT url, query, clicks, impressions, position, score, status, note, checked_at FROM content_inventory_pages
          WHERE owner_email = ? AND site_host = ? AND month = ? ORDER BY clicks DESC LIMIT 500`
        )
          .bind(ownerEmail, hostKey(host), month)
          .all()
          .catch(() => ({ results: [] }))
      )
    ).results || [];
  return rows.map((row) => ({
    url: row.url,
    query: row.query,
    clicks: Number(row.clicks) || 0,
    impressions: Number(row.impressions) || 0,
    position: row.position === null ? null : Number(row.position),
    score: row.score === null ? null : Number(row.score),
    grade: gradeLabel(row.score),
    status: row.status,
    note: row.note || "",
    checkedAt: row.checked_at || null
  }));
}

export function buildGradeDropEmail(
  /** @type {{ site: string, drops: GradeDrop[], reportUrl: string }} */ { site, drops, reportUrl },
  /** @type {{ unsubscribeUrl: string }} */ { unsubscribeUrl }
) {
  const subject =
    drops.length === 1
      ? `A page on ${site} fell behind its top results`
      : `${drops.length} pages on ${site} fell behind their top results`;
  const summary = `This month's content grades found ${drops.length === 1 ? "a page" : `${drops.length} pages`} down ${GRADE_DROP_POINTS} or more points against the pages ranking for their main search.`;
  const lines = drops.slice(0, 10).map((row) => `${row.url} ("${row.query}"): ${row.previousScore} to ${row.score}`);
  const why = `You get this because ${site} is linked to Search Console. Each month its busiest pages are graded against the pages ranking for their main search.`;
  const html = [
    `<p style="color:${BAD};font-size:12px;font-weight:650;letter-spacing:0.04em;margin:0 0 8px;text-transform:uppercase">Content grade drop</p>`,
    `<p style="color:${INK};font-size:20px;font-weight:650;letter-spacing:-0.015em;line-height:28px;margin:0 0 12px">${escapeHtml(subject)}</p>`,
    `<p style="color:${INK};font-size:14px;line-height:21px;margin:0">${escapeHtml(summary)}</p>`,
    `<ul style="color:${INK};font-size:14px;line-height:21px;margin:12px 0 0;padding-left:18px">${lines
      .map((line) => `<li>${escapeHtml(line)}</li>`)
      .join("")}</ul>`,
    emailButton(reportUrl, "See the inventory"),
    `<p style="color:${MUTED};font-size:12px;line-height:18px;margin:16px 0 0">${escapeHtml(why)}` +
      ` <a href="${escapeHtml(unsubscribeUrl)}" style="color:${MUTED};text-decoration:underline">Stop audit emails</a>.` +
      "</p>"
  ].join("");
  const text = [
    subject,
    "",
    summary,
    "",
    ...lines.map((line) => `- ${line}`),
    "",
    `See the inventory: ${reportUrl}`,
    "",
    why,
    `Stop audit emails: ${unsubscribeUrl}`
  ].join("\n");
  return { subject, html, text, preheader: summary, tag: "content-grade-drop" };
}

async function sendGradeDropEmail(
  /** @type {Env} */ env,
  /** @type {string} */ ownerEmail,
  /** @type {Parameters<typeof buildGradeDropEmail>[0]} */ alert
) {
  if (!env.EMAIL || !emailSender(env)) return;
  const preferences = await emailPreferencesFor(env, ownerEmail);
  if (!preferences?.auditEmails) return;
  const appOrigin = env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com";
  const unsubscribeUrl = `${appOrigin}/email/unsubscribe/${preferences.unsubscribeToken}`;
  await sendWorkerEmail(env, {
    to: preferences.ownerEmail,
    ...buildGradeDropEmail(alert, { unsubscribeUrl }),
    unsubscribeUrl
  });
}

async function finishSites(/** @type {Env} */ env, /** @type {string} */ month, /** @type {number} */ now) {
  const sites =
    (
      await env.WAITLIST_DB.prepare(
        `SELECT s.owner_email, s.site_host FROM content_inventory_sites s WHERE s.month = ? AND s.alerted_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM content_inventory_pages p WHERE p.owner_email = s.owner_email
            AND p.site_host = s.site_host AND p.month = s.month AND p.status = 'pending') LIMIT ?`
      )
        .bind(month, FINISH_PER_TICK)
        .all()
    ).results || [];
  for (const site of /** @type {{ owner_email: string, site_host: string }[]} */ (sites)) {
    await env.WAITLIST_DB.prepare(
      `UPDATE content_inventory_sites SET alerted_at = ? WHERE owner_email = ? AND site_host = ? AND month = ?`
    )
      .bind(new Date(now).toISOString(), site.owner_email, site.site_host, month)
      .run();
    const [current, previous] = await Promise.all([
      inventoryRows(env, site.owner_email, site.site_host, month),
      inventoryRows(env, site.owner_email, site.site_host, previousMonth(month))
    ]);
    const drops = gradeDrops(previous, current);
    if (!drops.length) continue;
    const appOrigin = env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com";
    const alert = { site: site.site_host, drops, reportUrl: `${appOrigin}/beta` };
    await sendGradeDropEmail(env, site.owner_email, alert).catch((error) =>
      console.error("Content grade email failed", error)
    );
    await deliverApiWebhooks(env, site.owner_email, "content.grade_dropped", {
      url: `https://${site.site_host}/`,
      site: { host: site.site_host, url: `https://${site.site_host}/` },
      month,
      points: GRADE_DROP_POINTS,
      summary: inventorySummary(current, previous),
      drops: drops.slice(0, 50).map((row) => ({
        url: row.url,
        query: row.query,
        score: row.score,
        previous_score: row.previousScore,
        clicks: row.clicks
      }))
    }).catch((error) => console.error("Content grade webhook failed", error));
  }
  return sites.length;
}

export async function runContentInventory(/** @type {Env} */ env, /** @type {GradeOptions} */ options = {}) {
  if (!contentInventoryOn(env) || !env.WAITLIST_DB) return { seeded: 0, graded: 0, finished: 0 };
  const now = options.now ?? Date.now();
  const month = inventoryMonth(now);
  let seeded = 0;
  for (const site of await dueSites(env, month)) {
    seeded += await seedSite(env, site, { now, query: options.query }).catch(async (error) => {
      console.error("Content inventory could not start", site.target_host, error);
      await markSeeded(env, site, month, now).catch(() => null);
      return 0;
    });
  }
  const graded = await gradePending(env, { ...options, now });
  const finished = await finishSites(env, month, now);
  return { seeded, graded, finished };
}
