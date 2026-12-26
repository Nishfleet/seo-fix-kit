import { emailButton } from "../../shared/email-layout.js";
import { blocksPublishing, statusAlertText, statusChanges } from "../../shared/gbp-status.js";
import { escapeHtml } from "../../shared/html.js";
import { emailPreferencesFor } from "./audit-emails.js";
import { emailSender, sendWorkerEmail } from "./email.js";
import { businessProfileStatuses } from "./google.js";
import { deliverApiWebhooks } from "./webhooks.js";

/** @typedef {import("../../shared/gbp-status.js").ListingStatusRow} ListingStatusRow */
/** @typedef {(env: Env, ownerEmail: string, host: string) => Promise<{ connected: boolean, statuses: ListingStatusRow[] }>} StatusReader */

const INK = "#0b0f0d";
const MUTED = "#6b6f6c";
const BAD = "#b42318";

/** @param {unknown} site */
const bareSite = (site) =>
  String(site || "")
    .toLowerCase()
    .replace(/^www\./, "");

/** @param {Env} env @param {string} ownerEmail @param {unknown} site */
export async function storedListingStatuses(env, ownerEmail, site) {
  /** @type {D1Result<{ location: string, title: string, state: string, duplicate_of: string, is_primary: number, checked_at: string, changed_at: string }>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT location, title, state, duplicate_of, is_primary, checked_at, changed_at FROM gbp_listing_status WHERE
      owner_email = ? AND site = ? ORDER BY is_primary DESC, title LIMIT 50`
  )
    .bind(ownerEmail, bareSite(site))
    .all();
  return (rows.results || []).map((row) => ({
    name: row.location,
    title: row.title,
    state: row.state,
    duplicateOf: row.duplicate_of,
    primary: Boolean(row.is_primary),
    checkedAt: row.checked_at,
    changedAt: row.changed_at
  }));
}

/** @param {Env} env @param {string} ownerEmail @param {unknown} site */
export async function publishingPaused(env, ownerEmail, site) {
  const row = /** @type {{ state: string } | null} */ (
    await env.WAITLIST_DB.prepare(
      `SELECT state FROM gbp_listing_status WHERE owner_email = ? AND site = ? AND is_primary = 1 LIMIT 1`
    )
      .bind(ownerEmail, bareSite(site))
      .first()
      .catch(() => null)
  );
  return blocksPublishing(row?.state);
}

/** @param {string} site @param {ListingStatusRow[]} changes @param {{ appOrigin: string, unsubscribeUrl: string }} links */
export function buildStatusEmail(site, changes, { appOrigin, unsubscribeUrl }) {
  const { subject, lines } = statusAlertText(site, changes);
  const intro = changes.some((row) => blocksPublishing(row.state))
    ? "A suspended or disabled profile drops out of Google Maps. Scheduled posts and automatic replies are paused until it is back."
    : "Google changed how it treats your Business Profile. Check it before customers notice.";
  const link = `${appOrigin}/beta/sites`;
  const why = "You get this because review alerts are on for this site.";
  const html = [
    `<p style="color:${BAD};font-size:12px;font-weight:650;letter-spacing:0.04em;margin:0 0 8px;text-transform:uppercase">Business Profile</p>`,
    `<p style="color:${INK};font-size:20px;font-weight:650;letter-spacing:-0.015em;line-height:28px;margin:0 0 12px">${escapeHtml(subject)}</p>`,
    `<p style="color:${INK};font-size:14px;line-height:21px;margin:0">${escapeHtml(intro)}</p>`,
    `<ul style="color:${INK};font-size:14px;line-height:21px;margin:16px 0 0;padding-left:18px">${lines
      .map((line) => `<li>${escapeHtml(line)}</li>`)
      .join("")}</ul>`,
    emailButton(link, "See what to do"),
    `<p style="color:${MUTED};font-size:12px;line-height:18px;margin:16px 0 0">${escapeHtml(why)}` +
      ` <a href="${escapeHtml(unsubscribeUrl)}" style="color:${MUTED};text-decoration:underline">Stop audit emails</a>.` +
      "</p>"
  ].join("");
  const text = [
    subject,
    "",
    intro,
    "",
    ...lines.map((line) => `- ${line}`),
    "",
    `See what to do: ${link}`,
    "",
    why,
    `Stop audit emails: ${unsubscribeUrl}`
  ].join("\n");
  return { subject, html, text, preheader: lines[0] || subject, tag: "listing-status" };
}

/** @param {Env} env @param {string} ownerEmail @param {string} site @param {ListingStatusRow[]} changes */
async function alertStatusChanges(env, ownerEmail, site, changes) {
  const appOrigin = String(env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com").replace(/\/+$/, "");
  await deliverApiWebhooks(env, ownerEmail, "listing.status_changed", {
    site: { host: site },
    locations: changes.slice(0, 25).map((row) => ({
      name: row.name,
      title: row.title,
      state: row.state,
      previous: row.previous || "",
      duplicate_of: row.duplicateOf || ""
    })),
    dashboard_url: `${appOrigin}/beta/sites`
  }).catch((error) => console.error("Listing status webhook failed", error));
  if (!env.EMAIL || !emailSender(env)) return;
  try {
    const preferences = await emailPreferencesFor(env, ownerEmail);
    if (!preferences?.auditEmails) return;
    const unsubscribeUrl = `${appOrigin}/email/unsubscribe/${preferences.unsubscribeToken}`;
    const message = buildStatusEmail(site, changes, { appOrigin, unsubscribeUrl });
    await sendWorkerEmail(env, { to: preferences.ownerEmail, ...message, unsubscribeUrl });
  } catch (error) {
    console.error("Listing status email failed", error);
  }
}

/** @param {Env} env @param {string} ownerEmail @param {unknown} site @param {{ now?: number, read?: StatusReader }} [options] */
export async function checkListingStatus(
  env,
  ownerEmail,
  site,
  { now = Date.now(), read = businessProfileStatuses } = {}
) {
  const host = bareSite(site);
  const found = await read(env, ownerEmail, host).catch(() => ({ connected: false, statuses: [] }));
  if (!found.connected || !found.statuses.length) return { checked: false, paused: false, changes: [] };
  const previous = await storedListingStatuses(env, ownerEmail, host);
  const changes = statusChanges(found.statuses, previous);
  const stamp = new Date(now).toISOString();
  const primary = found.statuses[0]?.name;
  await env.WAITLIST_DB.batch(
    found.statuses
      .filter((row) => row.state !== "unknown")
      .map((row) =>
        env.WAITLIST_DB.prepare(
          `INSERT INTO gbp_listing_status (owner_email, site, location, title, state, duplicate_of, is_primary,
            checked_at, changed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(owner_email, site, location) DO UPDATE
            SET title = excluded.title, state = excluded.state, duplicate_of = excluded.duplicate_of,
            is_primary = excluded.is_primary, checked_at = excluded.checked_at,
            changed_at = CASE WHEN gbp_listing_status.state = excluded.state THEN gbp_listing_status.changed_at
              ELSE excluded.changed_at END`
        ).bind(
          ownerEmail,
          host,
          row.name,
          row.title || "",
          row.state,
          row.duplicateOf || "",
          row.name === primary ? 1 : 0,
          stamp,
          stamp
        )
      )
  );
  if (changes.length) await alertStatusChanges(env, ownerEmail, host, changes);
  return { checked: true, paused: blocksPublishing(found.statuses[0]?.state), changes };
}
