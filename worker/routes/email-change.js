import { escapeHtml } from "../../shared/html.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { confirmEmailChange, pendingEmailChange, requestEmailChange } from "../lib/email-change.js";
import { jsonNoStore } from "../lib/http.js";
import { body, parseJsonBody, z } from "../lib/validation.js";
import { htmlResponse, maskEmail, unsubscribePageHtml } from "./email-preferences.js";

const EmailChangeBody = body({ newEmail: z.string().trim().min(3).max(254) });

async function startEmailChange(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  if (access.accessMode === "founder-override" || access.accessMode === "support") {
    return jsonNoStore({ error: "Founder and support sessions can't change an account's email." }, 403);
  }
  const parsed = await parseJsonBody(request, EmailChangeBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const result = await requestEmailChange(env, {
    userEmail: access.userEmail || access.ownerEmail,
    newEmail: parsed.data.newEmail,
    origin: new URL(request.url).origin
  });
  if (!result.ok) return jsonNoStore({ error: result.error }, result.status);
  return jsonNoStore({
    ok: true,
    newEmail: result.newEmail,
    message: `Check ${result.newEmail} for a confirmation link. Nothing changes until you open it.`
  });
}

const tokenFrom = (url) => String(url.searchParams.get("token") || "");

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

export { finishEmailChange, showEmailChange, startEmailChange };
