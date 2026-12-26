import { escapeHtml } from "../../shared/html.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import {
  cancelEmailChangeByLink,
  confirmEmailChange,
  emailChangeForCancel,
  pendingEmailChange,
  requestEmailChange,
  sendEmailChangeCode
} from "../lib/email-change.js";
import { jsonNoStore } from "../lib/http.js";
import { body, parseJsonBody, z } from "../lib/validation.js";
import { htmlResponse, maskEmail, unsubscribePageHtml } from "./email-preferences.js";

const EmailChangeBody = body({
  newEmail: z.string().trim().min(3).max(254),
  code: z
    .string()
    .trim()
    .max(12)
    .transform((value) => value.replace(/[\s-]/g, ""))
    .optional()
});

/** @param {Request} request @param {Env} env */
async function startEmailChange(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  if (access.accessMode === "founder-override" || access.accessMode === "support") {
    return jsonNoStore({ error: "Founder and support sessions can't change an account's email." }, 403);
  }
  const parsed = await parseJsonBody(request, EmailChangeBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const userEmail = access.userEmail || access.ownerEmail;
  if (!parsed.data.code) {
    const sent = await sendEmailChangeCode(env, {
      userEmail,
      newEmail: parsed.data.newEmail,
      sessionHash: access.sessionHash
    });
    if (!sent.ok) return jsonNoStore({ error: sent.error }, sent.status);
    return jsonNoStore({
      ok: true,
      step: "code",
      newEmail: sent.newEmail,
      message: `We sent a 6-digit code to ${userEmail}. Enter it to confirm it's you.`
    });
  }
  const result = await requestEmailChange(env, {
    userEmail,
    newEmail: parsed.data.newEmail,
    code: parsed.data.code,
    sessionHash: access.sessionHash,
    origin: new URL(request.url).origin,
    request
  });
  if (!result.ok) return jsonNoStore({ error: result.error }, result.status);
  return jsonNoStore({
    ok: true,
    step: "sent",
    newEmail: result.newEmail,
    message: `Check ${result.newEmail} for a confirmation link. Nothing changes until you open it.`
  });
}

/** @param {URL} url */
const tokenFrom = (url) => String(url.searchParams.get("token") || "");

/** @param {Request} request @param {Env} env */
async function showEmailChange(request, env) {
  const url = new URL(request.url);
  const pending = await pendingEmailChange(env, tokenFrom(url));
  if (!pending) {
    return htmlResponse(
      unsubscribePageHtml(url.origin, {
        title: "This link doesn’t work",
        message: "It has expired or was already used. Ask for a new one from Settings in the app.",
        action: `<div class="links"><a class="btn btn-primary" href="${url.origin}/beta/settings/general">Open Settings</a></div>`
      }),
      404
    );
  }
  return htmlResponse(
    unsubscribePageHtml(url.origin, {
      title: "Change your sign-in email?",
      message: `Your account (${escapeHtml(maskEmail(pending.user_email))}) will sign in with <strong>${escapeHtml(pending.new_email)}</strong> from now on. Reports, sites, plans, teammates and connections move with it.`,
      action: `<form method="post" action="/account/email-change"><input type="hidden" name="token" value="${escapeHtml(tokenFrom(url))}" /><button class="btn btn-primary" type="submit">Change my email</button></form>`
    })
  );
}

/** @param {Request} request @param {Env} env */
async function finishEmailChange(request, env) {
  const url = new URL(request.url);
  const form = await request.formData().catch(() => null);
  const result = await confirmEmailChange(env, String(form?.get("token") || ""));
  if (!result.ok) {
    return htmlResponse(
      unsubscribePageHtml(url.origin, {
        title: "Your email didn’t change",
        message: escapeHtml(result.error),
        action: `<div class="links"><a class="btn btn-primary" href="${url.origin}/beta/settings/general">Open Settings</a></div>`
      }),
      409
    );
  }
  return htmlResponse(
    unsubscribePageHtml(url.origin, {
      title: "Your sign-in email changed",
      message: `Sign in with <strong>${escapeHtml(result.newEmail)}</strong> from now on. We emailed your old address to let you know. Receipts from Dodo Payments go to the email on your billing profile: update it with Manage billing if you want them at the new address.`,
      action: `<div class="links"><a class="btn btn-primary" href="${url.origin}/beta/settings/general">Open Settings</a></div>`
    })
  );
}

/** @param {string} origin */
const settingsLink = (origin) =>
  `<div class="links"><a class="btn btn-primary" href="${origin}/beta/settings/general">Open Settings</a></div>`;

/** @param {Request} request @param {Env} env */
async function showEmailChangeCancel(request, env) {
  const url = new URL(request.url);
  const row = await emailChangeForCancel(env, tokenFrom(url));
  if (!row) {
    return htmlResponse(
      unsubscribePageHtml(url.origin, {
        title: "This link doesn’t work",
        message: "It has expired. If your sign-in email changed without you, reply to our email and we’ll help.",
        action: settingsLink(url.origin)
      }),
      404
    );
  }
  return htmlResponse(
    unsubscribePageHtml(url.origin, {
      title: "Cancel the email change?",
      message: row.used_at
        ? `This change to <strong>${escapeHtml(row.new_email)}</strong> was already confirmed. Continue to sign out every device on the account, then reply to our email so we can help you get it back.`
        : `Your sign-in email stays the same, and every device signed in to your account is signed out.`,
      action: `<form method="post" action="/account/email-change/cancel"><input type="hidden" name="token" value="${escapeHtml(tokenFrom(url))}" /><button class="btn btn-primary" type="submit">${row.used_at ? "Sign out every device" : "Cancel the change"}</button></form>`
    })
  );
}

/** @param {Request} request @param {Env} env */
async function finishEmailChangeCancel(request, env) {
  const url = new URL(request.url);
  const form = await request.formData().catch(() => null);
  const result = await cancelEmailChangeByLink(env, String(form?.get("token") || ""), request);
  if (!result.ok) {
    return htmlResponse(
      unsubscribePageHtml(url.origin, {
        title: "This link doesn’t work",
        message: escapeHtml(result.error),
        action: settingsLink(url.origin)
      }),
      404
    );
  }
  return htmlResponse(
    unsubscribePageHtml(url.origin, {
      title: result.state === "completed" ? "Every device is signed out" : "The email change is cancelled",
      message:
        result.state === "completed"
          ? "The change was already confirmed, so reply to our email and we’ll help you get the account back."
          : "Your sign-in email didn’t change, and every device was signed out. Sign in again, and check Activity in your account.",
      action: settingsLink(url.origin)
    })
  );
}

export { finishEmailChange, finishEmailChangeCancel, showEmailChange, showEmailChangeCancel, startEmailChange };
