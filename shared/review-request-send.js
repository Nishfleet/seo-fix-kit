import { cleanBody, isEmail } from "./outreach-mail.js";
import { reviewPolicyProblems } from "./review-requests.js";
import { cleanText } from "./text.js";

/** @typedef {`${string}.`} SettingsError @description A sentence shown to the customer. Never empty, so a truthy check
 * on `error` tells an error result from a good one. */
/** @typedef {{ name: string, email: string, phone: string }} Customer */
/** @typedef {{ subject: string, body: string, sms: string, remindDays: number }} RequestSettings */

export const REVIEW_REQUEST_BATCH_MAX = 500;
export const REVIEW_REQUEST_DAILY_CAP = Object.freeze({ email: 100, sms: 200 });
export const REMIND_DAY_CHOICES = Object.freeze([0, 3, 5, 7, 10]);
export const REASK_DAYS = 90;
const NAME_MAX = 80;
const SMS_MAX = 320;
/** @description Opt-out wording a text already carries, like "Reply STOP" or "STOP to opt out". A bare "stop", as in
 * "stop by again", does not tell the customer how to opt out. */
const OPT_OUT = /\b(?:reply|text|send|txt)\s+["']?stop\b|\bstop["']?\s+to\s+(?:opt|end|quit|cancel|unsubscribe)/i;
/** @description The review link placeholder, matched like {first name}: any case, with a space or an underscore. */
const REVIEW_LINK = /\{review[ _]link\}/i;
const REVIEW_LINKS = /\{review[ _]link\}/gi;

/** @param {unknown} value */
export function normalizePhone(value) {
  const text = String(value || "").trim();
  if (!/^\+?[0-9 ().-]{7,24}$/.test(text)) return "";
  const digits = text.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) return "";
  return text.startsWith("+") ? `+${digits}` : digits.startsWith("00") ? `+${digits.slice(2)}` : "";
}

/** @param {string} line */
function cells(line) {
  const out = [];
  let cell = "";
  let quoted = false;
  for (const char of line) {
    if (char === '"') quoted = !quoted;
    else if (!quoted && (char === "," || char === "\t" || char === ";")) {
      out.push(cell.trim());
      cell = "";
    } else cell += char;
  }
  out.push(cell.trim());
  return out.filter(Boolean);
}

/** @param {unknown} input pasted lines, or rows of { name, email, phone } */
export function parseCustomers(input) {
  const lines = Array.isArray(input)
    ? /** @type {({ name?: unknown, email?: unknown, phone?: unknown } | null | undefined)[]} */ (input).map((row) =>
        [row?.name, row?.email, row?.phone].filter(Boolean).join(",")
      )
    : String(input || "").split(/\r?\n/);
  /** @type {Customer[]} */
  const customers = [];
  const seen = new Set();
  let skipped = 0;
  for (const line of lines) {
    const parts = cells(String(line || ""));
    if (!parts.length) continue;
    const email = parts.find((part) => isEmail(part))?.toLowerCase() || "";
    const phone = parts.map(normalizePhone).find(Boolean) || "";
    if (!email && !phone) {
      if (!/^(?:name|first name|email|e-mail|phone|mobile)$/i.test(parts[0])) skipped += 1;
      continue;
    }
    const name = cleanText(
      parts.find((part) => !isEmail(part) && !normalizePhone(part) && !/^[0-9 ().+-]+$/.test(part)) || "",
      NAME_MAX
    );
    const key = email || phone;
    if (seen.has(key)) continue;
    seen.add(key);
    customers.push({ name, email, phone });
  }
  return { customers, skipped };
}

/** @param {unknown} name */
export const firstName = (name) => cleanText(String(name || "").split(/\s+/)[0] || "", 40);

/** @param {unknown} template @param {unknown} name */
function fill(template, name) {
  const first = firstName(name) || "there";
  return String(template || "").replace(/\{first[ _]name\}/gi, () => first);
}

/** @param {string} text @param {string | null | undefined} reviewLink @param {string} tracked */
function withLink(text, reviewLink, tracked) {
  const linked = Boolean(reviewLink && text.includes(reviewLink)) || REVIEW_LINK.test(text);
  const out = (reviewLink ? text.split(reviewLink).join(tracked) : text).replace(REVIEW_LINKS, () => tracked);
  return linked ? out : `${out}\n\n${tracked}`;
}

/** @param {{ subject: string, body: string, name: unknown, reviewLink?: string | null, tracked: string, unsubscribe: string, reminder?: boolean }} message */
export function reviewEmail({ subject, body, name, reviewLink, tracked, unsubscribe, reminder = false }) {
  const filled = withLink(fill(body, name), reviewLink, tracked);
  const intro = reminder
    ? `${fill("Hi {first name},", name)}\n\nJust a quick reminder in case the first email got buried. If you have a minute, an honest review helps other people find us.\n\n${tracked}`
    : filled;
  return {
    subject: reminder ? `Reminder: ${subject}` : subject,
    body: `${intro}\n\n--\nDon't want these emails? ${unsubscribe}`
  };
}

/** @param {{ sms: string, name: unknown, reviewLink?: string | null, tracked: string, reminder?: boolean }} message */
export function reviewSms({ sms, name, reviewLink, tracked, reminder = false }) {
  const base = reminder
    ? `Reminder: if you have a minute, we'd value your honest review: ${tracked}`
    : withLink(fill(sms, name), reviewLink, tracked).replace(/\n+/g, " ");
  return OPT_OUT.test(base) ? base : `${base} Reply STOP to opt out.`;
}

/** @param {{ subject?: unknown, body?: unknown, sms?: unknown, remindDays?: unknown }} [input]
 * @returns {{ error: SettingsError, settings?: undefined } | { settings: RequestSettings, error?: undefined }}
 * @description Every review policy message is a full sentence ending in a full stop. */
export function cleanRequestSettings(input = {}) {
  const subject = cleanText(input.subject || "", 160);
  const body = cleanBody(input.body, 3000);
  const sms = cleanBody(input.sms, SMS_MAX).replace(/\n+/g, " ");
  const remindDays = Number(input.remindDays ?? 5);
  if (!REMIND_DAY_CHOICES.includes(remindDays)) return { error: "Pick when the reminder goes out." };
  for (const text of [subject, body, sms]) {
    const [problem] = reviewPolicyProblems(text);
    if (problem) return { error: /** @type {SettingsError} */ (problem.message) };
  }
  return { settings: { subject, body, sms, remindDays } };
}
