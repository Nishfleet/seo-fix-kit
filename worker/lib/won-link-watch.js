import { emailButton } from "../../shared/email-layout.js";
import { escapeHtml } from "../../shared/html.js";
import { PROMISED_LINK_LABELS } from "../../shared/link-outreach.js";
import { emailPreferencesFor } from "./audit-emails.js";
import { emailSender, sendWorkerEmail } from "./email.js";
import { checkPromisedLinks } from "./link-outreach.js";
import { SUBSCRIPTION_OWNERS_SQL } from "./paid-features.js";
import { deliverApiWebhooks } from "./webhooks.js";

/** @typedef {{ prospect_domain: string, link_status: string | null, contact_email: string | null }} WonLinkRow An outreach_prospects row with a won link */
/** @typedef {{ domain: string, linkUrl: string, status: string }} CheckedLink */
/** @typedef {{ domain: string, page: string, reason: string, label: string, contact: string }} LostLink */
/** @typedef {{ domain: string, page: string, regained?: boolean, nofollow?: boolean, anchor?: string, target?: string, pages: number }} GainedLink */
/** @typedef {{ appOrigin: string, unsubscribeUrl: string }} EmailLinks */

const WATCH_EVERY_MS = 7 * 86_400_000;
const SITES_PER_RUN = 8;
const LOST = new Set(["missing", "page-gone", "nofollow", "noindex"]);
const INK = "#0b0f0d";
const MUTED = "#6b6f6c";
const BAD = "#b42318";
const GOOD = "#0f7a56";

/** @param {WonLinkRow[]} before @param {CheckedLink[]} after @returns {LostLink[]} */
export function lostWonLinks(before, after) {
  const was = new Map(before.map((row) => [row.prospect_domain, row]));
  return after
    .filter((row) => was.get(row.domain)?.link_status === "live" && LOST.has(row.status))
    .map((row) => ({
      domain: row.domain,
      page: row.linkUrl,
      reason: row.status,
      label:
        /** @type {Readonly<Record<string, string | undefined>>} */ (PROMISED_LINK_LABELS)[row.status] || row.status,
      contact: String(was.get(row.domain)?.contact_email || "")
    }));
}

/** @param {string} site @param {Pick<LostLink, "domain" | "page" | "label" | "contact">[]} lost @param {EmailLinks & { profile?: boolean }} links */
export function buildLostLinkEmail(site, lost, { appOrigin, unsubscribeUrl, profile = false }) {
  const subject = profile
    ? lost.length === 1
      ? `${site} lost a link from ${lost[0].domain}`
      : `${site} lost ${lost.length} strong links`
    : lost.length === 1
      ? `A link you won on ${lost[0].domain} is gone`
      : `${lost.length} links you won are gone`;
  const lines = lost.map(
    (row) => `${row.domain}: ${row.label.toLowerCase()} on ${row.page}${row.contact ? `. Contact: ${row.contact}` : ""}`
  );
  const intro = profile
    ? `Your latest audit of ${site} found these links gone or weakened. They're among the stronger links to your site. Ask the page owner to put the link back, or point a redirect at the page it linked to.`
    : `We re-check the links you won for ${site} every week. These were live last time and aren't now. A short, friendly note to the contact usually gets them back.`;
  const link = `${appOrigin}/beta/sites`;
  const why = profile
    ? "You get this because lost link emails are on. Turn them off under Email updates."
    : "You get this because you track won links for this site.";
  const html = [
    `<p style="color:${BAD};font-size:12px;font-weight:650;letter-spacing:0.04em;margin:0 0 8px;text-transform:uppercase">Links</p>`,
    `<p style="color:${INK};font-size:20px;font-weight:650;letter-spacing:-0.015em;line-height:28px;margin:0 0 12px">${escapeHtml(subject)}</p>`,
    `<p style="color:${INK};font-size:14px;line-height:21px;margin:0">${escapeHtml(intro)}</p>`,
    `<ul style="color:${INK};font-size:14px;line-height:21px;margin:16px 0 0;padding-left:18px">${lines
      .map((line) => `<li>${escapeHtml(line)}</li>`)
      .join("")}</ul>`,
    emailButton(link, "See your links"),
    `<p style="color:${MUTED};font-size:12px;line-height:18px;margin:16px 0 0">${escapeHtml(why)}` +
      ` <a href="${escapeHtml(unsubscribeUrl)}" style="color:${MUTED};text-decoration:underline">Stop audit emails</a>.</p>`
  ].join("");
  const text = [
    subject,
    "",
    intro,
    "",
    ...lines.map((line) => `- ${line}`),
    "",
    `See your links: ${link}`,
    "",
    why,
    `Stop audit emails: ${unsubscribeUrl}`
  ].join("\n");
  return { subject, html, text, preheader: lines[0] || subject, tag: "link-lost" };
}

