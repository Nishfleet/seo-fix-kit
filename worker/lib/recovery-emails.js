import { emailButton, emailEyebrow, emailFootnote, emailHeading, emailText } from "../../shared/email-layout.js";
import { OFFER_CATALOG } from "../../shared/offers.js";
import { same } from "./email-language.js";

/** @typedef {(text: string) => string} Translate */

/** @param {string} iso
 * @param {Translate & { locale?: string }} t
 * @returns {string} a date and time in UTC, in the reader's language */
export function recoveryTime(iso, t) {
  const time = Date.parse(iso || "");
  if (!Number.isFinite(time)) return "";
  const options = /** @type {const} */ ({
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
    timeZoneName: "short"
  });
  try {
    return new Date(time).toLocaleString(t.locale || "en-GB", options);
  } catch {
    return new Date(time).toLocaleString("en-GB", options);
  }
}

/** @param {{ subject: string, body: string, button?: [string, string], footnote?: string, t: Translate }} parts */
function message({ subject, body, button, footnote = "", t }) {
  return {
    subject,
    preheader: body.slice(0, 90),
    text: [body, button ? `${button[1]}: ${button[0]}` : "", footnote].filter(Boolean).join("\n\n"),
    html: [
      emailEyebrow(t("Account recovery")),
      emailHeading(subject),
      emailText(body),
      button ? emailButton(button[0], button[1], t) : "",
      footnote ? emailFootnote(footnote) : ""
    ].join("")
  };
}

/** @param {{ ownerEmail: string, link: string, days: number, t?: Translate }} options */
export function recoveryInviteMessage({ ownerEmail, link, days, t = same }) {
  return message({
    subject: t(`${ownerEmail} asked you to be their recovery contact`),
    body: t(
      `${ownerEmail} wants you to be able to recover their SEO Fix Kit account if they ever lose access to their email. If you agree and they lose access, you can ask to take the account over. They get an email and have 7 days to stop it. Nothing happens unless you accept, and the link works for ${days} days.`
    ),
    button: [link, t("Accept")],
    footnote: t("If you don't know this person, ignore this email and nothing changes."),
    t
  });
}

/** @param {{ code: string, contactEmail: string, minutes: number, t?: Translate }} options */
export function recoveryCodeMessage({ code, contactEmail, minutes, t = same }) {
  const subject = t(`Your code to add a recovery contact: ${code}`);
  const body = t(
    `Enter ${code} in SEO Fix Kit to invite ${contactEmail} as your recovery contact. A recovery contact can take over your account after a 7-day wait, so only enter it if you asked for this. The code works once and expires in ${minutes} minutes. If you didn't ask, someone may be signed in to your account: sign out every device under Settings, Security.`
  );
  return { subject, preheader: body.slice(0, 90), text: body, html: [emailHeading(subject), emailText(body)].join("") };
}

/** @param {{ contactEmail: string, t?: Translate }} options */
export function recoveryAcceptedMessage({ contactEmail, t = same }) {
  return message({
    subject: t(`${contactEmail} is now your recovery contact`),
    body: t(
      `${contactEmail} accepted, so they can recover your SEO Fix Kit account if you lose access to your email. If they ever start a recovery, we email you first, and you have 7 days to cancel it. You can remove them any time under Settings, Security. If you didn't set this up, remove them there now and sign out your other sessions.`
    ),
    t
  });
}

/** @param {{ link: string, minutes: number, t?: Translate }} options */
export function recoveryStartLinkMessage({ link, minutes, t = same }) {
  return message({
    subject: t("Start recovering an SEO Fix Kit account"),
    body: t(
      `You asked to recover an SEO Fix Kit account that named you as its recovery contact. Open the link to start. We then email the account's owner, and the account moves to you only if they don't cancel within 7 days. The link works for ${minutes} minutes.`
    ),
    button: [link, t("Start the recovery")],
    footnote: t("If you didn't ask for this, ignore this email and nothing changes."),
    t
  });
}

/** @param {{ contactEmail: string, readyAt: string, cancelLink: string, reminder?: boolean, t?: Translate }} options */
export function recoveryRequestedMessage({ contactEmail, readyAt, cancelLink, reminder = false, t = same }) {
  const when = recoveryTime(readyAt, t);
  return message({
    subject: reminder
      ? t(`Reminder: your SEO Fix Kit account moves to ${contactEmail} on ${when}`)
      : t(`${contactEmail} asked to recover your SEO Fix Kit account`),
    body: t(
      `Your recovery contact ${contactEmail} started recovering your SEO Fix Kit account. If you don't cancel, the account moves to ${contactEmail} on ${when}: reports, sites, plan, teammates and connections go with it, and every device signed in to your account is signed out. If you still have access, cancel now. Cancelling also removes them as your recovery contact.`
    ),
    button: [cancelLink, t("Cancel the recovery")],
    footnote: t("You can also cancel under Settings, Security once you sign in."),
    t
  });
}

