import { emailLayout } from "../../shared/email-layout.js";
import { SUPPORT_EMAIL, emailHelpLine } from "../../shared/email-layout-text.js";
import { languageDirection } from "../../shared/report-language.js";
import { normalizeEmail } from "./text.js";
import {
  BULK_QUOTA_RESERVED,
  DAILY_LIMIT_EXCEEDED,
  RECIPIENT_SUPPRESSED,
  emailErrorCode,
  logEmailSend,
  recordSendFailure,
  screenRecipients
} from "./email-guard.js";

const EMAIL_PROVIDER = "cloudflare_email";
const INTERNAL_EMAIL_TAGS = new Set([
  "fix-pack-delivery",
  "fix-pack-payment",
  "fix-pack-status",
  "ops-alert",
  "ops-digest",
  "repair-sprint-payment"
]);

function emailDomain(value) {
  const match = String(value || "")
    .toLowerCase()
    .match(/@([a-z0-9.-]+\.[a-z]{2,})\b/i);
  return match?.[1] || "";
}

function configuredInternalDomains(env, from) {
  const domains = new Set([emailDomain(from)].filter(Boolean));
  for (const domain of String(env.INTERNAL_EMAIL_DOMAINS || "").split(",")) {
    const normalized = domain.trim().toLowerCase().replace(/^@+/, "");
    if (normalized) domains.add(normalized);
  }
  return domains;
}

function allRecipientsMatchInternalDomains(env, to, from) {
  const domains = configuredInternalDomains(env, from);
  const recipients = Array.isArray(to) ? to : [to];
  return Boolean(
    domains.size && recipients.length && recipients.every((recipient) => domains.has(emailDomain(recipient)))
  );
}

const emailSender = (env) => String(env.SEOFIXKIT_EMAIL_FROM || "").trim();

/** @param {string} help */
const footerText = (help) => `\n\n--\nSEO Fix Kit · https://seofixkit.com\n${help}`;

const EMAIL_FOOTER_TEXT = footerText(emailHelpLine());

function shouldSkipOwnedInternalEmail(env, { to, tag }) {
  const from = emailSender(env);
  const internalToken = String(env.INTERNAL_EMAIL_TOKEN || "").trim();
  return Boolean(
    internalToken && INTERNAL_EMAIL_TAGS.has(String(tag || "")) && allRecipientsMatchInternalDomains(env, to, from)
  );
}

async function sendWorkerEmail(
  env,
  {
    to,
    subject,
    text,
    html,
    preheader = "",
    tag,
    unsubscribeUrl = "",
    replyTo: visitorReplyTo = "",
    brand = null,
    sender = null,
    language = "en",
    layoutText = null
  }
) {
  const from = sender?.from || emailSender(env);
  const layoutBrand = brand || (sender?.brandName ? { name: sender.brandName } : null);
  const replyTo = normalizeEmail(sender?.replyTo || visitorReplyTo || env.SEOFIXKIT_REPLY_TO || "");
  const headers = {};
  if (tag) headers["X-SEOFIXKIT-Tag"] = tag;
  // upstream: RFC 8058 one-click unsubscribe; Gmail and Yahoo require it for bulk senders.
  if (/^https:\/\//.test(unsubscribeUrl)) {
    headers["List-Unsubscribe"] = `<${unsubscribeUrl}>`;
    headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
  }
  const screened = await screenRecipients(env, { to, tag });
  const send = env.EMAIL.send({
    from,
    to: screened.to,
    subject,
    html: emailLayout({
      preheader,
      body: html || "",
      brand: layoutBrand,
      language,
      dir: languageDirection(String(language || "en").split("-")[0]),
      layoutText
    }),
    text: `${text || ""}${layoutBrand ? `\n\n--\n${layoutBrand.footer || layoutBrand.name}` : layoutText?.help ? footerText(layoutText.help) : EMAIL_FOOTER_TEXT}`,
    ...(replyTo ? { replyTo } : {}),
    ...(Object.keys(headers).length ? { headers } : {})
  });
  let result;
  try {
    result = await send;
  } catch (error) {
    await recordSendFailure(env, { tag, hashes: screened.hashes, error });
    throw error;
  }
  await logEmailSend(env, { tag, hashes: screened.hashes, status: "sent", messageId: result?.messageId || "" });
  return { messageId: result?.messageId || "" };
}

const RETRY_DELAYS_MS = [400, 1600];
const NOT_RETRIED = new Set([RECIPIENT_SUPPRESSED, BULK_QUOTA_RESERVED, DAILY_LIMIT_EXCEEDED]);

async function sendWorkerEmailWithRetry(env, message, { delays = RETRY_DELAYS_MS, wait = defaultWait } = {}) {
  let lastError;
  for (let attempt = 0; attempt <= delays.length; attempt += 1) {
    if (attempt) await wait(delays[attempt - 1]);
    try {
      return await sendWorkerEmail(env, message);
    } catch (error) {
      lastError = error;
      if (NOT_RETRIED.has(emailErrorCode(error))) break;
    }
  }
  console.error(
    "Email failed after retries",
    message.tag || "",
    lastError instanceof Error ? lastError.message : lastError
  );
  throw lastError;
}

const defaultWait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export {
  EMAIL_FOOTER_TEXT,
  EMAIL_PROVIDER,
  SUPPORT_EMAIL,
  emailSender,
  shouldSkipOwnedInternalEmail,
  sendWorkerEmail,
  sendWorkerEmailWithRetry
};