/** @param {string} site @param {GainedLink[]} gained @param {EmailLinks & { all?: boolean }} links */
export function buildNewLinkEmail(site, gained, { appOrigin, unsubscribeUrl, all = false }) {
  const subject =
    gained.length === 1
      ? `${site} got a new link from ${gained[0].domain}`
      : `${site} got ${gained.length} new ${all ? "" : "strong "}links`;
  const lines = gained.map(
    (row) =>
      `${row.regained ? "Won back: " : ""}${row.domain}${row.nofollow ? " (nofollow)" : ""}: ${row.page}${row.anchor ? `, anchor "${row.anchor}"` : ""}${row.target ? ` to ${row.target}` : ""}${row.pages > 1 ? `, and ${row.pages - 1} more ${row.pages === 2 ? "page" : "pages"} on that site` : ""}`
  );
  const intro = all
    ? `Your latest audit of ${site} found these new links to your site.`
    : `Your latest audit of ${site} found these new links to your site, each from a site at least as strong as your typical linking site. A quick thank-you keeps them there, and a burst you don't recognise is worth a look.`;
  const link = `${appOrigin}/beta/sites`;
  const why = "You get this because new link emails are on. Turn them off under Email updates.";
  const html = [
    `<p style="color:${GOOD};font-size:12px;font-weight:650;letter-spacing:0.04em;margin:0 0 8px;text-transform:uppercase">Links</p>`,
    `<p style="color:${INK};font-size:20px;font-weight:650;letter-spacing:-0.015em;line-height:28px;margin:0 0 12px">${escapeHtml(subject)}</p>`,
    `<p style="color:${INK};font-size:14px;line-height:21px;margin:0">${escapeHtml(intro)}</p>`,
    `<ul style="color:${INK};font-size:14px;line-height:21px;margin:16px 0 0;padding-left:18px">${lines
      .map((line) => `<li>${escapeHtml(line)}</li>`)
      .join("")}</ul>`,
    emailButton(link, "See your links"),
    `<p style="color:${MUTED};font-size:12px;line-height:18px;margin:16px 0 0">${escapeHtml(why)}` +
      ` <a href="${escapeHtml(unsubscribeUrl)}" style="color:${MUTED};text-decoration:underline">Stop audit emails</a>.</p>`
  ].join("");
  const text = [
    subject,
    "",
    intro,
    "",
    ...lines.map((line) => `- ${line}`),
    "",
    `See your links: ${link}`,
    "",
    why,
    `Stop audit emails: ${unsubscribeUrl}`
  ].join("\n");
  return { subject, html, text, preheader: lines[0] || subject, tag: "link-gained" };
}

/** @param {Env} env @param {string} ownerEmail @param {string} site @param {LostLink[]} lost */
async function alertLost(env, ownerEmail, site, lost) {
  const appOrigin = String(env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com").replace(/\/+$/, "");
  await deliverApiWebhooks(env, ownerEmail, "link.lost", {
    site: { host: site },
    links: lost.map((row) => ({ domain: row.domain, page: row.page, reason: row.reason, contact: row.contact })),
    dashboard_url: `${appOrigin}/beta/sites`
  }).catch((error) => console.error("Lost link webhook failed", error));
  if (!env.EMAIL || !emailSender(env)) return;
  try {
    const preferences = await emailPreferencesFor(env, ownerEmail);
    if (!preferences?.auditEmails) return;
    const unsubscribeUrl = `${appOrigin}/email/unsubscribe/${preferences.unsubscribeToken}`;
    const message = buildLostLinkEmail(site, lost, { appOrigin, unsubscribeUrl });
    await sendWorkerEmail(env, { to: preferences.ownerEmail, ...message, unsubscribeUrl });
  } catch (error) {
    console.error("Lost link email failed", error);
  }
}

/** @param {Env} env @param {{ now?: number, fetcher?: (input: string | URL | Request, init?: RequestInit) => Promise<Response>, privateAddressResolver?: (host: string) => boolean | Promise<boolean> }} [options] */
export async function watchWonLinks(env, { now = Date.now(), fetcher, privateAddressResolver } = {}) {
  if (!env?.WAITLIST_DB) return { sites: 0, lost: 0 };
  /** @type {D1Result<{ owner_email: string, site_domain: string }>} */
  const due = await env.WAITLIST_DB.prepare(
    `SELECT owner_email, site_domain FROM outreach_prospects WHERE link_url != '' AND status IN ('replied', 'won')
      AND owner_email IN (${SUBSCRIPTION_OWNERS_SQL}) GROUP BY owner_email, site_domain
      HAVING MIN(COALESCE(link_checked_at, '')) < ? ORDER BY MIN(COALESCE(link_checked_at, '')) LIMIT ?`
  )
    .bind(new Date(now - WATCH_EVERY_MS).toISOString(), SITES_PER_RUN)
    .all();
  let lostCount = 0;
  for (const { owner_email: ownerEmail, site_domain: site } of due.results || []) {
    try {
      /** @type {D1Result<WonLinkRow>} */
      const before = await env.WAITLIST_DB.prepare(
        `SELECT prospect_domain, link_status, contact_email FROM outreach_prospects WHERE owner_email = ? AND
          site_domain = ? AND link_url != ''`
      )
        .bind(ownerEmail, site)
        .all();
      const after = await checkPromisedLinks(env, ownerEmail, site, {
        now,
        watch: true,
        staleBefore: new Date(now - WATCH_EVERY_MS).toISOString(),
        ...(fetcher ? { fetcher } : {}),
        ...(privateAddressResolver ? { privateAddressResolver } : {})
      });
      const lost = lostWonLinks(before.results || [], after || []);
      if (!lost.length) continue;
      lostCount += lost.length;
      await alertLost(env, ownerEmail, site, lost);
    } catch (error) {
      console.error(
        "Won link watch failed",
        site,
        /** @type {{ message?: unknown } | null} */ (error)?.message || error
      );
    }
  }
  return { sites: (due.results || []).length, lost: lostCount };
}
