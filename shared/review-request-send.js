import { cleanBody, isEmail } from "./outreach-mail.js";
import { reviewPolicyProblems } from "./review-requests.js";
import { cleanText } from "./text.js";

export const REVIEW_REQUEST_BATCH_MAX = 500;
export const REVIEW_REQUEST_DAILY_CAP = Object.freeze({ email: 100, sms: 200 });
export const REMIND_DAY_CHOICES = Object.freeze([0, 3, 5, 7, 10]);
export const REASK_DAYS = 90;
const NAME_MAX = 80;
const SMS_MAX = 320;

export function normalizePhone(value) {
  const text = String(value || "").trim();
  if (!/^\+?[0-9 ().-]{7,24}$/.test(text)) return "";
  const digits = text.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) return "";
  return text.startsWith("+") ? `+${digits}` : digits.startsWith("00") ? `+${digits.slice(2)}` : "";
}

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

export function parseCustomers(input) {
  const lines = Array.isArray(input)
    ? input.map((row) => [row?.name, row?.email, row?.phone].filter(Boolean).join(","))
    : String(input || "").split(/\r?\n/);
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

export const firstName = (name) => cleanText(String(name || "").split(/\s+/)[0] || "", 40);

function fill(template, name) {
  return String(template || "").replace(/\{first[ _]name\}/gi, firstName(name) || "there");
}

function withLink(text, reviewLink, tracked) {
  if (reviewLink && text.includes(reviewLink)) return text.split(reviewLink).join(tracked);
  if (text.includes("{review link}")) return text.replace(/\{review link\}/gi, tracked);
  return `${text}\n\n${tracked}`;
}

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

export function reviewSms({ sms, name, reviewLink, tracked, reminder = false }) {
  const base = reminder
    ? `Reminder: if you have a minute, we'd value your honest review: ${tracked}`
    : withLink(fill(sms, name), reviewLink, tracked).replace(/\n+/g, " ");
  return /\bstop\b/i.test(base) ? base : `${base} Reply STOP to opt out.`;
}

export function cleanRequestSettings(input = {}) {
  const subject = cleanText(input.subject || "", 160);
  const body = cleanBody(input.body, 3000);
  const sms = cleanBody(input.sms, SMS_MAX).replace(/\n+/g, " ");
  const remindDays = Number(input.remindDays ?? 5);
  if (!REMIND_DAY_CHOICES.includes(remindDays)) return { error: "Pick when the reminder goes out." };
  for (const text of [subject, body, sms]) {
    const [problem] = reviewPolicyProblems(text);
    if (problem) return { error: problem.message };
  }
  return { settings: { subject, body, sms, remindDays } };
}