/** @param {{ accountEmail: string, contactEmail: string, readyAt: string, t?: Translate }} options */
export function recoveryTeamNoticeMessage({ accountEmail, contactEmail, readyAt, t = same }) {
  return message({
    subject: t(`The SEO Fix Kit account you work in may move to ${contactEmail}`),
    body: t(
      `The owner of the SEO Fix Kit account ${accountEmail} named ${contactEmail} as their recovery contact, and ${contactEmail} has started recovering it. Unless the owner cancels, the account moves to ${contactEmail} on ${recoveryTime(readyAt, t)}, and you'll keep working in it. If the owner didn't expect this, tell them now: they can cancel from the email we sent them or under Settings, Security.`
    ),
    t
  });
}

/** @param {{ readyAt: string, link: string, t?: Translate }} options */
export function recoveryWaitingMessage({ readyAt, link, t = same }) {
  const when = recoveryTime(readyAt, t);
  return message({
    subject: t("Your account recovery has started"),
    body: t(
      `We emailed the account's owner. If they don't cancel, you can finish on ${when} with the link below, and we'll email you when it's ready. The account then signs in with this email address.`
    ),
    button: [link, t("Open the recovery")],
    t
  });
}

/** @param {{ link: string, finishBy: string, t?: Translate }} options */
export function recoveryReadyMessage({ link, finishBy, t = same }) {
  const when = recoveryTime(finishBy, t);
  return message({
    subject: t("You can finish recovering the account"),
    body: t(
      `The waiting period is over and the owner didn't cancel. Finish the recovery to move the account to this email address. The link works until ${when}.`
    ),
    button: [link, t("Finish the recovery")],
    t
  });
}

/** @param {{ t?: Translate }} options */
export function recoveryCancelledMessage({ t = same } = {}) {
  return message({
    subject: t("The account recovery was cancelled"),
    body: t(
      "The account's owner cancelled your recovery request, so nothing changed, and you're no longer their recovery contact."
    ),
    t
  });
}

/** @param {string} key */
const planName = (key) => OFFER_CATALOG.find((offer) => offer.key === key)?.name || key;

/** @param {Array<{ offerKey: string, endsAt: string }>} plans
 * @param {Translate & { locale?: string }} t
 * @returns {string} "Pro until 3 February 2027 at 10:00 UTC, Repair Agent until …" */
function planLine(plans, t) {
  return plans.map((plan) => t(`${planName(plan.offerKey)} until ${recoveryTime(plan.endsAt, t)}`)).join(", ");
}

/** @param {{ oldEmail: string, newEmail: string, forOwner: boolean, plans?: Array<{ offerKey: string, endsAt: string }>, t?: Translate }} options */
export function recoveryCompletedMessage({ oldEmail, newEmail, forOwner, plans = [], t = same }) {
  const paid = plans.filter((plan) => plan.endsAt);
  if (forOwner) {
    return message({
      subject: t("Your SEO Fix Kit account was recovered"),
      body: [
        t(
          `Your recovery contact ${newEmail} finished recovering your SEO Fix Kit account, so it now signs in with ${newEmail} instead of ${oldEmail}. Every device was signed out, and its passkeys and API keys were removed.`
        ),
        plans.length
          ? t(
              "We've stopped the plan renewing, so no more payments will be taken from your card. It runs to the end of the period you already paid for, then stops."
            )
          : "",
        t("If you didn't expect this, reply to this email straight away.")
      ]
        .filter(Boolean)
        .join(" "),
      t
    });
  }
  return message({
    subject: t("You recovered the SEO Fix Kit account"),
    body: [
      t(
        `The account that used ${oldEmail} now signs in with ${newEmail}. Sign in with this address to open it. Its API keys were turned off, so make new ones under Developers if you need them, and add a passkey and a recovery contact of your own under Settings, Security.`
      ),
      paid.length
        ? t(
            `The plan was paid for by the previous owner, so it won't renew: ${planLine(paid, t)}. When it ends, choose a plan with your own card under Settings, Billing to keep going. Your reports and sites stay in the account.`
          )
        : ""
    ]
      .filter(Boolean)
      .join(" "),
    t
  });
}
