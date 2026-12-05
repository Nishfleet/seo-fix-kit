import { SUPPORT_ANSWERS } from "../../shared/support-answers.js";
import { emailDetails, emailEyebrow, emailText } from "../../shared/email-layout.js";
import { escapeHtml } from "../../shared/html.js";
import { betaAccessStatus } from "../lib/auth.js";
import { SUPPORT_EMAIL, sendWorkerEmail } from "../lib/email.js";
import { json, jsonNoStore } from "../lib/http.js";
import { checkQuotaSet, randomToken, requestIpHash } from "../lib/security.js";
import { cleanText, hourWindow, normalizeEmail } from "../lib/text.js";
import { body, email, number, parseJsonBody, text } from "../lib/validation.js";

const MESSAGES_PER_HOUR = 5;
const MIN_SUBMIT_MS = 1500;

const SupportMessageBody = body({
  email: email("Enter your email so we can reply."),
  message: text(4000),
  pagePath: text(300),
  company: text(200),
  timeToSubmitMs: number()
});

export function getSupportAnswers() {
  const response = json({ ok: true, answers: SUPPORT_ANSWERS });
  response.headers.set("cache-control", "public, max-age=3600");
  return response;
}

export function buildSupportChatEmail({ message, context }) {
  return {
    text: `${message}\n\n${context.join("\n")}`,
    html: [
      emailEyebrow("Support chat"),
      emailText(escapeHtml(message).replaceAll("\n", "<br />"), { html: true }),
      emailDetails(
        context.map((line) => {
          const [label, ...rest] = line.split(": ");
          return rest.length ? [label, rest.join(": ")] : ["Account", line];
        })
      )
    ].join(""),
    preheader: message.slice(0, 120)
  };
}

export async function postSupportMessage(request, env) {
  const parsed = await parseJsonBody(request, SupportMessageBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const input = parsed.data;
  if (input.company || (input.timeToSubmitMs > 0 && input.timeToSubmitMs < MIN_SUBMIT_MS)) {
    return jsonNoStore({ ok: true });
  }
  const from = normalizeEmail(input.email);
  const message = cleanText(input.message, 4000);
  if (!from) return jsonNoStore({ error: "Enter your email so we can reply." }, 400);
  if (message.length < 2) return jsonNoStore({ error: "Write a message first." }, 400);
  const hour = hourWindow(new Date());
  const quota = await checkQuotaSet(env, [
    {
      bucket: `support:ip:${hour.key}:${await requestIpHash(request)}`,
      limit: MESSAGES_PER_HOUR,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: `Too many messages from this network. Email ${SUPPORT_EMAIL} instead.`
    }
  ]);
  if (!quota.ok) return jsonNoStore({ error: quota.error, resetAt: quota.resetAt }, 429);
  const access = await betaAccessStatus(request, env).catch(() => ({ ok: false }));
  const ownerEmail = access.ok ? access.ownerEmail : null;
  const pagePath = cleanText(input.pagePath || "", 300);
  const now = new Date().toISOString();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO support_messages (id, email, message, page_path, owner_email, created_at) VALUES (?, ?, ?, ?, ?, ?)`
  )
    .bind(randomToken(), from, message, pagePath, ownerEmail, now)
    .run();
  if (env.EMAIL) {
    const context = [
      `From: ${from}`,
      ownerEmail ? `Signed in as: ${ownerEmail}` : "Not signed in",
      `Page: ${pagePath || "/"}`
    ];
    await sendWorkerEmail(env, {
      to: SUPPORT_EMAIL,
      replyTo: from,
      subject: `Chat: ${message.slice(0, 60)}`,
      ...buildSupportChatEmail({ message, context }),
      tag: "support-chat"
    }).catch((error) => console.error("Support chat email failed", error?.message || "unknown"));
  }
  return jsonNoStore({ ok: true });
}
