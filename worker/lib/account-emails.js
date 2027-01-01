import { emailButton, emailEyebrow, emailFootnote, emailHeading, emailText } from "../../shared/email-layout.js";
import { escapeHtml } from "../../shared/html.js";
import { dictionaryFor, localizeEmail, recipientLanguage, same } from "./email-language.js";
import { EMAIL_LOOK } from "../../shared/new-look-switch.js";
import { forCount } from "../../shared/for-count.js";

/** @param {string} sentence
 * @param {string} value
 * @param {string} [style]
 */
function strongIn(sentence, value, style = "font-weight:600") {
  const safe = escapeHtml(value);
  return escapeHtml(sentence).split(safe).join(`<strong style="${style}">${safe}</strong>`);
}

/** @param {{ ownerEmail: string, accessUrl: string, code: string, expiresMinutes: number, t?: (text: string) => string, look?: string }} options */
export function accessLinkMessage({ ownerEmail, accessUrl, code, expiresMinutes, t = same, look = EMAIL_LOOK }) {
  const subject = t("Your sign-in link for SEO Fix Kit");
  const ask = t(`You asked to sign in to SEO Fix Kit as ${ownerEmail}. Open this link to sign in:`);
  const enter = t(`Or enter this code on the sign-in page: ${code}`);
  const expiry = t(
    `The link and code work once and expire in ${expiresMinutes} minutes. If it expires, request a new one on the sign-in page.`
  );
  const ignore = t("If you didn't ask for this, ignore this email. No one can sign in without the link.");
  const intro = t(
    `You asked to sign in as ${ownerEmail}. The link works once and expires in ${expiresMinutes} minutes.`
  );
  const other = t(
    `Signing in on another device, or in the installed app? Enter this code on the sign-in page instead: ${code}`
  );
  const text = [ask, "", accessUrl, "", enter, "", expiry, "", ignore].join("\n");
  const html = [
    emailEyebrow(t("Sign in"), "accent", { look }),
    emailHeading(t("Sign in to SEO Fix Kit"), { look }),
    emailText(strongIn(intro, ownerEmail), { html: true, look }),
    emailButton(accessUrl, t("Sign in"), t, { look }),
    emailText(strongIn(other, code, "font-weight:600;letter-spacing:0.12em"), { html: true, look }),
    emailFootnote(t("If you didn’t ask for this, ignore this email. No one can sign in without the link or code."), {
      look
    })
  ].join("");
  return {
    subject,
    text,
    html,
    preheader: t(`Your code is ${code}. It works once and expires in ${expiresMinutes} minutes.`),
    tag: "access-link"
  };
}

/** @param {any} env
 * @param {{ ownerEmail: string, accessUrl: string, code: string, expiresMinutes: number, uiLanguage?: string, look?: string }} options
 */
export async function localizedAccessLinkMessage(env, options) {
  const language = await recipientLanguage(env, options.ownerEmail, "", options.uiLanguage).catch(() => "en");
  const dictionary = await dictionaryFor(env, language);
  const message = await localizeEmail((t) => accessLinkMessage({ ...options, t }), dictionary, language);
  if (!message.language) return message;
  const english = `In English: your sign-in code is ${options.code}. Open the link above, or enter the code on the sign-in page. Both expire in ${options.expiresMinutes} minutes.`;
  return {
    ...message,
    text: `${message.text}\n\n${english}`,
    html: `${message.html}${emailText(english, { size: 14, tone: "muted", look: options.look ?? EMAIL_LOOK })}`
  };
}

/** @param {{ origin: string, newEmail: string, link: string, t?: (text: string) => string }} options */
export function emailChangeConfirmMessage({ newEmail, link, t = same }) {
  const subject = t("Confirm your new SEO Fix Kit sign-in email");
  const ignore = t("If this wasn't you, ignore this email and nothing changes.");
  return {
    subject,
    preheader: t("The link works for one hour."),
    text: `${t(`Someone asked to make ${newEmail} the sign-in email for an SEO Fix Kit account. Confirm the change here within an hour: ${link}`)}\n\n${ignore}`,
    html: [
      emailEyebrow(t("Email change")),
      emailHeading(subject),
      emailText(
        t(`Someone asked to make ${newEmail} the sign-in email for an SEO Fix Kit account. Confirm within an hour.`)
      ),
      emailButton(link, t("Confirm my new email"), t),
      emailFootnote(ignore)
    ].join("")
  };
}

