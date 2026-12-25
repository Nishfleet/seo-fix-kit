import { registrableDomain } from "./link-graph.js";
import { isEmail } from "./outreach-mail.js";

export const PUBLIC_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "msn.com",
  "yahoo.com",
  "icloud.com",
  "me.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "gmx.com",
  "yandex.com",
  "zoho.com"
]);

export const DO_NOT_CONTACT_REASONS = Object.freeze({
  opted_out: "Asked to be removed",
  refused: "Said no",
  manual: "Added by you",
  imported: "Imported"
});

export const DO_NOT_CONTACT_LIMIT = 5000;
export const RECENT_CONTACT_DAYS = 30;

/** @typedef {{ kind: "email" | "domain", entry: string }} DoNotContactEntry */
/** @typedef {{ from?: string, subject?: string, snippet?: string }} MailMessage */

/** @param {unknown} value @returns {DoNotContactEntry | null} */
export function doNotContactEntry(value) {
  const text = String(value || "")
    .trim()
    .replace(/^["'<(]+|["'>),.;]+$/g, "")
    .replace(/^mailto:/i, "")
    .toLowerCase();
  if (!text || text.length > 254) return null;
  if (text.includes("@") && !text.startsWith("@")) return isEmail(text) ? { kind: "email", entry: text } : null;
  const domain = registrableDomain(text.replace(/^@/, ""));
  if (!domain || !domain.includes(".") || PUBLIC_EMAIL_DOMAINS.has(domain)) return null;
  if (!/^[a-z0-9.-]+\.[a-z]{2,24}$/.test(domain)) return null;
  return { kind: "domain", entry: domain };
}

/** @param {unknown} input @returns {{ entries: DoNotContactEntry[], skipped: number }} */
export function parseDoNotContact(input) {
  const tokens = (Array.isArray(input) ? input : String(input || "").split(/[\s,;|]+/))
    .map((token) => String(token || "").trim())
    .filter(Boolean);
  /** @type {Map<string, DoNotContactEntry>} */
  const seen = new Map();
  let skipped = 0;
  for (const token of tokens) {
    const parsed = doNotContactEntry(token);
    if (!parsed) {
      skipped += 1;
      continue;
    }
    if (!seen.has(parsed.entry) && seen.size < DO_NOT_CONTACT_LIMIT) seen.set(parsed.entry, parsed);
  }
  return { entries: [...seen.values()], skipped };
}

/** @param {{ to?: string | null, domain?: string | null }} [target] @returns {string[]} */
export function doNotContactKeys({ to = "", domain = "" } = {}) {
  const address = String(to || "")
    .trim()
    .toLowerCase();
  const keys = new Set();
  if (isEmail(address)) {
    keys.add(address);
    const mailDomain = registrableDomain(address.split("@")[1]);
    if (mailDomain && !PUBLIC_EMAIL_DOMAINS.has(mailDomain)) keys.add(mailDomain);
  }
  const prospect = registrableDomain(domain);
  if (prospect && !PUBLIC_EMAIL_DOMAINS.has(prospect)) keys.add(prospect);
  return [...keys];
}

/** @template {{ entry?: string | null }} T @param {T[] | null | undefined} entries @param {{ to?: string | null, domain?: string | null }} [target] @returns {T | null} */
export function doNotContactHit(entries, target) {
  const keys = new Set(doNotContactKeys(target));
  return (entries || []).find((row) => keys.has(String(row?.entry || "").toLowerCase())) || null;
}

const OPT_OUT =
  /\b(unsubscribe|opt(?:ed)?[\s-]?out|remove\s+(?:me|us|my\s+(?:email|address))|take\s+(?:me|us)\s+off|(?:stop|quit)\s+(?:e-?mailing|contacting|messaging|sending|spamming)|(?:do\s+not|don[’']?t|never)\s+(?:contact|e-?mail|write\s+to|message)\s+(?:me|us)|no\s+(?:more|further)\s+e-?mails|not\s+interested[,.!\s]+(?:please\s+)?(?:stop|remove|don))/i;

/** @param {unknown} text */
export function optOutText(text) {
  return OPT_OUT.test(String(text || "").replace(/\s+/g, " "));
}

/** @param {unknown} value */
const addressOf = (value) => (String(value || "").match(/<([^>]+)>/)?.[1] || String(value || "")).trim().toLowerCase();

/** @param {unknown} value */
const bareSubject = (value) =>
  String(value || "")
    .replace(/^\s*(?:(?:re|aw|sv|fwd?):\s*)+/i, "")
    .trim()
    .toLowerCase();

/** @param {MailMessage[] | null | undefined} messages @param {unknown} ownAddress @returns {string} the address that asked to stop, or "" */
export function optOutReply(messages, ownAddress) {
  const own = addressOf(ownAddress);
  const ownSubjects = new Set(
    (messages || [])
      .filter((message) => addressOf(message?.from) === own)
      .map((message) => bareSubject(message.subject))
  );
  for (const message of messages || []) {
    const from = addressOf(message?.from);
    if (!from || from === own || /mailer-daemon|postmaster|mail-delivery|^bounces?[+@]/.test(from)) continue;
    const subject = bareSubject(message?.subject);
    const text = `${ownSubjects.has(subject) ? "" : subject}\n${message?.snippet || ""}`;
    if (optOutText(text)) return from;
  }
  return "";
}

/** @param {{ site?: string | null, sentAt?: string | null, to?: string | null } | null | undefined} row @param {number} [now] */
export function recentContactNote(row, now = Date.now()) {
  if (!row?.site || !row?.sentAt) return "";
  const sent = Date.parse(row.sentAt);
  if (!Number.isFinite(sent) || now - sent > RECENT_CONTACT_DAYS * 86_400_000) return "";
  const day = new Date(sent).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  return `Already emailed for ${row.site} on ${day}${row.to ? ` (${row.to})` : ""}.`;
}
