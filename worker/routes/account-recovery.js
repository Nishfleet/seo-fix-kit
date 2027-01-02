import { escapeHtml } from "../../shared/html.js";
import {
  RECOVERY_WAIT_DAYS,
  acceptRecoveryInvite,
  askToRecover,
  cancelRecovery,
  finishRecovery,
  inviteRecoveryContact,
  recoveryAddressErrors,
  recoveryForCancel,
  recoveryForToken,
  recoveryInviteFor,
  recoveryState,
  removeRecoveryContact,
  startRecovery
} from "../lib/account-recovery.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { jsonNoStore } from "../lib/http.js";
import { checkQuotaSet, requestNetworkHash } from "../lib/security.js";
import { hourWindow } from "../lib/text.js";
import { recoveryTime } from "../lib/recovery-emails.js";
import { same } from "../lib/email-language.js";
import { body, parseJsonBody, z } from "../lib/validation.js";
import { htmlResponse, maskEmail, unsubscribePageHtml } from "./email-preferences.js";

const ContactBody = body({
  email: z.string().trim().min(3).max(254),
  code: z.string().trim().max(12).optional()
});

/** @param {Request} request
 * @param {any} env
 * @param {boolean} [write]
 * @returns {Promise<{ response: Response } | { email: string }>} the signed-in person's own account; founder and support sessions can look but not change it */
/** @param {Request} request
 * @param {any} env
 * @param {boolean} [write]
 * @returns {Promise<{ response: Response } | { email: string, sessionHash: string }>} the signed-in person's own account; founder and support sessions can look but not change it */
async function person(request, env, write = false) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { response: betaAccessResponse(access) };
  if (write && (access.accessMode === "founder-override" || access.accessMode === "support")) {
    return { response: jsonNoStore({ error: "Founder and support sessions can't change account recovery." }, 403) };
  }
  return { email: access.userEmail || access.ownerEmail, sessionHash: access.sessionHash || "" };
}

/** @param {Request} request @param {Env} env */
async function getAccountRecovery(request, env) {
  const who = await person(request, env);
  if ("response" in who) return who.response;
  return jsonNoStore({ ok: true, waitDays: RECOVERY_WAIT_DAYS, ...(await recoveryState(env, who.email)) });
}

