import { cleanText } from "./text.js";

export const MAIL_PROVIDERS = Object.freeze({ google: "Gmail", microsoft: "Outlook" });
export const DAILY_SEND_CAP = 40;
export const MAX_FOLLOW_UPS = 2;
export const FOLLOW_UP_DAYS = Object.freeze([3, 5, 7, 10, 14]);

export function cleanBody(value, max = 6000) {
  return String(value || "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max);
}

export function isEmail(value) {
  const text = String(value || "").trim();
  return text.length <= 254 && /^[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)*\.[A-Z]{2,24}$/i.test(text);
}

export const DEFAULT_TEMPLATES = Object.freeze([
  {
    id: "competitor-links",
    name: "You link to similar pages",
    subject: "A resource for your {topic} page",
    body: "Hi {first_name},\n\nI saw {prospect} links to {competitor} for {topic}. We put together {my_page}, which covers it in more depth and is kept up to date.\n\nIf it's useful, it might be worth adding next to the others. Either way, thanks for the work you put into {prospect}.\n\n{my_name}\n{my_site}"
  },
  {
    id: "ranks-for-keyword",
    name: "You rank for our topic",
    subject: "Something to add to your {topic} piece",
    body: "Hi {first_name},\n\nYour page on {topic} came up when I searched for it, and it's a good read. We wrote {my_page}, which adds {angle}.\n\nWould it be a fit as an extra source for your readers?\n\n{my_name}\n{my_site}"
  },
  {
    id: "broken-link",
    name: "Your page links to a dead page",
    subject: "A dead link on {prospect}",
    body: "Hi {first_name},\n\nOn {their_page} you link to {dead_url}{dead_title_note}, which now returns a 404, so your readers hit an error page.\n\nWe have {my_page}, which covers the same thing and is kept up to date, if you'd like a working link to swap in.\n\n{my_name}\n{my_site}"
  },
  {
    id: "ai-cited-list",
    name: "Your list is cited by AI answers",
    subject: "A suggestion for your {topic} list",
    body: "Hi {first_name},\n\nAI answers quote your list on {topic}, so it's clearly the one people trust. We'd love to be considered for it: {my_page}.\n\n{proof_lines}\n\n{my_name}\n{my_site}"
  }
]);

export const FOLLOW_UP_BODIES = Object.freeze([
  "Hi {first_name},\n\nJust bumping this up in case it got buried. Happy to help with anything you need for it.\n\n{my_name}",
  "Hi {first_name},\n\nLast note from me on this. If it isn't a fit, no worries at all, and I won't follow up again.\n\n{my_name}"
]);

const template = (id) => DEFAULT_TEMPLATES.find((row) => row.id === id);

export function templateFor(opportunity = {}) {
  if (opportunity.brokenLink?.deadUrl) return template("broken-link");
  if (opportunity.listUrl) return template("ai-cited-list");
  if ((opportunity.linksTo || []).length) return template("competitor-links");
  return template("ranks-for-keyword");
}

export const PROOF_FALLBACK = "Happy to send anything that helps you judge it.";

/** @param {{ testLogin?: string, pricing?: string, number?: string }} [proof] what a list writer needs to judge a
 * product without asking: a login to try it, today's pricing and one number nobody else has
 * @returns {string} */
export function proofLines(proof = {}) {
  const login = cleanText(proof.testLogin || "", 300);
  const pricing = cleanText(proof.pricing || "", 300);
  const number = cleanText(proof.number || "", 300);
  const lines = [
    ...(login ? [`To try it yourself: ${login}`] : []),
    ...(pricing ? [`Current pricing: ${pricing}`] : []),
    ...(number ? [`One number you won't find elsewhere: ${number}`] : [])
  ];
  return lines.length ? `So you can judge it without asking:\n${lines.join("\n")}` : PROOF_FALLBACK;
}

export function pitchVariables(opportunity = {}, { site = "", myName = "", contactName = "", proof = {} } = {}) {
  const topic = opportunity.keywords?.[0]?.keyword || opportunity.prompts?.[0] || "this topic";
  const broken = opportunity.brokenLink?.deadUrl ? opportunity.brokenLink : null;
  const myPage = opportunity.pitchUrl || (broken ? "" : site ? `https://${site}/` : "");
  return {
    first_name: cleanText(contactName, 60) || "there",
    prospect: opportunity.domain || "",
    competitor: (opportunity.linksTo || [])[0] || "other sites",
    topic,
    ...(myPage ? { my_page: myPage } : {}),
    ...(broken
      ? {
          their_page: cleanText(broken.from || `a page on ${opportunity.domain || "your site"}`, 500),
          dead_url: cleanText(broken.deadUrl, 500),
          dead_title: cleanText(broken.deadTitle || "", 160),
          dead_title_note: broken.deadTitle ? ` (“${cleanText(broken.deadTitle, 160)}”)` : ""
        }
      : {}),
    angle: "a worked example and current numbers",
    proof_lines: proofLines(proof),
    my_site: site,
    ...(cleanText(myName, 80) ? { my_name: cleanText(myName, 80) } : {})
  };
}

export function fillTemplate(text, variables = {}) {
  return String(text || "").replace(/\{([a-z_]+)\}/g, (whole, key) =>
    Object.hasOwn(variables, key) ? String(variables[key] ?? "") : whole
  );
}

export function unfilledFields(text) {
  return [...new Set([...String(text || "").matchAll(/\{([a-z_]+)\}/g)].map((match) => match[1]))];
}

export function followUpPlan(input, sentAt) {
  const rows = Array.isArray(input) ? input.slice(0, MAX_FOLLOW_UPS) : [];
  let offset = 0;
  const plan = [];
  for (const [index, row] of rows.entries()) {
    const days = Number(row?.days);
    const body = cleanBody(row?.body);
    if (!FOLLOW_UP_DAYS.includes(days) || !body)
      return { ok: false, error: "Each follow-up needs a body and a wait of 3, 5, 7, 10 or 14 days." };
    offset += days;
    plan.push({ step: index + 1, body, sendAt: new Date(Date.parse(sentAt) + offset * 86_400_000).toISOString() });
  }
  return { ok: true, plan };
}

const encodeHeader = (value) =>
  /^[\x20-\x7e]*$/.test(value) ? value : `=?UTF-8?B?${bytesToBase64(new TextEncoder().encode(value))}?=`;

function bytesToBase64(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function base64Url(text) {
  return bytesToBase64(new TextEncoder().encode(text)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const headerSafe = (value) =>
  String(value || "")
    .replace(/[\r\n]+/g, " ")
    .trim();

export function mimeMessage({ from = "", to, subject, body, inReplyTo = "", messageId = "" }) {
  const lines = [
    ...(from ? [`From: ${headerSafe(from)}`] : []),
    `To: ${headerSafe(to)}`,
    `Subject: ${encodeHeader(headerSafe(subject))}`,
    ...(messageId ? [`Message-ID: ${headerSafe(messageId)}`] : []),
    ...(inReplyTo ? [`In-Reply-To: ${headerSafe(inReplyTo)}`, `References: ${headerSafe(inReplyTo)}`] : []),
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    bytesToBase64(new TextEncoder().encode(String(body || "").replace(/\r?\n/g, "\r\n")))
      .match(/.{1,76}/g)
      ?.join("\r\n") || ""
  ];
  return lines.join("\r\n");
}

const addressOf = (value) => (String(value || "").match(/<([^>]+)>/)?.[1] || String(value || "")).trim().toLowerCase();

const BOUNCE_SENDER = /mailer-daemon|postmaster|mail-delivery|^bounces?[+@]/;
const DISPOSABLE_DOMAINS = new Set([
  "mailinator.com",
  "guerrillamail.com",
  "10minutemail.com",
  "tempmail.com",
  "temp-mail.org",
  "yopmail.com",
  "trashmail.com",
  "sharklasers.com",
  "getnada.com",
  "dispostable.com",
  "maildrop.cc",
  "throwawaymail.com"
]);

export const disposableAddress = (address) => DISPOSABLE_DOMAINS.has(String(address).split("@")[1] || "");

export function threadOutcome(messages, ownAddress) {
  const own = addressOf(ownAddress);
  let bounced = false;
  for (const message of messages || []) {
    const from = addressOf(message?.from);
    if (!from || from === own) continue;
    if (BOUNCE_SENDER.test(from)) bounced = true;
    else return "replied";
  }
  return bounced ? "bounced" : "";
}

export function replyFromThread(messages, ownAddress) {
  const own = addressOf(ownAddress);
  return (
    (messages || []).find((message) => {
      const from = addressOf(message?.from);
      return from && from !== own && !BOUNCE_SENDER.test(from);
    }) || null
  );
}

export function followUpSubject(subject) {
  const text = String(subject || "").trim();
  return /^re:/i.test(text) ? text : `Re: ${text}`;
}
