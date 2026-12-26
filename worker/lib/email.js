import { emailLayout } from "../../shared/email-layout.js";
import { SUPPORT_EMAIL, emailHelpLine } from "../../shared/email-layout-text.js";
import { languageDirection } from "../../shared/report-language.js";
import { normalizeEmail } from "./text.js";
import {
  canRetryNow,
  emailErrorCode,
  logEmailSend,
  recipientHash,
  recordSendFailure,
  screenRecipients
} from "./email-guard.js";
import { addEmailUtmTags } from "./email-utm.js";

const EMAIL_PROVIDER = "cloudflare_email";
const INTERNAL_EMAIL_TAGS = new Set([
  "fix-pack-delivery",
  "fix-pack-payment",
  "fix-pack-status",
  "repair-sprint-payment"
]);

/** @typedef {{ from?: string | { name: string, email: string }, brandName?: string, replyTo?: string, custom?: boolean }} EmailSender */
/** @typedef {{ to: string | string[], subject: string, text?: string, html?: string, preheader?: string, tag?: string,
 *   unsubscribeUrl?: string, replyTo?: string, brand?: { name: string, logoUrl?: string, color?: string, footer?: string } | null,
 *   sender?: EmailSender | null, language?: string, layoutText?: { help?: string } | null, owner?: string }} WorkerEmail */

/** @param {unknown} value @returns {string} */
function emailDomain(value) {
  const match = String(value || "")
    .toLowerCase()
    .match(/@([a-z0-9.-]+\.[a-z]{2,})\b/i);
  return match?.[1] || "";
}

/** @param {Partial<Env>} env @param {unknown} from @returns {Set<string>} */
function configuredInternalDomains(env, from) {
  const domains = new Set([emailDomain(from)].filter(Boolean));
  for (const domain of String(env.INTERNAL_EMAIL_DOMAINS || "").split(",")) {
    const normalized = domain.trim().toLowerCase().replace(/^@+/, "");
    if (normalized) domains.add(normalized);
  }
  return domains;
}

/** @param {Partial<Env>} env @param {unknown} to @param {unknown} from @returns {boolean} */
function allRecipientsMatchInternalDomains(env, to, from) {
  const domains = configuredInternalDomains(env, from);
  const recipients = Array.isArray(to) ? to : [to];
  return Boolean(
    domains.size && recipients.length && recipients.every((recipient) => domains.has(emailDomain(recipient)))
  );
}

/** @param {Partial<Env>} env @returns {string} */
const emailSender = (env) => String(env.SEOFIXKIT_EMAIL_FROM || "").trim();

/** @param {string} help */
const footerText = (help) => `\n\n--\nSEO Fix Kit · https://seofixkit.com\n${help}`;

const EMAIL_FOOTER_TEXT = footerText(emailHelpLine());

/** @param {Partial<Env>} env @param {{ to: unknown, tag?: unknown }} message @returns {boolean} */
function shouldSkipOwnedInternalEmail(env, { to, tag }) {
  const from = emailSender(env);
  const internalToken = String(env.INTERNAL_EMAIL_TOKEN || "").trim();
  return Boolean(
    internalToken && INTERNAL_EMAIL_TAGS.has(String(tag || "")) && allRecipientsMatchInternalDomains(env, to, from)
  );
}

/** @param {Env} env @param {WorkerEmail} message @returns {Promise<{ messageId: string }>} */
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
    layoutText = null,
    owner = ""
  }
) {
  const from = sender?.from || emailSender(env);
  const layoutBrand = brand || (sender?.brandName ? { name: sender.brandName } : null);
  const replyTo = normalizeEmail(sender?.replyTo || visitorReplyTo || env.SEOFIXKIT_REPLY_TO || "");
  /** @type {Record<string, string>} */
  const headers = {};
  if (tag) headers["X-SEOFIXKIT-Tag"] = tag;
  // upstream: RFC 8058 one-click unsubscribe; Gmail and Yahoo require it for bulk senders.
  if (/^https:\/\//.test(unsubscribeUrl)) {
    headers["List-Unsubscribe"] = `<${unsubscribeUrl}>`;
    headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
  }
  const ownerHash = owner ? await recipientHash(owner) : "";
  const screened = await screenRecipients(env, { to, tag, ownerHash });
  const body = addEmailUtmTags(env, { tag, html, text, brand, sender });
  const send = env.EMAIL.send({
    from,
    to: screened.to,
    subject,
    html: emailLayout({
      preheader,
      body: body.html,
      brand: layoutBrand,
      language,
      dir: languageDirection(String(language || "en").split("-")[0]),
      layoutText
    }),
    text: `${body.text}${layoutBrand ? `\n\n--\n${layoutBrand.footer || layoutBrand.name}` : layoutText?.help ? footerText(layoutText.help) : EMAIL_FOOTER_TEXT}`,
    ...(replyTo ? { replyTo } : {}),
    ...(Object.keys(headers).length ? { headers } : {})
  });
  let result;
  try {
    result = await send;
  } catch (error) {
    if (error && typeof error === "object") Object.assign(error, { providerCalled: true });
    await recordSendFailure(env, { tag, hashes: screened.hashes, error, ownerHash });
    throw error;
  }
  await logEmailSend(env, {
    tag,
    hashes: screened.hashes,
    status: "sent",
    messageId: result?.messageId || "",
    ownerHash
  });
  return { messageId: result?.messageId || "" };
}

const RETRY_DELAYS_MS = [400, 1600];

const SENDER_REJECTED = new Set(["E_SENDER_NOT_VERIFIED", "E_SENDER_DOMAIN_NOT_AVAILABLE"]);

/** @description The same message from our own address, keeping the agency's display name, for when the provider
 * refuses an agency's own sender address. Null when the message wasn't from a custom address.
 * @param {Partial<Env>} env
 * @param {WorkerEmail} message
 * @param {unknown} error
 * @returns {WorkerEmail | null}
 */
function ownSenderFallback(env, message, error) {
  const sender = message.sender;
  if (!sender?.custom || !SENDER_REJECTED.has(emailErrorCode(error))) return null;
  const own = emailSender(env);
  const address = own.match(/<([^>]+)>/)?.[1] || own;
  if (!address) return null;
  const name = sender.brandName || (typeof sender.from === "object" ? sender.from.name : "");
  return { ...message, sender: { ...sender, custom: false, from: name ? { name, email: address } : address } };
}

/** @param {Env} env
 * @param {WorkerEmail} message
 * @param {{ delays?: number[], wait?: (ms: number) => Promise<unknown> }} [options]
 * @returns {Promise<{ messageId: string }>}
 */
async function sendWorkerEmailWithRetry(env, message, { delays = RETRY_DELAYS_MS, wait = defaultWait } = {}) {
  let lastError;
  let current = message;
  for (let attempt = 0; attempt <= delays.length; attempt += 1) {
    if (attempt) await wait(delays[attempt - 1]);
    try {
      return await sendWorkerEmail(env, current);
    } catch (error) {
      lastError = error;
      const fallback = ownSenderFallback(env, current, error);
      if (fallback) {
        console.error("Agency sender refused, sending from our own address", current.tag || "", emailErrorCode(error));
        current = fallback;
        attempt -= 1;
        continue;
      }
      if (!canRetryNow(error)) break;
    }
  }
  console.error(
    "Email failed after retries",
    message.tag || "",
    lastError instanceof Error ? lastError.message : lastError
  );
  throw lastError;
}

/** @param {number} ms @returns {Promise<void>} */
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