/** @param {Request} request @param {Env} env */
async function saveRecoveryContact(request, env) {
  const who = await person(request, env, true);
  if ("response" in who) return who.response;
  const parsed = await parseJsonBody(request, ContactBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const result = await inviteRecoveryContact(env, {
    ownerEmail: who.email,
    contactEmail: parsed.data.email,
    code: parsed.data.code || "",
    sessionHash: who.sessionHash,
    origin: new URL(request.url).origin,
    request
  });
  if (!result.ok) return jsonNoStore({ error: result.error }, result.status);
  if (result.step === "code") {
    return jsonNoStore({
      ok: true,
      step: "code",
      contactEmail: result.contactEmail,
      message: `We sent a 6-digit code to ${who.email}. Enter it to confirm it's you.`
    });
  }
  return jsonNoStore({
    ok: true,
    step: "sent",
    message: `We emailed ${result.contactEmail}. They become your recovery contact when they accept.`,
    ...(await recoveryState(env, who.email))
  });
}

/** @param {Request} request @param {Env} env */
async function deleteRecoveryContact(request, env) {
  const who = await person(request, env, true);
  if ("response" in who) return who.response;
  await removeRecoveryContact(env, { ownerEmail: who.email, request });
  return jsonNoStore({ ok: true, ...(await recoveryState(env, who.email)) });
}

/** @param {Request} request @param {Env} env */
async function cancelAccountRecovery(request, env) {
  const who = await person(request, env, true);
  if ("response" in who) return who.response;
  const result = await cancelRecovery(env, { accountEmail: who.email, request, by: "settings" });
  return jsonNoStore({ ok: true, cancelled: result.cancelled, ...(await recoveryState(env, who.email)) });
}

/** @param {URL} url */
const tokenFrom = (url) => String(url.searchParams.get("token") || "");
/** @param {URL} url @param {import("./email-preferences.js").PageParts} parts @param {number} [status] */
const page = (url, parts, status = 200) =>
  htmlResponse(unsubscribePageHtml(url.origin, { ...parts, final: true }), status);
/** @param {string} path @param {string} token @param {string} label */
const tokenForm = (path, token, label) =>
  `<form method="post" action="${path}"><input type="hidden" name="token" value="${escapeHtml(token)}" /><button class="btn btn-primary" type="submit">${escapeHtml(label)}</button></form>`;
/** @param {Request} request */
const formToken = async (request) => {
  const form = await request.formData().catch(() => null);
  return String(form?.get("token") || "");
};
/** @param {string} iso */
const when = (iso) => recoveryTime(iso, same);
/** @param {URL} url */
const homeAction = (url) =>
  `<div class="links"><a class="btn btn-primary" href="${url.origin}/">Go to SEO Fix Kit</a></div>`;
/** @param {URL} url */
const deadLink = (url) =>
  page(
    url,
    {
      title: "This link doesn’t work",
      message: "It has expired, was replaced by a newer one, or the recovery was cancelled.",
      action: homeAction(url)
    },
    404
  );

/** @param {Request} request @param {Env} env */
async function showRecoveryInvite(request, env) {
  const url = new URL(request.url);
  const invite = await recoveryInviteFor(env, tokenFrom(url));
  if (!invite) return deadLink(url);
  return page(url, {
    title: "Be their recovery contact?",
    message: `If ${escapeHtml(invite.owner_email)} ever loses access to their email, you can ask to take over their SEO Fix Kit account. They get an email first and have ${RECOVERY_WAIT_DAYS} days to stop it.`,
    action: tokenForm("/account/recovery/accept", tokenFrom(url), "Accept")
  });
}

/** @param {Request} request @param {Env} env */
async function finishRecoveryInvite(request, env) {
  const url = new URL(request.url);
  const result = await acceptRecoveryInvite(env, await formToken(request), request);
  if (!result.ok) return page(url, { title: "This invite doesn’t work", message: escapeHtml(result.error) }, 409);
  return page(url, {
    title: "You’re their recovery contact",
    message: `If ${escapeHtml(result.ownerEmail)} loses access, start a recovery at ${escapeHtml(url.origin)}/account/recovery. Keep this email address: the account would move to it.`
  });
}

const ASKS_PER_NETWORK_HOUR = 10;

const ASK_FIELDS = /** @type {const} */ ([
  { name: "account", label: "The account’s email", autocomplete: "off" },
  { name: "contact", label: "Your email", autocomplete: "email" }
]);

/** @typedef {{ values?: { account: string, contact: string }, errors?: { account?: string, contact?: string }, error?: string }} Ask */

/** @param {Ask} [ask] what a refused send carried: the addresses, what is wrong with each, or why neither was the cause */
const askForm = ({ values, errors = {}, error = "" } = {}) => {
  const first = ASK_FIELDS.find(({ name }) => errors[name])?.name;
  const fields = ASK_FIELDS.map(({ name, label, autocomplete }) => {
    const value = values ? ` value="${escapeHtml(values[name])}"` : "";
    const fault = errors[name]
      ? ` aria-invalid="true" aria-describedby="recovery-${name}-error"${name === first ? " autofocus" : ""}`
      : "";
    const note = errors[name]
      ? `\n  <p class="field-error" id="recovery-${name}-error">${escapeHtml(errors[name])}</p>`
      : "";
    return `  <label for="recovery-${name}">${label}</label>
  <input id="recovery-${name}" class="field" name="${name}" type="email" autocomplete="${autocomplete}" required${value}${fault} />${note}`;
  }).join("\n");
  return `${error ? `<p role="alert" class="field-error">${escapeHtml(error)}</p>` : ""}<form method="post" action="/account/recovery" class="stacked-form" novalidate>
${fields}
  <button class="btn btn-primary" type="submit">Email me a link</button>
</form>`;
};

/** @param {string} action */
const askPage = (action) => ({
  title: "Recover an account",
  message: `If someone named you as their recovery contact and they’ve lost access to their email, you can ask to take their account over. We email you a link, then email the owner, who has ${RECOVERY_WAIT_DAYS} days to cancel.`,
  action
});

/** @param {Request} request */
async function showRecoveryStart(request) {
  const url = new URL(request.url);
  return page(url, askPage(askForm()));
}

/** @param {Request} request @param {Env} env */
async function askRecovery(request, env) {
  const url = new URL(request.url);
  const form = await request.formData().catch(() => null);
  const contact = String(form?.get("contact") || "").trim();
  const account = String(form?.get("account") || "").trim();
  const values = { account, contact };
  const errors = recoveryAddressErrors(account, contact);
  if (errors) return page(url, askPage(askForm({ values, errors })), 400);
  const hour = hourWindow(new Date());
  const quota = await checkQuotaSet(env, [
    {
      bucket: `recovery-ask:ip:${hour.key}:${await requestNetworkHash(request, env)}`,
      limit: ASKS_PER_NETWORK_HOUR,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "Too many recovery requests from this network. Try again in an hour."
    }
  ]);
  if (!quota.ok) return page(url, askPage(askForm({ values, error: quota.error })), 429);
  await askToRecover(env, { accountEmail: account, contactEmail: contact, origin: url.origin });
  return page(url, {
    title: "Check your email",
    message: `If ${escapeHtml(contact)} is the recovery contact for that account, we’ve emailed it a link. Nothing happens until you open it.`,
    action: homeAction(url)
  });
}

/** @param {Request} request @param {Env} env */
async function showRecoveryContinue(request, env) {
  const url = new URL(request.url);
  const token = tokenFrom(url);
  const found = await recoveryForToken(env, token);
  if (!found) return deadLink(url);
  const masked = escapeHtml(maskEmail(found.row.account_email));
  if (found.step === "start") {
    return page(url, {
      title: "Start the recovery?",
      message: `We’ll email the owner of ${masked}. If they don’t cancel within ${RECOVERY_WAIT_DAYS} days, you can move the account to ${escapeHtml(found.row.contact_email)}.`,
      action: tokenForm("/account/recovery/start", token, "Start the recovery")
    });
  }
  if (found.step === "waiting") {
    return page(url, {
      title: "The recovery is waiting",
      message: `The owner of ${masked} has until ${escapeHtml(when(found.row.ready_at))} to cancel. Open this link again after that to finish, or wait for our email.`
    });
  }
  return page(url, {
    title: "Finish the recovery?",
    message: `The account (${masked}) will sign in with <strong>${escapeHtml(found.row.contact_email)}</strong>. Reports, sites, plan, teammates and connections move with it. Every device signed in to it is signed out, and its passkeys and API keys are removed. A paid plan won’t renew on the previous owner’s card: it runs to the end of the period they paid for, then you can choose your own.`,
    action: tokenForm("/account/recovery/finish", token, "Finish the recovery")
  });
}

/** @param {Request} request @param {Env} env */
async function beginRecovery(request, env) {
  const url = new URL(request.url);
  const result = await startRecovery(env, { token: await formToken(request), origin: url.origin, request });
  if (!result.ok) return page(url, { title: "The recovery didn’t start", message: escapeHtml(result.error) }, 409);
  return page(url, {
    title: "The recovery has started",
    message: `We emailed the owner. If they don’t cancel, you can finish on ${escapeHtml(when(result.readyAt))}. We’ll email you then.`
  });
}

/** @param {Request} request @param {Env} env */
async function completeRecovery(request, env) {
  const url = new URL(request.url);
  const result = await finishRecovery(env, { token: await formToken(request), request });
  if (!result.ok) return page(url, { title: "The account didn’t move", message: escapeHtml(result.error) }, 409);
  return page(url, {
    title: "The account is yours",
    message: `Sign in with <strong>${escapeHtml(result.newEmail)}</strong> to open it. Then add a passkey and a recovery contact of your own under Settings, Security.`,
    action: `<div class="links"><a class="btn btn-primary" href="${url.origin}/beta">Sign in</a></div>`
  });
}

/** @param {Request} request @param {Env} env */
async function showRecoveryCancel(request, env) {
  const url = new URL(request.url);
  const row = await recoveryForCancel(env, tokenFrom(url));
  if (!row) return deadLink(url);
  return page(url, {
    title: "Cancel the recovery?",
    message: `${escapeHtml(row.contact_email)} won’t be able to take over your account, and they stop being your recovery contact.`,
    action: tokenForm("/account/recovery/cancel", tokenFrom(url), "Cancel the recovery")
  });
}

/** @param {Request} request @param {Env} env */
async function finishRecoveryCancel(request, env) {
  const url = new URL(request.url);
  const row = await recoveryForCancel(env, await formToken(request));
  if (!row) return deadLink(url);
  await cancelRecovery(env, { accountEmail: row.account_email, request, by: "link" });
  return page(url, {
    title: "The recovery is cancelled",
    message:
      "Nothing changed on your account, and that person is no longer your recovery contact. If you didn’t expect the request, sign in and check Activity under Settings, Security.",
    action: `<div class="links"><a class="btn btn-primary" href="${url.origin}/beta/settings/security">Open Settings</a></div>`
  });
}

export {
  askRecovery,
  beginRecovery,
  cancelAccountRecovery,
  completeRecovery,
  deleteRecoveryContact,
  finishRecoveryCancel,
  finishRecoveryInvite,
  getAccountRecovery,
  saveRecoveryContact,
  showRecoveryCancel,
  showRecoveryContinue,
  showRecoveryInvite,
  showRecoveryStart
};