/** @param {string | undefined} iso @param {((text: string) => string) & { locale?: string }} t */
function changeTime(iso, t) {
  const time = Date.parse(iso || "");
  if (!Number.isFinite(time)) return "";
  const locale = t.locale || "en-GB";
  const month = /^en\b/i.test(locale) ? "short" : "long";
  const options = /** @type {const} */ ({
    day: "numeric",
    month,
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
    timeZoneName: "short"
  });
  try {
    return new Date(time).toLocaleString(locale, options);
  } catch {
    return new Date(time).toLocaleString("en-GB", options);
  }
}

/** @param {{ oldEmail: string, newEmail: string, done: boolean, at?: string, cancelLink?: string, cancelHours?: number, t?: (text: string) => string }} options */
export function emailChangeNoticeMessage({
  oldEmail,
  newEmail,
  done,
  at = "",
  cancelLink = "",
  cancelHours = 72,
  t = same
}) {
  const subject = t(done ? "Your SEO Fix Kit sign-in email changed" : "Someone asked to change your sign-in email");
  const body = done
    ? t(
        `Your SEO Fix Kit account now signs in with ${newEmail} instead of ${oldEmail}. Reports, sites, plans and connections moved with it. If you didn't do this, reply to this email straight away.`
      )
    : t(
        `Someone signed in to your SEO Fix Kit account asked to change its sign-in email to ${newEmail}. Nothing changes until that address confirms. If this wasn't you, reply to this email, then sign out your other sessions in Billing → Sign-in and security.`
      );
  const cancelText = cancelLink
    ? t(
        `Or cancel it with one click. The link also signs out every device on your account, and it works for ${cancelHours} hours:`
      )
    : "";
  const when = changeTime(at, t);
  const whenLine = when ? t(done ? `Changed: ${when}` : `Asked: ${when}`) : "";
  return {
    subject,
    preheader: body.slice(0, 90),
    text: [body, cancelText && `${cancelText}\n${cancelLink}`, whenLine].filter(Boolean).join("\n\n"),
    html: [
      emailEyebrow(t("Email change")),
      emailHeading(subject),
      emailText(body),
      cancelText ? emailText(cancelText) : "",
      cancelLink ? emailButton(cancelLink, t("This wasn't me, cancel it"), t) : "",
      whenLine ? emailText(whenLine, { size: 14, tone: "muted" }) : ""
    ].join("")
  };
}

/** @param {{ code: string, newEmail: string, minutes: number, t?: (text: string) => string }} options */
export function emailChangeCodeMessage({ code, newEmail, minutes, t = same }) {
  const subject = t(`Your code to change your sign-in email: ${code}`);
  const body = t(
    `Enter ${code} in SEO Fix Kit to change your sign-in email to ${newEmail}. The code works once and expires in ${minutes} minutes. If you didn't ask for this, someone may be signed in to your account: sign out every device under Billing, Sign-in and security.`
  );
  return { subject, preheader: body.slice(0, 90), text: body, html: [emailHeading(subject), emailText(body)].join("") };
}

/** @param {{ name: string, added: boolean, t?: (text: string) => string }} options */
export function passkeyChangeMessage({ name, added, t = same }) {
  const subject = t(
    added ? "New passkey added to your SEO Fix Kit account" : "A passkey was removed from your account"
  );
  const body = added
    ? t(
        `A passkey called "${name}" was just added to your SEO Fix Kit account, and it can now sign you in. If this wasn't you, reply to this email straight away. Under Billing, Sign-in and security, remove it and sign out your other sessions, then secure your email inbox.`
      )
    : t(
        `The passkey called "${name}" was just removed from your SEO Fix Kit account. If this wasn't you, reply to this email straight away and sign out your other sessions under Billing, Sign-in and security.`
      );
  return { subject, preheader: body.slice(0, 90), text: body, html: [emailHeading(subject), emailText(body)].join("") };
}

/** @param {{ teammate: string, name: string, added: boolean, heldHours?: number, t?: (text: string) => string }} options */
export function teammatePasskeyMessage({ teammate, name, added, heldHours = 0, t = same }) {
  const subject = t(added ? `${teammate} added a passkey` : `${teammate} removed a passkey`);
  const body = added
    ? heldHours
      ? t(
          forCount(
            heldHours,
            `Your teammate ${teammate} added a passkey called "${name}". It waits for your approval: it can open your workspace in 1 hour, or as soon as you approve it under Billing, Sign-in and security. If you didn't expect this, choose Block there: that keeps the passkey out of your workspace.`,
            `Your teammate ${teammate} added a passkey called "${name}". It waits for your approval: it can open your workspace in ${heldHours} hours, or as soon as you approve it under Billing, Sign-in and security. If you didn't expect this, choose Block there: that keeps the passkey out of your workspace.`
          )
        )
      : t(
          `Your teammate ${teammate} added a passkey called "${name}" while signed in with a passkey or single sign-on. If you didn't expect this, check with them, and remove them from the workspace if needed.`
        )
    : t(
        `Your teammate ${teammate} removed the passkey called "${name}". Its sessions were signed out. If they add a new one from an email link, it waits for your approval before it opens your workspace.`
      );
  return { subject, preheader: body.slice(0, 90), text: body, html: [emailHeading(subject), emailText(body)].join("") };
}

/** @param {{ teammate: string, held: number, heldHours?: number, t?: (text: string) => string }} options */
export function teammateJoinedMessage({ teammate, held, heldHours = 0, t = same }) {
  const subject = t(`${teammate} joined your workspace`);
  const body = held
    ? t(
        forCount(
          heldHours,
          `${teammate} accepted your invite and joined your workspace. Their passkeys can open it once you approve them under Billing, Sign-in and security, or in 1 hour. If you didn't expect this, choose Block there and remove them from the workspace.`,
          `${teammate} accepted your invite and joined your workspace. Their passkeys can open it once you approve them under Billing, Sign-in and security, or in ${heldHours} hours. If you didn't expect this, choose Block there and remove them from the workspace.`
        )
      )
    : t(
        `${teammate} accepted your invite and joined your workspace. If you didn't expect this, remove them under Team.`
      );
  return { subject, preheader: body.slice(0, 90), text: body, html: [emailHeading(subject), emailText(body)].join("") };
}

/** @param {{ name: string, ownerEmail: string, t?: (text: string) => string }} options */
export function passkeyBlockedMessage({ name, ownerEmail, t = same }) {
  const subject = t(`${ownerEmail} blocked one of your passkeys`);
  const body = t(
    `${ownerEmail} blocked the passkey called "${name}" for their workspace, so it can't open that workspace. It still signs you in to your own account. If you added it yourself, ask them about it. If you didn't, remove it under Billing, Sign-in and security, sign out your other sessions, and secure your email inbox.`
  );
  return { subject, preheader: body.slice(0, 90), text: body, html: [emailHeading(subject), emailText(body)].join("") };
}

/** @param {{ minutes: number, t?: (text: string) => string }} options */
export function supportSignInMessage({ minutes, t = same }) {
  const subject = t("SEO Fix Kit support opened your account");
  const body = t(
    `Someone on the SEO Fix Kit support team opened your account to help with a request. Their access ends by itself within ${minutes} minutes, and it's listed under Activity in your account. If you didn't ask us for help, reply to this email straight away.`
  );
  return { subject, preheader: body.slice(0, 90), text: body, html: [emailHeading(subject), emailText(body)].join("") };
}
