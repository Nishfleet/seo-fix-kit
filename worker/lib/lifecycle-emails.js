import {
  emailButton,
  emailButtonPair,
  emailDetails,
  emailEyebrow,
  emailFootnote,
  emailHeading,
  emailLink,
  emailList,
  emailText
} from "../../shared/email-layout.js";
import { isLocalSendHour } from "../../shared/client-locale.js";
import { earlyBirdOffer } from "../../shared/early-bird.js";
import { TRIAL_REMINDER_DAYS_BEFORE } from "../../shared/trial-timeline.js";
import { distinctFixes } from "../../shared/fix-patterns.js";
import { applyIgnoredIssues } from "../../shared/ignored-issues.js";
import { ownerCanFix } from "../../shared/platform-limits.js";
import { OFFER_KEYS } from "../../shared/offers.js";
import { dictionaryFor, emailDateLocale, emailLocale, localizeEmail, same } from "./email-language.js";
import { isNudgeableEmail } from "./activation-emails.js";
import { emailPreferencesFor } from "./audit-emails.js";
import { emailSender, sendWorkerEmail } from "./email.js";
import { deliverOnce, deliveryReport, releaseExpiredEmailClaims } from "./email-claims.js";
import { ignoreRulesFor } from "./ignored-issues.js";
import { parseJson } from "./text.js";
import { registrableDomain } from "../../shared/link-graph.js";
import { configuredEngines } from "./ai-answer-engines.js";
import { hydrateReportRow } from "./report-data.js";
import { formatMinorCurrency } from "./plan-pricing.js";
import { dueReferralRewards, REFERRAL_PERCENT } from "./referrals.js";
import {
  createDodoPercentDiscount,
  dodoRetentionReady,
  dunningFollowUpDay,
  fetchDodoSubscription,
  intervalForProduct,
  latestCancelReason,
  lifecycleEventKind,
  lifecycleStateFromEvents,
  allPlanProductIds,
  READ_ONLY_GRACE_DAYS,
  recordRetentionAction,
  renewalNoticeKey,
  winBackDiscountPercent
} from "./retention.js";
import { dataAllowanceForOwner } from "./spend-budget.js";
import { reconciledUnpaidCondition } from "./payment-reconcile.js";
import { REPORT_RETENTION_DAYS } from "./report-data.js";
import { spendMonth } from "../../shared/spend-budget.js";
import { teamDueMessage } from "./team-emails.js";
import { canSeeHost, dueState, utcDay, zonedDay } from "../../shared/team-access.js";
import { workspaceSettingsFor } from "./workspace-settings.js";
import { bulkEmailRoom } from "./email-guard.js";
import { MONEY_KEPT_SQL } from "./paid-features.js";

/** @typedef {((text: string) => string) & { locale?: string }} Translator The email's translator; it carries the recipient's locale */
/** @typedef {{ subject: string, html: string, text: string, preheader?: string, tag?: string }} BuiltEmail */
/** @typedef {(unsubscribeUrl: string, t: Translator) => BuiltEmail | Promise<BuiltEmail>} EmailBuild */
/** @typedef {{ ownerEmail: string, kind: string, marketing?: boolean, teamDue?: boolean, build: EmailBuild }} DueEmail */
/** @typedef {{ timeZone?: string, locale?: string, language?: string }} SendSettings The owner's workspace settings */
/** @typedef {[string, string]} TitledLine A bullet's bold start and the rest, or a detail's label and value */
/** @typedef {{ title: string, fix: string, scoreGain: number }} WeeklyTask */
/** @typedef {{ fixed: number, since: string, scoreBefore: number, scoreNow: number }} WeeklyProgress */
/** @typedef {{ contacted: number, replied: number, live: number, lost: number }} OutreachWeek */
/** @typedef {{ percent: number, expiresAt: string }} WinBackOffer */
/** @typedef {{ id: string, owner_email: string, offer_key: string, event: string, from_status: string, to_status: string, detail_json: string | null, created_at: string, amount_minor: number | null, currency: string | null }} EntitlementEventRow An offer_entitlement_events row with the charge read from its webhook */
/** @typedef {{ title: string, host: string, dueOn: string, reportId: string }} TeamDueFix */
/** @typedef {{ eyebrow: string, eyebrowTone?: "accent" | "bad", headline: string, paragraphs: string[], bullets?: TitledLine[], cta: { href: string, label: string }, why: string, unsubscribeUrl?: string, t?: Translator, translateBullets?: boolean, listMark?: string, numbered?: boolean, details?: TitledLine[], detailsFirst?: boolean, detailsNote?: string, stopLabel?: string }} RenderInput */

const HOUR = 3_600_000;
const REMIND_AFTER_HOURS = 2;
const REMIND_WITHIN_HOURS = 48;
const WELCOME_WITHIN_DAYS = 3;
const LAUNCH_BATCH = 40;
/** @param {string} field */
const WEBHOOK_FIELD = (field) =>
  `(SELECT json_extract(w.payload_json, '$.data.${field}') FROM dodo_webhook_events w
     WHERE json_valid(w.payload_json) AND w.webhook_id = CASE WHEN json_valid(offer_entitlement_events.detail_json)
       THEN json_extract(offer_entitlement_events.detail_json, '$.webhookId') END)`;
const CHARGE_COLUMNS = `${WEBHOOK_FIELD("recurring_pre_tax_amount")} AS amount_minor, ${WEBHOOK_FIELD("currency")} AS currency`;
/** @type {Record<string, string>} */
const PLAN_NAMES = { [OFFER_KEYS.MONITORING]: "Pro", [OFFER_KEYS.AGENCY_WORKSPACE]: "Agency Workspace" };
const ENGLISH = /** @type {Translator} */ (same);

/** @param {RenderInput} input */
function render({
  eyebrow,
  eyebrowTone = "accent",
  headline,
  paragraphs,
  bullets = [],
  cta,
  why,
  unsubscribeUrl = "",
  t = ENGLISH,
  translateBullets = true,
  listMark = "✓",
  numbered = false,
  details = [],
  detailsFirst = false,
  detailsNote = "",
  stopLabel = "Stop these emails"
}) {
  const copy = {
    headline: t(headline),
    paragraphs: paragraphs.map((text) => t(text)),
    bullets: translateBullets
      ? bullets.map(([title, detail]) => /** @type {TitledLine} */ ([t(title), t(detail)]))
      : bullets,
    label: t(cta.label),
    why: t(why),
    stop: t(stopLabel),
    details: details.map(([label, value]) => /** @type {TitledLine} */ ([t(label), value])),
    note: detailsNote ? t(detailsNote) : ""
  };
  const html = [
    emailEyebrow(t(eyebrow), eyebrowTone),
    emailHeading(copy.headline),
    detailsFirst ? emailDetails(copy.details) : "",
    detailsFirst && copy.note ? emailText(copy.note, { size: 14, tone: "muted" }) : "",
    ...copy.paragraphs.map((text) => emailText(text)),
    detailsFirst ? "" : emailDetails(copy.details),
    !detailsFirst && copy.note ? emailText(copy.note, { size: 14, tone: "muted" }) : "",
    copy.bullets.length ? emailList(copy.bullets, { mark: listMark, numbered }) : "",
    emailButton(cta.href, copy.label, t),
    emailFootnote(copy.why, { unsubscribeUrl, unsubscribeLabel: copy.stop })
  ].join("");
  const text = [
    copy.headline,
    "",
    ...(detailsFirst && copy.details.length
      ? [...copy.details.map(([label, value]) => `${label}: ${value}`), ...(copy.note ? [copy.note] : []), ""]
      : []),
    ...copy.paragraphs.flatMap((text, index) => (index ? ["", text] : [text])),
    ...(!detailsFirst && copy.details.length
      ? ["", ...copy.details.map(([label, value]) => `${label}: ${value}`), ...(copy.note ? [copy.note] : [])]
      : []),
    ...(copy.bullets.length ? [""] : []),
    ...copy.bullets.map(([title, detail], index) => `- ${numbered ? `${index + 1}. ` : ""}${title} ${detail}`),
    "",
    `${copy.label}: ${cta.href}`,
    "",
    copy.why,
    ...(unsubscribeUrl ? [`${copy.stop}: ${unsubscribeUrl}`] : [])
  ].join("\n");
  return { html, text };
}

/** @param {{ appOrigin: string, host?: string, reportId?: string, offerKey?: string, unsubscribeUrl: string, t?: Translator }} options */
function buildCheckoutReminder({
  appOrigin,
  host = "",
  reportId = "",
  offerKey = OFFER_KEYS.FIX_PACK,
  unsubscribeUrl,
  t = ENGLISH
}) {
  const fixPack = offerKey === OFFER_KEYS.FIX_PACK;
  const name = fixPack ? "Fix Pack" : PLAN_NAMES[offerKey] || "plan";
  const subject = fixPack && host ? `Your ${host} fixes are one step away` : `Your ${name} checkout is still open`;
  const href =
    fixPack && reportId ? `${appOrigin}/beta/reports/${encodeURIComponent(reportId)}` : `${appOrigin}/beta/billing`;
  const body = render({
    t,
    eyebrow: "Still there?",
    headline: subject,
    paragraphs: [
      fixPack
        ? host
          ? `You didn't finish your ${name} checkout for ${host}. Your report is saved, and every problem it found is waiting with its fix.`
          : `You didn't finish your ${name} checkout. Your report is saved, and every problem it found is waiting with its fix.`
        : `You didn't finish your ${name} checkout. Nothing was charged.`,
      "If something went wrong at checkout, or you have a question first, just reply to this email."
    ],
    cta: { href, label: fixPack ? "Finish unlocking my fixes" : `Finish ${name} checkout` },
    why: "You get this once because a checkout was left open.",
    unsubscribeUrl
  });
  return {
    subject: t(subject),
    ...body,
    preheader: t("Your report is saved. Reply if checkout gave you trouble."),
    tag: "checkout-reminder"
  };
}

/** @param {{ appOrigin: string, offerKey: string, aiTracking?: boolean, t?: Translator }} options */
function buildWelcome({ appOrigin, offerKey, aiTracking = false, t = ENGLISH }) {
  const name = PLAN_NAMES[offerKey] || "your plan";
  const agency = offerKey === OFFER_KEYS.AGENCY_WORKSPACE;
  const subject = `Welcome to ${name}: three things to set up first`;
  /** @type {TitledLine[]} */
  const bullets = agency
    ? [
        ["Add your brand.", "Your logo and colours go on every report and PDF you send clients."],
        ["Add a report domain.", "Clients open reports on your own domain."],
        ["Invite your team.", "Everyone works from the same reports and fix queue."]
      ]
    : [
        ["Turn on weekly checks.", "We rerun your sites every week and email what you fixed and what's new."],
        ["Connect Google Search Console.", "Problems get ranked by the clicks they cost you."],
        aiTracking
          ? ["Track AI answers.", "See which AI answer engines cite your site, and who they pick instead."]
          : ["Check AI readiness.", "See whether AI answer engines can read and quote your pages."]
      ];
  const body = render({
    t,
    eyebrow: "You're in",
    headline: `Thanks for choosing ${name}.`,
    paragraphs: [
      "Every report you run is now unlocked, with the fix for each problem. Here's what gets the most out of it:"
    ],
    bullets,
    cta: { href: `${appOrigin}/beta`, label: "Open my dashboard" },
    why: "Questions or a problem? Reply to this email and it reaches the founder directly. Invoices and cancelling are under Billing in your dashboard."
  });
  return { subject: t(subject), ...body, preheader: t("Three things to set up first."), tag: "plan-welcome" };
}

/** @param {{ appOrigin: string, launchDate: unknown, now?: Date, unsubscribeUrl: string, t?: Translator }} options */
function buildLaunchAnnouncement({ appOrigin, launchDate, now = new Date(), unsubscribeUrl, t = ENGLISH }) {
  const offer = earlyBirdOffer(launchDate, now);
  const subject = "SEO Fix Kit is live";
  const body = render({
    t,
    eyebrow: "We're live",
    headline: "SEO Fix Kit is open. Check your site in a minute.",
    paragraphs: [
      "You asked to hear when SEO Fix Kit opened. It's open now.",
      "It opens your pages in a real browser, finds what stops Google and AI answers from reading them, writes the fix for each problem, and reruns the check to prove it worked."
    ],
    bullets: offer
      ? [
          [
            "Early-bird price:",
            `the Fix Pack is ${offer.price} instead of ${offer.regularPrice} until ${offer.endsLabel}.`
          ]
        ]
      : [],
    cta: { href: `${appOrigin}/check`, label: "Check my site free" },
    why: "You get this once because you joined the SEO Fix Kit waitlist.",
    unsubscribeUrl
  });
  return {
    subject: t(subject),
    ...body,
    preheader: t("Check your site free in about a minute."),
    tag: "launch-announcement"
  };
}

/** @param {string} iso
 * @param {{ locale?: string }} [t] the email's translator, which carries the recipient's locale
 */
function dateLabel(iso, t) {
  const time = Date.parse(iso || "");
  if (!Number.isFinite(time)) return "";
  const locale = emailDateLocale(t);
  const month = /^en\b/i.test(locale) ? "short" : "long";
  const options = /** @type {const} */ ({ month, day: "numeric", year: "numeric", timeZone: "UTC" });
  try {
    return new Date(time).toLocaleDateString(locale, options);
  } catch {
    return new Date(time).toLocaleDateString("en-GB", options);
  }
}

/** @param {{ amount?: string, amountMinor?: number, currency?: string }} price
 * @param {{ locale?: string }} [t]
 */
function priceLabel({ amount = "", amountMinor = 0, currency = "" }, t) {
  return amountMinor && currency ? formatMinorCurrency(amountMinor, currency, emailLocale(t)) : amount;
}

/** @param {{ appOrigin: string, offerKey: string, stillActive?: boolean, followUpDay?: number, shopify?: boolean, amountMinor?: number, currency?: string, failedAt?: string, t?: Translator }} options */
function buildPaymentFailed({
  appOrigin,
  offerKey,
  stillActive = false,
  followUpDay = 0,
  shopify = false,
  amountMinor = 0,
  currency = "",
  failedAt = "",
  t = ENGLISH
}) {
  const name = PLAN_NAMES[offerKey] || "plan";
  const subject = followUpDay
    ? followUpDay >= 7
      ? `Last reminder: your ${name} payment still hasn't gone through`
      : `Your ${name} payment still needs a new card`
    : `Your ${name} payment didn't go through`;
  const status = stillActive
    ? `The latest payment for your ${name} subscription failed. Your plan stays on while we retry the card over the next few days.`
    : `The latest payment for your ${name} subscription failed, so the plan is on hold. Your reports and settings are safe.`;
  const body = render({
    t,
    eyebrow: followUpDay ? "Reminder" : "Action needed",
    eyebrowTone: "bad",
    headline: subject,
    paragraphs: [
      ...(amountMinor && currency ? ["Plus any tax that applies."] : []),
      shopify
        ? `Shopify paused the ${name} charge because your store's Shopify bill is unpaid. Your reports and settings are safe.`
        : followUpDay
          ? `We tried your card again and the payment for ${name} still didn't go through. Your reports and settings are safe.`
          : status,
      shopify
        ? "Pay your bill in Shopify admin under Settings, then Billing, and the plan picks up where it left off on its own."
        : "Update your card under Billing and the plan picks up where it left off. Banks sometimes block a first foreign charge, so a quick OK to your bank can also fix it.",
      ...(followUpDay >= 7
        ? [
            stillActive
              ? "If the retries fail, the plan goes on hold and features that need it lock until the payment goes through."
              : "Until then the plan stays on hold, so features that need it stay locked."
          ]
        : [])
    ],
    details: /** @type {TitledLine[]} */ ([
      ["Amount", priceLabel({ amountMinor, currency }, t)],
      ["Failed on", dateLabel(failedAt, t)]
    ]).filter(([, value]) => value),
    detailsFirst: true,
    cta: shopify
      ? { href: `${appOrigin}/beta/billing`, label: "Open billing" }
      : { href: `${appOrigin}/beta/billing`, label: "Update payment details" },
    why: followUpDay
      ? "You get at most two reminders after a failed payment. They stop as soon as the card works. Reply if you need help."
      : "You get this because a subscription payment failed. Reply if you need help."
  });
  return {
    subject: t(subject),
    ...body,
    preheader: t(
      shopify
        ? "Your reports are safe. Pay your Shopify bill to carry on."
        : "Your reports are safe. Update your card to carry on."
    ),
    tag: followUpDay ? `dunning-day-${followUpDay}` : "payment-failed"
  };
}

/** @param {{ appOrigin: string, offerKey: string, resumed?: boolean, amountMinor?: number, currency?: string, paidAt?: string, t?: Translator }} options */
function buildRecovered({
  appOrigin,
  offerKey,
  resumed = false,
  amountMinor = 0,
  currency = "",
  paidAt = "",
  t = ENGLISH
}) {
  const name = PLAN_NAMES[offerKey] || "plan";
  const subject = resumed ? `${name} is back on` : `Payment received: ${name} is back on`;
  const body = render({
    t,
    eyebrow: "All set",
    headline: subject,
    paragraphs: [
      ...(!resumed && amountMinor && currency ? ["Plus any tax that applies."] : []),
      resumed
        ? `Your ${name} plan has resumed. Every report is unlocked again and weekly checks pick up from here.`
        : `Thanks for updating your card. The payment went through and your ${name} plan is fully on again.`
    ],
    details: resumed
      ? []
      : /** @type {TitledLine[]} */ ([
          ["Amount", priceLabel({ amountMinor, currency }, t)],
          ["Paid on", dateLabel(paidAt, t)]
        ]).filter(([, value]) => value),
    detailsFirst: true,
    cta: { href: `${appOrigin}/beta`, label: "Open my dashboard" },
    why: "You get this once, to confirm your plan is on again."
  });
  return {
    subject: t(subject),
    ...body,
    preheader: recoveredPreheader({ resumed, amountMinor, currency, paidAt, t }),
    tag: resumed ? "plan-resumed" : "payment-recovered"
  };
}

/** @param {{ resumed: boolean, amountMinor: number, currency: string, paidAt: string, t: Translator }} options */
function recoveredPreheader({ resumed, amountMinor, currency, paidAt, t }) {
  const amount = resumed ? "" : priceLabel({ amountMinor, currency }, t);
  const on = resumed ? "" : dateLabel(paidAt, t);
  if (!amount) return t("Everything is unlocked again.");
  return t(
    on ? `${amount} paid on ${on}. Everything is unlocked again.` : `${amount} paid. Everything is unlocked again.`
  );
}

/** @param {{ appOrigin: string, offerKey: string, resumeAt?: string, t?: Translator }} options */
function buildPaused({ appOrigin, offerKey, resumeAt = "", t = ENGLISH }) {
  const name = PLAN_NAMES[offerKey] || "plan";
  const until = dateLabel(resumeAt, t);
  const subject = until ? `${name} is paused until ${until}` : `${name} is paused`;
  const body = render({
    t,
    eyebrow: "Paused",
    headline: subject,
    paragraphs: [
      `You won't be charged while ${name} is paused. Reports you made on the plan stay readable, and weekly checks are off.`,
      until
        ? `It resumes on ${until} and billing picks up from there. You can resume sooner, or cancel, under Billing.`
        : "Resume it any time under Billing."
    ],
    cta: { href: `${appOrigin}/beta/billing`, label: "Manage my plan" },
    why: "You get this once, to confirm the pause."
  });
  return {
    subject: t(subject),
    ...body,
    preheader: t("No charges while paused. Your reports stay readable."),
    tag: "plan-paused"
  };
}

/** @param {{ appOrigin: string, offerKey: string, resumeAt: string, t?: Translator }} options */
function buildPauseEnding({ appOrigin, offerKey, resumeAt, t = ENGLISH }) {
  const name = PLAN_NAMES[offerKey] || "plan";
  const until = dateLabel(resumeAt, t);
  const subject = `${name} resumes on ${until}`;
  const body = render({
    t,
    eyebrow: "Heads up",
    headline: subject,
    paragraphs: [
      `Your pause ends on ${until}. Then ${name} turns back on and billing restarts at your usual price.`,
      "Nothing to do if you want to carry on. To cancel instead, open Billing before then."
    ],
    cta: { href: `${appOrigin}/beta/billing`, label: "Manage my plan" },
    why: "You get this once, a few days before a pause ends."
  });
  return { subject: t(subject), ...body, preheader: t("Billing restarts when the pause ends."), tag: "pause-ending" };
}

/** @param {{ appOrigin: string, offerKey: string, interval?: string, renewsAt?: string, amount?: string, amountMinor?: number, currency?: string, t?: Translator }} options */
function buildRenewalNotice({
  appOrigin,
  offerKey,
  interval = "month",
  renewsAt = "",
  amount = "",
  amountMinor = 0,
  currency = "",
  t = ENGLISH
}) {
  const name = PLAN_NAMES[offerKey] || "plan";
  const yearly = interval === "year";
  const on = dateLabel(renewsAt, t);
  const subject = yearly
    ? `Your yearly ${name} plan renews on ${on}`
    : `Your monthly ${name} plan renews automatically`;
  const cost = priceLabel({ amount, amountMinor, currency }, t);
  const body = render({
    t,
    eyebrow: "Renewal notice",
    headline: subject,
    paragraphs: [
      yearly
        ? `Your ${name} plan renews automatically for another year.`
        : cost
          ? `Your ${name} plan renews automatically every month.`
          : `Your ${name} plan renews automatically every month, for the price shown under Billing.`,
      "To stop it renewing, open Billing and choose Cancel plan. It takes one step and you keep the plan until the end of the period you paid for."
    ],
    details: /** @type {TitledLine[]} */ ([
      ["Amount", cost],
      ["Renews on", on]
    ]).filter(([, value]) => value),
    detailsFirst: true,
    detailsNote: cost ? "Plus any tax that applies." : "",
    cta: { href: `${appOrigin}/beta/billing`, label: "Review or cancel my plan" },
    why: yearly
      ? "You get this before each yearly renewal, as automatic-renewal laws require."
      : "You get this once a year while your subscription renews automatically, as automatic-renewal laws require."
  });
  return {
    subject: t(subject),
    ...body,
    preheader: t(`Renews automatically. Cancel any time under Billing.`),
    tag: "renewal-notice"
  };
}

/** @param {{ appOrigin: string, endsAt?: string, amount?: string, interval?: string, amountMinor?: number, currency?: string, plan?: string, shopify?: boolean, t?: Translator }} options */
function buildTrialEnding({
  appOrigin,
  endsAt = "",
  amount = "",
  interval = "month",
  amountMinor = 0,
  currency = "",
  plan = "Pro",
  shopify = false,
  t = ENGLISH
}) {
  const on = dateLabel(endsAt, t);
  const subject = `Your free ${plan} trial ends on ${on}`;
  const cost = priceLabel({ amount, amountMinor, currency }, t);
  const price = cost
    ? interval === "year"
      ? t(`${cost} a year (plus any tax shown at checkout)`)
      : t(`${cost} a month (plus any tax shown at checkout)`)
    : t("the price shown under Billing");
  const charged = shopify ? t("added to your Shopify bill") : t("charged to the card you added");
  const body = render({
    t,
    eyebrow: "Trial ending",
    headline: subject,
    paragraphs: [
      `After that, ${plan} renews automatically for ${price}, ${charged}.`,
      `Want to stop? Open Billing and choose Cancel plan before then, and you won't be charged. If you stay, you get the full ${plan} data allowance and number of AI visibility sites.`
    ],
    cta: { href: `${appOrigin}/beta/billing`, label: "Review or cancel my trial" },
    why: "You get this once, a couple of days before a free trial ends."
  });
  return {
    subject: t(subject),
    ...body,
    preheader: t("Cancel before then and you pay nothing."),
    tag: "trial-ending"
  };
}

/** @param {{ appOrigin: string, label?: string, expiresAt?: string, t?: Translator }} options */
function buildApiKeyExpiring({ appOrigin, label = "API key", expiresAt = "", t = ENGLISH }) {
  const on = dateLabel(expiresAt, t);
  const subject = `Your API key “${label}” expires on ${on}`;
  const body = render({
    t,
    eyebrow: "API key",
    headline: subject,
    paragraphs: [
      `Calls made with “${label}” stop working on ${on}. Scripts, agents and integrations that use it will get a 401 with code API_KEY_EXPIRED.`,
      "Create a new key under Alerts & API, swap it into your code or agent, then revoke the old one."
    ],
    cta: { href: `${appOrigin}/beta/developers`, label: "Create a new key" },
    why: "You get this once, a week before an API key you chose to expire stops working."
  });
  return { subject: t(subject), ...body, preheader: t("Swap in a new key before then."), tag: "api-key-expiring" };
}

/** @param {{ appOrigin: string, offerKey: string, endsAt?: string, endedNow?: boolean, t?: Translator }} options */
function buildCancelScheduled({ appOrigin, offerKey, endsAt = "", endedNow = false, t = ENGLISH }) {
  const name = PLAN_NAMES[offerKey] || "plan";
  const until = dateLabel(endsAt, t);
  const subject = endedNow ? `Your ${name} plan has ended` : `Your ${name} cancellation is confirmed`;
  const body = render({
    t,
    eyebrow: endedNow ? "Plan ended" : "Cancellation confirmed",
    headline: subject,
    paragraphs: [
      endedNow
        ? until
          ? `You cancelled ${name} while it was paused, so it ended on ${until} and you won't be charged again.`
          : `You cancelled ${name} while it was paused, so it has ended and you won't be charged again.`
        : until
          ? `${name} won't renew and you won't be charged again. Everything stays on until ${until}.`
          : `${name} won't renew and you won't be charged again. Everything stays on until the end of the period you paid for.`,
      `${endedNow ? "From now on, reports" : until ? `After ${until}, reports` : "After that, reports"} you made on the plan stay readable for ${READ_ONLY_GRACE_DAYS} days and are kept for ${REPORT_RETENTION_DAYS} days, then deleted. ${endedNow ? "You can start a plan again any time under Billing." : "Changed your mind? Keep your plan under Billing any time before it ends."}`
    ],
    cta: { href: `${appOrigin}/beta/billing`, label: endedNow ? "Open billing" : "Keep my plan" },
    why: endedNow
      ? "You get this once, to confirm your paused plan ended."
      : "You get this once, to confirm you cancelled."
  });
  return {
    subject: t(subject),
    ...body,
    preheader: t(until && !endedNow ? `Your plan stays on until ${until}.` : "You won't be charged again."),
    tag: "cancel-confirmed"
  };
}

/** @param {{ appOrigin: string, approved: boolean, organisation?: string, t?: Translator }} options */
function buildDiscountDecision({ appOrigin, approved, organisation = "", t = ENGLISH }) {
  const subject = approved ? "Your nonprofit discount is approved" : "About your nonprofit discount request";
  const body = render({
    t,
    eyebrow: approved ? "Discount approved" : "Discount request",
    headline: approved ? "You're approved." : "We couldn't approve this one.",
    paragraphs: approved
      ? [
          organisation
            ? `Your student and nonprofit discount for ${organisation} is ready.`
            : "Your student and nonprofit discount is ready.",
          "Choose Pro under Billing and the discount is already applied at checkout. There's no code to enter."
        ]
      : [
          organisation
            ? `We couldn't confirm the request for ${organisation} as a school, student or nonprofit.`
            : "We couldn't confirm the request as a school, student or nonprofit.",
          "If we got it wrong, reply to this email with a link that shows your organisation, and we'll look again."
        ],
    cta: approved
      ? { href: `${appOrigin}/beta/billing`, label: "Choose Pro" }
      : { href: `${appOrigin}/beta/billing`, label: "Open billing" },
    why: "You get this once, because you asked for a student or nonprofit discount."
  });
  return {
    subject: t(subject),
    ...body,
    preheader: t(approved ? "It's applied at checkout, no code needed." : "Reply if we got it wrong."),
    tag: "discount-decision"
  };
}

/** @param {{ appOrigin: string, offerKey: string, eventId?: string, reasonKnown?: boolean, t?: Translator }} options */
function buildCancelled({ appOrigin, offerKey, eventId = "", reasonKnown = false, t = ENGLISH }) {
  const name = PLAN_NAMES[offerKey] || "plan";
  const subject = `Your ${name} plan is cancelled`;
  const body = render({
    t,
    eyebrow: "Cancelled",
    headline: "Sorry to see you go.",
    paragraphs: [
      `Your ${name} plan is cancelled and you won't be charged again. Reports you made on the plan stay readable for ${READ_ONLY_GRACE_DAYS} days and are kept for ${REPORT_RETENTION_DAYS} days before they're deleted, and the free check keeps working.`,
      reasonKnown
        ? "Thanks for telling us why you left. If there's anything else, just hit reply. It reaches me directly."
        : eventId
          ? "One question, if you have ten seconds: what made you cancel? Tell us with the button below, or just hit reply. Every answer reaches me and decides what gets fixed next."
          : "One question, if you have ten seconds: what made you cancel? Just hit reply. Every answer reaches me and decides what gets fixed next."
    ],
    cta:
      eventId && !reasonKnown
        ? { href: `${appOrigin}/cancel-feedback/${eventId}`, label: "Tell me why, in one tap" }
        : { href: `${appOrigin}/beta`, label: "Open my reports" },
    why: "You get this once because your subscription ended."
  });
  return {
    subject: t(subject),
    ...body,
    preheader: t("Your reports stay. One quick question."),
    tag: "plan-cancelled"
  };
}

/** @param {{ appOrigin: string, host?: string, unsubscribeUrl: string, aiTracking?: boolean, t?: Translator }} options */
function buildProUpsell({ appOrigin, host, unsubscribeUrl, aiTracking = false, t = ENGLISH }) {
  const subject = host ? `Keep ${host} fixed` : "Keep your site fixed";
  const body = render({
    t,
    eyebrow: "What's next",
    headline: subject,
    paragraphs: [
      "Your Fix Pack is delivered. Sites drift after a fix: a theme update, a new plugin or a redesign can bring problems back.",
      "Pro reruns your sites every week, unlocks every report with its fix files, and emails you what got fixed and what's new."
    ],
    bullets: [
      ["Weekly checks", "on your verified sites, with the changes since last week."],
      ["Every report unlocked", "with the fix for each problem."],
      ...(aiTracking
        ? [/** @type {TitledLine} */ (["AI answers tracked", "so you see which AI answer engines cite you."])]
        : [])
    ],
    cta: { href: `${appOrigin}/pricing`, label: "See Pro" },
    why: "You get this once, after your first Fix Pack was delivered.",
    unsubscribeUrl
  });
  return { subject: t(subject), ...body, preheader: t("Weekly checks so fixes stay fixed."), tag: "pro-upsell" };
}

/** @param {{ appOrigin: string, unsubscribeUrl: string, reason?: string, discount?: WinBackOffer | null, t?: Translator }} options */
function buildWinBack({ appOrigin, unsubscribeUrl, reason = "", discount = null, t = ENGLISH }) {
  const subject = discount
    ? `${discount.percent}% off your first month back`
    : reason === "missing"
      ? "Here's what's new since you left"
      : "A month on: has anything changed on your site?";
  const lead = "It's been about a month since your plan ended. Your reports are still in your account.";
  const paragraphs = discount
    ? [
        lead,
        `If price was the problem, here's ${discount.percent}% off your first month back. There's no code to type: it's applied at checkout when you're signed in with this email, until ${dateLabel(discount.expiresAt, t)}.`
      ]
    : reason === "missing"
      ? [
          lead,
          "You told us something was missing. We ship every week, so the changelog may already have it. If it doesn't, reply and tell me what you need."
        ]
      : reason === "done"
        ? [
            lead,
            "Your fixes were done when you left. Sites drift with theme updates, plugins and redesigns, so a free audit now shows whether anything has slipped. If it has, a Fix Pack covers just that report."
          ]
        : [
            lead,
            "Sites drift, so a free audit now shows whether anything has broken since. If you left because something was missing or wrong, reply and tell me. It goes straight to me."
          ];
  const cta = discount
    ? { href: `${appOrigin}/beta/billing`, label: "Come back to my plan" }
    : reason === "missing"
      ? { href: `${appOrigin}/changelog`, label: "See what's new" }
      : { href: `${appOrigin}/beta#new-audit`, label: "Run a free audit" };
  const body = render({
    t,
    eyebrow: "Checking in",
    headline: subject,
    paragraphs,
    cta,
    why: "You get this once, a month after your plan ended.",
    unsubscribeUrl
  });
  return { subject: t(subject), ...body, preheader: t("Your reports are still here."), tag: "win-back" };
}

/** @param {{ appOrigin: string, offerKey: string, unsubscribeUrl: string, t?: Translator }} options */
function buildInactiveNudge({ appOrigin, offerKey, unsubscribeUrl, t = ENGLISH }) {
  const name = PLAN_NAMES[offerKey] || "your plan";
  const subject = "Your site hasn't been checked in three weeks";
  const body = render({
    t,
    eyebrow: "Quick check",
    headline: subject,
    paragraphs: [
      `You're on ${name}, but no audit has run in the last three weeks, so new problems could be going unnoticed.`,
      "Turn on weekly checks once and we'll rerun your sites every week and email you only what changed."
    ],
    cta: { href: `${appOrigin}/beta#new-audit`, label: "Run an audit and turn on weekly checks" },
    why: "You get this at most once a month while your plan is unused.",
    unsubscribeUrl
  });
  return { subject: t(subject), ...body, preheader: t("One click turns on weekly checks."), tag: "inactive-nudge" };
}

/** @param {{ appOrigin: string, t?: Translator }} options */
function buildReferralReward({ appOrigin, t = ENGLISH }) {
  const body = render({
    t,
    eyebrow: "Referral reward",
    headline: `Someone you referred bought a Fix Pack. Your next purchase is ${REFERRAL_PERCENT}% off.`,
    paragraphs: [
      `Thank you for sharing SEO Fix Kit. Your next Fix Pack is ${REFERRAL_PERCENT}% off, or your first month of Pro if you start it.`,
      "There's no code to enter: the discount is applied at checkout when you're signed in with this email."
    ],
    cta: { href: `${appOrigin}/beta/billing`, label: "Open billing" },
    why: "You're getting this because someone signed up with your referral link and paid."
  });
  return {
    subject: t(`You earned ${REFERRAL_PERCENT}% off your next SEO Fix Kit purchase`),
    ...body,
    preheader: t("Applied at checkout, no code needed."),
    tag: "referral-reward"
  };
}

/** @param {{ appOrigin: string, token: string, t?: Translator }} options */
function buildSupportCsat({ appOrigin, token, t = ENGLISH }) {
  /** @param {string} answer */
  const href = (answer) => `${appOrigin}/support/csat/${token}?answer=${answer}`;
  const subject = t("Did this solve it?");
  const intro = t("We marked your question as done. One tap tells us whether our reply actually solved it.");
  const yes = t("Yes, it’s solved");
  const no = t("No, not yet");
  const why = t("You get this once per question. If it isn’t solved, tapping No reopens it and a person follows up.");
  const html = [
    emailEyebrow(t("Support")),
    emailHeading(subject),
    emailText(intro),
    emailButtonPair(
      [
        { href: href("yes"), label: yes },
        { href: href("no"), label: no }
      ],
      t
    ),
    emailFootnote(why)
  ].join("");
  const text = [subject, "", intro, "", `${yes}: ${href("yes")}`, `${no}: ${href("no")}`, "", why].join("\n");
  return { subject, html, text, preheader: t("One tap: yes or no."), tag: "support-csat" };
}

/** @param {{ appOrigin: string, title: string, changelogDate?: string | null, unsubscribeUrl: string, t?: Translator }} options */
function buildRoadmapShipped({ appOrigin, title, changelogDate = "", unsubscribeUrl, t = ENGLISH }) {
  const href = `${appOrigin}/changelog${changelogDate ? `#${changelogDate}` : ""}`;
  const subject = `Shipped: ${title}`;
  const body = render({
    t,
    eyebrow: "You voted for this",
    headline: subject,
    paragraphs: [
      `You voted for “${title}” on the SEO Fix Kit roadmap. It’s live now.`,
      "The changelog has the details. If it doesn’t do what you hoped, reply to this email."
    ],
    cta: { href, label: "See what shipped" },
    why: "You get this once because you voted for this item on the public roadmap.",
    unsubscribeUrl
  });
  return { subject: t(subject), ...body, preheader: t("Something you voted for is live."), tag: "roadmap-shipped" };
}

/** @typedef {import("../../shared/audit/types").RepairPlanItem & { severity?: string }} ReportItem A repair plan step or finding, as saved in report_json */
/** @type {Record<string, number>} */
const SEVERITY_ORDER = { critical: 0, warning: 1, notice: 2 };
/** @param {ReportItem} item */
const severityOrder = (item) => SEVERITY_ORDER[/** @type {string} */ (item?.severity)] ?? 3;
/** @param {ReportItem} item */
const openItem = (item) => Boolean(item?.title) && item.severity !== "good" && ownerCanFix(item);

/** @param {{ repairPlan?: unknown, findings?: unknown }} [report] the latest report @param {number} [limit] @returns {WeeklyTask[]} */
function weeklyTasks(report = {}, limit = 3) {
  /** @type {ReportItem[]} */
  const plan = (Array.isArray(report.repairPlan) ? report.repairPlan : []).filter(openItem);
  const source = plan.length
    ? [...plan].sort(
        (a, b) =>
          Number(b.scoreGain || 0) - Number(a.scoreGain || 0) ||
          severityOrder(a) - severityOrder(b) ||
          Number(a.priority || 0) - Number(b.priority || 0)
      )
    : (Array.isArray(report.findings) ? report.findings : [])
        .filter((finding) => openItem(finding) && finding.severity)
        .sort((a, b) => severityOrder(a) - severityOrder(b));
  return distinctFixes(source, limit).map((item) => ({
    title: String(item.title),
    fix: String(item.fix || "").trim(),
    scoreGain: Math.max(0, Math.round(Number(item.scoreGain || 0)))
  }));
}

/** @param {any} report the latest report
 * @returns {{ fixed: number, since: string, scoreBefore: number, scoreNow: number } | null} what got fixed since the
 * report before it, from the delta saved with the report (the same one the report and agency client reports show),
 * or null when there's nothing earlier to compare with or nothing was fixed */
export function weeklyProgress(report = {}) {
  const delta = report?.reportDelta;
  if (delta?.status !== "ready") return null;
  const fixed = Array.isArray(delta.fixedProblems)
    ? delta.fixedProblems.length
    : Number(delta.summary?.fixedIssuesCount || 0);
  if (!(fixed > 0)) return null;
  return {
    fixed,
    since: String(delta.previous?.scannedAt || ""),
    scoreBefore: Number(delta.summary?.scoreBefore ?? delta.previous?.score ?? 0),
    scoreNow: Number(delta.summary?.scoreNow ?? report.score ?? 0)
  };
}

const LOST_LINK_STATUSES = ["missing", "page-gone", "nofollow", "noindex"];

/** @param {any} env
 * @param {string} ownerEmail
 * @param {string} host the site the weekly email is about
 * @param {Date} now
 * @returns {Promise<{ contacted: number, replied: number, live: number, lost: number } | null>} the owner's link
 * outreach for the site over the last 7 days, and the links won that are live now, or null when there is none */
export async function outreachWeek(env, ownerEmail, host, now) {
  const site = registrableDomain(host || "");
  if (!site) return null;
  const since = new Date(now.getTime() - 7 * 24 * HOUR).toISOString();
  const row = await env.WAITLIST_DB.prepare(
    `SELECT COALESCE(SUM(contacted_at >= ?), 0) AS contacted, COALESCE(SUM(replied_at >= ?), 0) AS replied,
       COALESCE(SUM(link_status = 'live'), 0) AS live,
       COALESCE(SUM(link_status IN (${LOST_LINK_STATUSES.map(() => "?").join(", ")}) AND link_checked_at >= ?), 0) AS lost
     FROM outreach_prospects WHERE owner_email = ? AND site_domain = ?`
  )
    .bind(since, since, ...LOST_LINK_STATUSES, since, ownerEmail, site)
    .first();
  const week = {
    contacted: Number(row?.contacted || 0),
    replied: Number(row?.replied || 0),
    live: Number(row?.live || 0),
    lost: Number(row?.lost || 0)
  };
  return week.contacted || week.replied || week.live || week.lost ? week : null;
}

/** @param {{ contacted: number, replied: number, live: number, lost: number } | null} week
 * @returns {string[]} the weekly email's outreach lines */
function outreachLines(week) {
  if (!week) return [];
  /** @param {number} n @param {string} one @param {string} many */
  const count = (n, one, many) => (n === 1 ? `1 ${one}` : `${n} ${many}`);
  const lines = [
    `Link outreach in the last 7 days: ${count(week.contacted, "site contacted", "sites contacted")}, ${count(week.replied, "reply", "replies")}, ${count(week.lost, "link lost", "links lost")}.`
  ];
  if (week.live) lines.push(week.live === 1 ? "1 link you won is live." : `${week.live} links you won are live.`);
  if (week.replied) lines.push("Open the report's link opportunities to sort each reply and copy a suggested answer.");
  return lines;
}

/** @param {Date} now */
function isoWeekKey(now) {
  const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  day.setUTCDate(day.getUTCDate() + 4 - (day.getUTCDay() || 7));
  const yearStart = Date.UTC(day.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((day.getTime() - yearStart) / 86_400_000 + 1) / 7);
  return `${day.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

/** @param {{ appOrigin: string, host?: string, reportId?: string, tasks?: WeeklyTask[], progress?: WeeklyProgress | null, outreach?: OutreachWeek | null, unsubscribeUrl: string, t?: Translator }} options */
function buildWeeklyTasks({
  appOrigin,
  host = "",
  reportId = "",
  tasks = [],
  progress = null,
  outreach = null,
  unsubscribeUrl,
  t = ENGLISH
}) {
  const site = host || "your site";
  const count = tasks.length;
  const since = progress ? dateLabel(progress.since, t) : "";
  /** @type {string[]} */
  const fixedLines = [];
  if (progress) {
    const n = progress.fixed;
    if (since)
      fixedLines.push(
        n === 1
          ? `You fixed 1 problem since the check on ${since}.`
          : `You fixed ${n} problems since the check on ${since}.`
      );
    else
      fixedLines.push(
        n === 1 ? "You fixed 1 problem since the last check." : `You fixed ${n} problems since the last check.`
      );
    if (progress.scoreNow > progress.scoreBefore)
      fixedLines.push(`Your score went from ${progress.scoreBefore} to ${progress.scoreNow}.`);
  }
  const subject =
    count === 3
      ? `This week's three fixes for ${site}`
      : count === 1
        ? `This week's fix for ${site}`
        : `This week's fixes for ${site}`;
  const body = render({
    t,
    eyebrow: "This week",
    headline:
      count === 1 ? `One fix for ${site} this week.` : `${count === 3 ? "Three" : "Two"} fixes for ${site} this week.`,
    paragraphs: [
      ...fixedLines,
      count === 1
        ? "This is the fix from your latest report that should raise your score the most. Do it first and leave the rest for later."
        : "These are the fixes from your latest report that should raise your score the most. Do these first and leave the rest for later.",
      ...outreachLines(outreach)
    ],
    translateBullets: false,
    numbered: true,
    bullets: tasks.map(
      (task) =>
        /** @type {TitledLine} */ ([
          `${task.title}.`,
          [
            task.fix,
            task.scoreGain === 1
              ? t("About +1 point.")
              : task.scoreGain > 0
                ? t(`About +${task.scoreGain} points.`)
                : ""
          ]
            .filter(Boolean)
            .join(" ")
        ])
    ),
    cta: {
      href: reportId ? `${appOrigin}/beta/reports/${encodeURIComponent(reportId)}` : `${appOrigin}/beta`,
      label: "Open my report"
    },
    why: "You get this every Monday while your plan is active.",
    stopLabel: "Stop tips and offers like this",
    unsubscribeUrl
  });
  return {
    subject: t(subject),
    ...body,
    preheader: t(
      !progress
        ? "Only the top fixes from your latest report."
        : progress.fixed === 1
          ? "1 problem fixed, and the top fixes for this week."
          : `${progress.fixed} problems fixed, and the top fixes for this week.`
    ),
    tag: "weekly-tasks"
  };
}

/** @param {Date} now @param {string} timeZone */
function localMonday(now, timeZone) {
  const day = new Date(`${zonedDay(now, timeZone || "UTC")}T00:00:00Z`);
  return day.getUTCDay() === 1 ? day : null;
}

/** @param {Env} env @param {Date} now */
async function dueWeeklyTasks(env, now) {
  if (![0, 1, 2].includes(now.getUTCDay())) return [];
  /** @type {D1Result<{ owner_email: string, report_id: string, target_host: string }>} */
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT o.owner_email, r.id AS report_id, r.target_host FROM (
       SELECT DISTINCT owner_email FROM offer_entitlements
       WHERE offer_key IN (?, ?) AND status = 'active' AND revoked_at IS NULL
     ) o
     JOIN audit_reports r ON r.id = (
       SELECT x.id FROM audit_reports x WHERE x.owner_email = o.owner_email
         AND (x.expires_at IS NULL OR x.expires_at > ?) AND x.served_error IS NULL ORDER BY x.created_at DESC LIMIT 1
     )
     WHERE NOT EXISTS (SELECT 1 FROM lifecycle_emails_held l WHERE l.owner_email = o.owner_email
         AND l.kind LIKE 'weekly-tasks:%' AND l.sent_at >= ?)
       AND NOT EXISTS (SELECT 1 FROM email_preferences p WHERE p.owner_email = o.owner_email AND p.marketing_emails = 'off')
     ORDER BY o.owner_email LIMIT 1000`
  )
    .bind(
      OFFER_KEYS.MONITORING,
      OFFER_KEYS.AGENCY_WORKSPACE,
      now.toISOString(),
      new Date(now.getTime() - 3 * 24 * HOUR).toISOString()
    )
    .all();
  const settings = await workspaceSettingsFor(
    env,
    results.map((row) => row.owner_email)
  );
  /** @type {{ owner_email: string, report_id: string, target_host: string, kind: string }[]} */
  const ready = [];
  for (const row of results) {
    const timeZone = settings.get(row.owner_email)?.timeZone || "";
    const monday = localMonday(now, timeZone);
    if (!monday || (timeZone && !isLocalSendHour(now, timeZone))) continue;
    ready.push({ ...row, kind: `weekly-tasks:${isoWeekKey(monday)}` });
    if (ready.length >= 25) break;
  }
  const due = [];
  for (const row of ready) {
    /** @type {{ id: string, report_json: string | null } | null} */
    const stored = await env.WAITLIST_DB.prepare("SELECT id, report_json FROM audit_reports WHERE id = ? LIMIT 1")
      .bind(row.report_id)
      .first();
    const hydrated = stored ? await hydrateReportRow(env, stored) : null;
    let report;
    try {
      report = JSON.parse(hydrated?.report_json || "null");
    } catch {
      report = null;
    }
    if (!report) continue;
    const kept = applyIgnoredIssues(report, await ignoreRulesFor(env, row.owner_email, row.target_host));
    const tasks = weeklyTasks(kept);
    if (tasks.length)
      due.push({
        ownerEmail: row.owner_email,
        reportId: row.report_id,
        host: row.target_host,
        kind: row.kind,
        tasks,
        progress: weeklyProgress(kept),
        outreach: await outreachWeek(env, row.owner_email, row.target_host, now).catch(() => null)
      });
  }
  return due;
}

/** @param {number | null} value
 * @param {{ locale?: string }} [t]
 */
const usd = (value, t) => formatMinorCurrency(Math.round(Number(value || 0) * 100), "USD", emailLocale(t));

/** @param {{ appOrigin: string, threshold: number, spentUsd: number | null, totalUsd: number | null, t?: Translator }} options */
function buildDataAllowanceAlert({ appOrigin, threshold, spentUsd, totalUsd, t = ENGLISH }) {
  const full = threshold >= 100;
  const subject = full
    ? "You've used all of this month's paid data"
    : `You've used ${threshold}% of this month's paid data`;
  const body = render({
    t,
    eyebrow: full ? "Paid data used up" : "Heads up",
    headline: subject,
    paragraphs: [
      `Paid data this month: ${usd(spentUsd, t)} of ${usd(totalUsd, t)}. It pays for live lookups such as rank checks, AI answers and keyword research.`,
      full
        ? "Those pause until the 1st of next month, unless you add a top-up. Your audits, fixes and Search Console data keep working."
        : "When it runs out, those pause until the 1st of next month. Your audits, fixes and Search Console data keep working."
    ],
    cta: { href: `${appOrigin}/beta/billing`, label: "See usage" },
    why: "You get this at most twice a month, at 80% and at 100%."
  });
  return {
    subject: t(subject),
    ...body,
    preheader: t(`${usd(spentUsd, t)} of ${usd(totalUsd, t)} used this month.`),
    tag: "data-allowance"
  };
}

/** @param {Env} env @param {Date} now */
async function dueDataAllowanceAlerts(env, now) {
  const month = spendMonth(now.getTime());
  /** @type {D1Result<{ owner_email: string }>} */
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT v.owner_email FROM vendor_spend v WHERE v.month = ? AND v.owner_email != '*'
      AND NOT EXISTS (SELECT 1 FROM lifecycle_emails_held l WHERE l.owner_email = v.owner_email AND l.kind = ?)
      GROUP BY v.owner_email HAVING SUM(v.usd) > 0
      ORDER BY EXISTS (SELECT 1 FROM lifecycle_emails_held l WHERE l.owner_email = v.owner_email AND l.kind = ?),
        SUM(v.usd) DESC, v.owner_email LIMIT 200`
  )
    .bind(month, `data-allowance-100:${month}`, `data-allowance-80:${month}`)
    .all();
  const due = [];
  for (const row of results) {
    const allowance = await dataAllowanceForOwner(env, row.owner_email, "", now.getTime());
    const threshold = allowance.level === "full" ? 100 : allowance.level === "warn" ? 80 : 0;
    if (threshold) due.push({ owner_email: row.owner_email, threshold, month, allowance });
  }
  return due;
}

/** @description The footer link on billing, account and other transactional emails. They can't be unsubscribed from, so they carry no List-Unsubscribe header, only a way to manage the optional emails.
 * @param {{ subject: string, html: string, text: string }} message
 * @param {string} manageUrl
 * @param {(text: string) => string} t
 */
function withManageLink(message, manageUrl, t) {
  const label = t("Manage email preferences");
  return {
    ...message,
    html: `${message.html}${emailText(emailLink(manageUrl, label, { quiet: true }), { size: 14, tone: "muted", html: true })}`,
    text: `${message.text}\n${label}: ${manageUrl}`
  };
}

/** @description Sends one lifecycle email at most once per owner and kind: claim, send, then confirm (see `deliverOnce`). Marketing emails wait for the owner's local send hour, follow the marketing switch and carry a one-click List-Unsubscribe that turns off marketing only. The daily due-fixes email follows its own switch. Everything else is transactional (billing notices, welcome, account and support emails): never unsubscribable, with a link to manage preferences instead.
 * @returns {Promise<{ status: import("./email-claims.js").DeliveryStatus | "waiting", error?: string }>}
 */
/** @param {Env} env
 * @param {{ ownerEmail: string, kind: string, now: Date, build: EmailBuild, appOrigin: string, marketing?: boolean, teamDue?: boolean, settings?: SendSettings, dictionaries?: import("./email-language.js").DictionaryCache }} options */
async function claimAndSend(
  env,
  {
    ownerEmail,
    kind,
    now,
    build,
    appOrigin,
    marketing = true,
    teamDue = false,
    settings = {},
    dictionaries = new Map()
  }
) {
  if (!isNudgeableEmail(ownerEmail)) return { status: "waiting" };
  if (marketing && settings.timeZone && !isLocalSendHour(now, settings.timeZone)) return { status: "waiting" };
  return deliverOnce(env.WAITLIST_DB, {
    ownerEmail,
    kind,
    now,
    send: async () => {
      const preferences = await emailPreferencesFor(env, ownerEmail);
      if (!preferences) return { skipped: "no-address" };
      if (marketing && !preferences.marketingEmails) return { skipped: "unsubscribed" };
      if (teamDue && !preferences.teamDueEmails) return { skipped: "unsubscribed" };
      const unsubscribeUrl = marketing
        ? `${appOrigin}/email/unsubscribe/${preferences.unsubscribeToken}/marketing`
        : teamDue
          ? `${appOrigin}/email/unsubscribe/${preferences.unsubscribeToken}/team-due`
          : "";
      const manageUrl = unsubscribeUrl ? "" : `${appOrigin}/beta/settings/notifications`;
      const language = settings.language || "en";
      const dictionary = await dictionaryFor(env, language, dictionaries);
      const message = await localizeEmail(
        async (t) => {
          const built = await build(unsubscribeUrl, t);
          return manageUrl ? withManageLink(built, manageUrl, t) : built;
        },
        dictionary,
        language,
        settings.locale
      );
      await sendWorkerEmail(env, { to: preferences.ownerEmail, ...message, unsubscribeUrl });
    }
  });
}

/** @param {Env} env @param {Date} now */
async function dueFixPackReminders(env, now) {
  const checked = reconciledUnpaidCondition("f", now.getTime());
  /** @type {D1Result<{ owner_email: string, report_id: string, target_host: string }>} */
  const { results = [] } = await env.WAITLIST_DB.prepare(
    "SELECT f.owner_email, f.report_id, f.target_host FROM fix_requests f " +
      "WHERE f.is_test = 0 AND f.status = 'checkout_created' AND f.paid_at IS NULL " +
      "AND f.checkout_created_at <= ? AND f.checkout_created_at >= ? " +
      "AND NOT EXISTS (SELECT 1 FROM fix_requests p WHERE p.report_id = f.report_id AND p.paid_at IS NOT NULL) " +
      "AND NOT EXISTS (SELECT 1 FROM lifecycle_emails_held l WHERE l.owner_email = f.owner_email " +
      "AND l.kind = 'checkout-reminder:fix:' || f.report_id) " +
      `AND ${checked.sql} ` +
      "ORDER BY f.checkout_created_at LIMIT 25"
  )
    .bind(
      new Date(now.getTime() - REMIND_AFTER_HOURS * HOUR).toISOString(),
      new Date(now.getTime() - REMIND_WITHIN_HOURS * HOUR).toISOString(),
      ...checked.values
    )
    .all();
  return results;
}

/** @param {Env} env @param {Date} now */
async function duePlanReminders(env, now) {
  const window = [
    new Date(now.getTime() - REMIND_AFTER_HOURS * HOUR).toISOString(),
    new Date(now.getTime() - REMIND_WITHIN_HOURS * HOUR).toISOString()
  ];
  /** @type {D1Result<{ owner_email: string, offer_key: string }>} */
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT owner_email, offer_key FROM (
       SELECT owner_email, offer_key, checkout_created_at FROM plan_checkout_sessions
       UNION ALL
       SELECT owner_email, '${OFFER_KEYS.MONITORING}' AS offer_key, checkout_created_at FROM monitoring_checkout_sessions
     ) s
     WHERE s.checkout_created_at <= ? AND s.checkout_created_at >= ?
       AND NOT EXISTS (SELECT 1 FROM offer_entitlements e WHERE e.owner_email = s.owner_email
         AND e.offer_key = s.offer_key AND e.status = 'active' AND e.revoked_at IS NULL)
       AND NOT EXISTS (SELECT 1 FROM lifecycle_emails_held l WHERE l.owner_email = s.owner_email
         AND l.kind = 'checkout-reminder:' || s.offer_key)
     ORDER BY s.checkout_created_at LIMIT 25`
  )
    .bind(...window)
    .all();
  return results;
}

/** @param {Env} env @param {Date} now */
async function dueWelcomes(env, now) {
  /** @type {D1Result<{ owner_email: string, offer_key: string }>} */
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT owner_email, offer_key FROM offer_entitlements
     WHERE offer_key IN (?, ?) AND status = 'active' AND revoked_at IS NULL
       AND provider IN ('dodo', 'shopify') AND created_at >= ?
       AND NOT EXISTS (SELECT 1 FROM lifecycle_emails_held l WHERE l.owner_email = offer_entitlements.owner_email
         AND l.kind = 'welcome:' || offer_entitlements.offer_key)
     ORDER BY created_at LIMIT 25`
  )
    .bind(
      OFFER_KEYS.MONITORING,
      OFFER_KEYS.AGENCY_WORKSPACE,
      new Date(now.getTime() - WELCOME_WITHIN_DAYS * 24 * HOUR).toISOString()
    )
    .all();
  return results;
}

/** @param {Env} env @param {Date} now */
async function dueSubscriptionEndings(env, now) {
  /** @type {D1Result<EntitlementEventRow>} */
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT id, owner_email, offer_key, event, from_status, to_status, detail_json, created_at, ${CHARGE_COLUMNS}
       FROM offer_entitlement_events
     WHERE ((event = 'subscription_inactive' AND (from_status = 'active' OR (from_status IN ('on_hold', 'frozen')
         AND to_status IN ('cancelled', 'expired')))) OR event = 'subscription_unchanged')
       AND offer_key IN (?, ?) AND created_at >= ?
       AND NOT EXISTS (SELECT 1 FROM lifecycle_emails_held l WHERE l.owner_email = offer_entitlement_events.owner_email
         AND l.kind IN ('payment-failed:' || offer_entitlement_events.id, 'cancelled:' || offer_entitlement_events.id,
           'paused:' || offer_entitlement_events.id))
     ORDER BY created_at LIMIT 50`
  )
    .bind(OFFER_KEYS.MONITORING, OFFER_KEYS.AGENCY_WORKSPACE, new Date(now.getTime() - 2 * 24 * HOUR).toISOString())
    .all();
  /** @type {(EntitlementEventRow & { kind: string, stillActive?: boolean, provider?: string })[]} */
  const rows = [];
  for (const row of results) {
    const state = lifecycleEventKind(row);
    if (state === "past_due") {
      const recent = await env.WAITLIST_DB.prepare(
        `SELECT 1 AS sent FROM lifecycle_emails_held WHERE owner_email = ? AND kind LIKE 'payment-failed:%' AND sent_at >= ? LIMIT 1`
      )
        .bind(row.owner_email, new Date(now.getTime() - 10 * 24 * HOUR).toISOString())
        .first();
      if (!recent) rows.push({ ...row, kind: "payment-failed", stillActive: true });
    } else if (state === "on_hold" || state === "failed")
      rows.push({ ...row, kind: "payment-failed", provider: parseJson(row.detail_json, {})?.provider });
    else if (state === "cancelled" || state === "expired") rows.push({ ...row, kind: "cancelled" });
    else if (state === "paused") rows.push({ ...row, kind: "paused" });
  }
  return rows;
}

/** @param {Env} env @param {string} ownerEmail @returns {Promise<string>} */
async function pauseResumeAt(env, ownerEmail) {
  /** @type {{ resume_at: string | null } | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT resume_at FROM retention_actions WHERE owner_email = ? AND offer = 'pause' AND outcome = 'saved'
      AND resolved_at IS NULL ORDER BY created_at DESC LIMIT 1`
  )
    .bind(ownerEmail)
    .first();
  return row?.resume_at || "";
}

/** @param {Env} env @param {Date} now */
async function dueDunningFollowUps(env, now) {
  const since = new Date(now.getTime() - 12 * 24 * HOUR).toISOString();
  /** @type {D1Result<EntitlementEventRow>} */
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT id, owner_email, offer_key, event, from_status, to_status, detail_json, created_at, ${CHARGE_COLUMNS}
       FROM offer_entitlement_events
      WHERE offer_key IN (?, ?) AND created_at >= ?
        AND owner_email IN (SELECT DISTINCT owner_email FROM offer_entitlement_events
          WHERE created_at >= ? AND event IN ('subscription_inactive', 'subscription_unchanged'))
        AND event IN ('subscription_active', 'subscription_inactive', 'subscription_unchanged')
      ORDER BY created_at LIMIT 500`
  )
    .bind(OFFER_KEYS.MONITORING, OFFER_KEYS.AGENCY_WORKSPACE, since, since)
    .all();
  /** @type {Map<string, EntitlementEventRow[]>} */
  const byOwner = new Map();
  for (const row of results) byOwner.set(row.owner_email, [...(byOwner.get(row.owner_email) || []), row]);
  const due = [];
  for (const [ownerEmail, events] of byOwner) {
    const { issue } = lifecycleStateFromEvents(events);
    const day = issue ? dunningFollowUpDay(issue.since, now) : 0;
    /** @type {Partial<EntitlementEventRow>} */
    const charge = [...events].reverse().find((row) => lifecycleEventKind(row)) || {};
    const priced = [...events].reverse().find((row) => lifecycleEventKind(row) && row.amount_minor) || charge;
    if (issue && day)
      due.push({
        amount_minor: priced.amount_minor,
        currency: priced.currency,
        created_at: charge.created_at,
        owner_email: ownerEmail,
        offer_key: issue.offerKey,
        issueId: issue.id,
        day,
        stillActive: issue.state === "past_due",
        provider: issue.provider
      });
  }
  return due.slice(0, 25);
}

/** @param {Env} env @param {Date} now */
async function dueRecoveries(env, now) {
  /** @type {D1Result<{ id: string, owner_email: string, offer_key: string, from_status: string, created_at: string, amount_minor: number | null, currency: string | null }>} */
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT id, owner_email, offer_key, from_status, created_at, ${CHARGE_COLUMNS} FROM offer_entitlement_events
      WHERE event = 'subscription_active' AND from_status IN ('on_hold', 'failed', 'paused')
        AND offer_key IN (?, ?) AND created_at >= ?
        AND NOT EXISTS (SELECT 1 FROM lifecycle_emails_held l WHERE l.owner_email = offer_entitlement_events.owner_email
          AND l.kind = 'recovered:' || offer_entitlement_events.id)
      ORDER BY created_at LIMIT 25`
  )
    .bind(OFFER_KEYS.MONITORING, OFFER_KEYS.AGENCY_WORKSPACE, new Date(now.getTime() - 2 * 24 * HOUR).toISOString())
    .all();
  return results;
}

/** @param {Env} env @param {Date} now */
async function duePauseEndings(env, now) {
  /** @type {D1Result<{ id: string, owner_email: string, offer_key: string, resume_at: string }>} */
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT id, owner_email, offer_key, resume_at FROM retention_actions
      WHERE offer = 'pause' AND outcome = 'saved' AND resolved_at IS NULL AND resume_at > ? AND resume_at <= ?
        AND NOT EXISTS (SELECT 1 FROM lifecycle_emails_held l WHERE l.owner_email = retention_actions.owner_email
          AND l.kind = 'pause-ending:' || retention_actions.id)
      ORDER BY resume_at LIMIT 25`
  )
    .bind(now.toISOString(), new Date(now.getTime() + 3 * 24 * HOUR).toISOString())
    .all();
  return results;
}

/** @param {Env} env @param {Date} now */
async function dueTrialEndings(env, now) {
  const { results = [] } =
    /** @type {{ results?: { id: string, owner_email: string, offer_key: string, product_id: string, subscription_id: string | null, trial_ends_at: string, provider: string }[] }} */ (
      await env.WAITLIST_DB.prepare(
        `SELECT id, owner_email, offer_key, product_id, subscription_id, trial_ends_at, provider FROM offer_entitlements
      WHERE offer_key IN (?, ?) AND status = 'active' AND revoked_at IS NULL AND trial_ends_at > ?
        AND trial_ends_at <= ? AND NOT EXISTS (SELECT 1 FROM lifecycle_emails_held l WHERE l.owner_email =
          offer_entitlements.owner_email AND (l.kind = 'trial-ending:' || offer_entitlements.id OR l.kind IN (SELECT
          'trial-ending:' || o.id FROM offer_entitlements o WHERE o.subscription_id = offer_entitlements.subscription_id)))
      ORDER BY trial_ends_at LIMIT 25`
      )
        .bind(
          OFFER_KEYS.MONITORING,
          OFFER_KEYS.AGENCY_WORKSPACE,
          now.toISOString(),
          new Date(now.getTime() + TRIAL_REMINDER_DAYS_BEFORE * 24 * HOUR).toISOString()
        )
        .all()
        .catch(() => ({ results: [] }))
    );
  const due = [];
  for (const row of results) {
    let live = null;
    if (row.provider !== "shopify" && dodoRetentionReady(env) && row.subscription_id) {
      try {
        live = await fetchDodoSubscription(env, row.subscription_id);
      } catch (error) {
        console.error(
          "Trial notice skipped: Dodo subscription lookup failed",
          /** @type {Error | undefined} */ (error)?.message
        );
        continue;
      }
      if (live.cancelAtPeriodEnd || live.status !== "active") continue;
    }
    due.push({
      ...row,
      interval: intervalForProduct(env, row.offer_key, row.product_id),
      amountMinor: live?.amountMinor || 0,
      currency: live?.currency || ""
    });
  }
  return due;
}

/** @param {Env} env @param {Date} now */
async function dueApiKeyExpiries(env, now) {
  const { results = [] } =
    /** @type {{ results?: { id: string, owner_email: string, label: string | null, expires_at: string }[] }} */ (
      await env.WAITLIST_DB.prepare(
        `SELECT id, owner_email, label, expires_at FROM api_tokens
      WHERE status = 'active' AND revoked_at IS NULL AND expires_at > ? AND expires_at <= ?
        AND NOT EXISTS (SELECT 1 FROM lifecycle_emails_held l WHERE l.owner_email = api_tokens.owner_email
          AND l.kind = 'api-key-expiring:' || api_tokens.id)
      ORDER BY expires_at LIMIT 50`
      )
        .bind(now.toISOString(), new Date(now.getTime() + 7 * 24 * HOUR).toISOString())
        .all()
        .catch(() => ({ results: [] }))
    );
  return results;
}

/** @param {Env} env @param {Date} now */
async function dueRenewalNotices(env, now) {
  if (!dodoRetentionReady(env)) return [];
  /** @type {D1Result<{ id: string, owner_email: string, offer_key: string, product_id: string, subscription_id: string, current_period_end: string | null, created_at: string }>} */
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT id, owner_email, offer_key, product_id, subscription_id, current_period_end, created_at
       FROM offer_entitlements
      WHERE offer_key IN (?, ?) AND status = 'active' AND revoked_at IS NULL AND provider = 'dodo'
        AND subscription_id IS NOT NULL AND subscription_id != ''
        AND NOT EXISTS (SELECT 1 FROM lifecycle_emails_held l WHERE l.owner_email = offer_entitlements.owner_email
          AND l.kind LIKE 'renewal-notice:' || offer_entitlements.id || ':%' AND l.sent_at >= ?)
        AND (current_period_end IS NULL OR current_period_end = '' OR current_period_end <= ?)
      ORDER BY current_period_end IS NULL OR current_period_end = '', current_period_end, created_at LIMIT 500`
  )
    .bind(
      OFFER_KEYS.MONITORING,
      OFFER_KEYS.AGENCY_WORKSPACE,
      new Date(now.getTime() - 40 * 24 * HOUR).toISOString(),
      new Date(now.getTime() + 40 * 24 * HOUR).toISOString()
    )
    .all();
  const due = [];
  for (const row of results) {
    const interval = intervalForProduct(env, row.offer_key, row.product_id);
    const key = renewalNoticeKey({ interval, periodEnd: row.current_period_end || "", createdAt: row.created_at, now });
    if (!key) continue;
    const kind = `renewal-notice:${row.id}:${key}`;
    const sent = await env.WAITLIST_DB.prepare(
      "SELECT 1 AS sent FROM lifecycle_emails_held WHERE owner_email = ? AND kind = ?"
    )
      .bind(row.owner_email, kind)
      .first();
    if (sent) continue;
    let live;
    try {
      live = await fetchDodoSubscription(env, row.subscription_id);
    } catch (error) {
      console.error(
        "Renewal notice skipped: Dodo subscription lookup failed",
        /** @type {Error | undefined} */ (error)?.message
      );
      continue;
    }
    if (live.cancelAtPeriodEnd || live.status !== "active") continue;
    due.push({
      ...row,
      kind,
      interval,
      renewsAt: live.nextBillingDate || row.current_period_end || "",
      amountMinor: live.amountMinor || 0,
      currency: live.currency || ""
    });
    if (due.length >= 25) break;
  }
  return due;
}

/** @param {string} alias */
const ACTIVE_PLAN_SQL = (alias) =>
  `EXISTS (SELECT 1 FROM offer_entitlements e WHERE e.owner_email = ${alias}.owner_email
     AND e.offer_key IN ('${OFFER_KEYS.MONITORING}', '${OFFER_KEYS.AGENCY_WORKSPACE}')
     AND e.status = 'active' AND e.revoked_at IS NULL)`;

/** @param {Env} env @param {Date} now */
async function dueProUpsells(env, now) {
  /** @type {D1Result<{ owner_email: string, target_host: string }>} */
  const { results = [] } = await env.WAITLIST_DB.prepare(
    "SELECT f.owner_email, MAX(f.target_host) AS target_host FROM fix_requests f " +
      `WHERE f.is_test = 0 AND f.delivered_at IS NOT NULL AND f.delivered_at >= ? AND ${MONEY_KEPT_SQL} ` +
      `AND NOT ${ACTIVE_PLAN_SQL("f")} ` +
      "AND NOT EXISTS (SELECT 1 FROM lifecycle_emails_held l WHERE l.owner_email = f.owner_email AND l.kind = 'pro-upsell') " +
      "GROUP BY f.owner_email ORDER BY MIN(f.delivered_at) LIMIT 25"
  )
    .bind(new Date(now.getTime() - 3 * 24 * HOUR).toISOString())
    .all();
  return results;
}

/** @param {Env} env @param {Date} now */
async function dueWinBacks(env, now) {
  /** @type {D1Result<{ owner_email: string, event: string, to_status: string, detail_json: string | null }>} */
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT x.owner_email, x.event, x.to_status, x.detail_json FROM offer_entitlement_events x
     WHERE x.event = 'subscription_inactive' AND x.from_status = 'active'
       AND x.created_at <= ? AND x.created_at >= ? AND NOT ${ACTIVE_PLAN_SQL("x")}
       AND NOT EXISTS (SELECT 1 FROM lifecycle_emails_held l WHERE l.owner_email = x.owner_email AND l.kind = 'win-back')
     ORDER BY x.created_at LIMIT 50`
  )
    .bind(
      new Date(now.getTime() - 30 * 24 * HOUR).toISOString(),
      new Date(now.getTime() - 33 * 24 * HOUR).toISOString()
    )
    .all();
  /** @type {Set<string>} */
  const owners = new Set();
  for (const row of results) {
    const state = lifecycleEventKind(row);
    if (state === "cancelled" || state === "expired") owners.add(row.owner_email);
  }
  /** @type {{ owner_email: string, reason: string }[]} */
  const due = [];
  for (const ownerEmail of [...owners].slice(0, 25)) {
    due.push({
      owner_email: ownerEmail,
      reason: /** @type {string} retention_actions.reason and cancel_feedback.reason are TEXT */ (
        await latestCancelReason(env, ownerEmail, new Date(now.getTime() - 120 * 24 * HOUR).toISOString())
      )
    });
  }
  return due;
}

/** @param {Env} env @param {string} ownerEmail @param {string} reason @param {Date} now @returns {Promise<WinBackOffer | null>} */
async function winBackDiscount(env, ownerEmail, reason, now) {
  const percent = winBackDiscountPercent(env);
  if (!percent || reason !== "price" || !dodoRetentionReady(env)) return null;
  try {
    const productIds = allPlanProductIds(env);
    const code = await createDodoPercentDiscount(env, {
      percent,
      name: "Win-back",
      productIds,
      ownerEmail,
      kind: "winback"
    });
    await recordRetentionAction(env, {
      ownerEmail,
      offerKey: OFFER_KEYS.MONITORING,
      subscriptionId: "",
      reason,
      offer: "winback_discount",
      outcome: "offered",
      discountCode: code,
      now: now.toISOString()
    });
    return { percent, expiresAt: new Date(now.getTime() + 60 * 24 * HOUR).toISOString() };
  } catch (error) {
    console.error("Win-back discount skipped", /** @type {Error | undefined} */ (error)?.message);
    return null;
  }
}

/** @param {Env} env @param {Date} now */
async function dueInactiveNudges(env, now) {
  const quiet = new Date(now.getTime() - 21 * 24 * HOUR).toISOString();
  /** @type {D1Result<{ owner_email: string, offer_key: string }>} */
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT e.owner_email, MIN(e.offer_key) AS offer_key FROM offer_entitlements e
     WHERE e.offer_key IN (?, ?) AND e.status = 'active' AND e.revoked_at IS NULL AND e.created_at <= ?
       AND NOT EXISTS (SELECT 1 FROM audit_reports r WHERE r.owner_email = e.owner_email AND r.created_at >= ?)
       AND NOT EXISTS (SELECT 1 FROM audit_jobs j WHERE j.owner_email = e.owner_email AND j.created_at >= ?)
       AND NOT EXISTS (SELECT 1 FROM lifecycle_emails_held l WHERE l.owner_email = e.owner_email AND l.kind = ?)
     GROUP BY e.owner_email ORDER BY e.owner_email LIMIT 25`
  )
    .bind(
      OFFER_KEYS.MONITORING,
      OFFER_KEYS.AGENCY_WORKSPACE,
      quiet,
      quiet,
      quiet,
      `inactive-nudge:${now.toISOString().slice(0, 7)}`
    )
    .all();
  return results;
}

/** @param {Env} env @param {Date} now @returns {Promise<{ owner_email: string }[]>} */
async function dueLaunchAnnouncements(env, now) {
  if (String(env.SEOFIXKIT_LAUNCH_EMAIL || "").toLowerCase() !== "true") return [];
  const launch = String(env.SEOFIXKIT_LAUNCH_DATE || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(launch) || now < new Date(`${launch}T14:00:00Z`)) return [];
  const room = Math.min(LAUNCH_BATCH, await bulkEmailRoom(env, now));
  if (room <= 0) return [];
  /** @type {D1Result<{ owner_email: string }>} */
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT email AS owner_email FROM waitlist_leads w
     WHERE w.created_at < ?
       AND NOT EXISTS (SELECT 1 FROM lifecycle_emails_held l WHERE l.owner_email = w.email AND l.kind = 'launch-announcement')
       AND NOT EXISTS (SELECT 1 FROM email_preferences p WHERE p.owner_email = w.email AND p.marketing_emails = 'off')
     ORDER BY w.created_at LIMIT ?`
  )
    .bind(`${launch}T00:00:00Z`, room)
    .all();
  return results;
}

/** @param {Env} env @param {Date} now */
async function dueSupportCsats(env, now) {
  /** @type {D1Result<{ id: string, email: string, csat_token: string }>} */
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT id, email, csat_token FROM support_messages
      WHERE status = 'closed' AND replied_at IS NOT NULL AND csat_token IS NOT NULL AND csat_answer IS NULL
        AND closed_at >= ?
        AND NOT EXISTS (SELECT 1 FROM lifecycle_emails_held l WHERE l.owner_email = support_messages.email
          AND l.kind = 'support-csat:' || support_messages.id)
      ORDER BY closed_at LIMIT 50`
  )
    .bind(new Date(now.getTime() - 3 * 24 * HOUR).toISOString())
    .all();
  return results;
}

/** @param {Env} env @param {Date} now */
async function dueRoadmapShipped(env, now) {
  /** @type {D1Result<{ owner_email: string, id: string, title: string, changelog_date: string | null }>} */
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT v.owner_email, i.id, i.title, i.changelog_date FROM roadmap_votes v
      JOIN roadmap_items i ON i.id = v.item_id
      WHERE i.status = 'shipped' AND i.shipped_at >= ?
        AND NOT EXISTS (SELECT 1 FROM lifecycle_emails_held l WHERE l.owner_email = v.owner_email
          AND l.kind = 'roadmap-shipped:' || i.id)
      ORDER BY i.shipped_at, v.owner_email LIMIT 200`
  )
    .bind(new Date(now.getTime() - 7 * 24 * HOUR).toISOString())
    .all();
  return results;
}

/** @param {Env} env @param {Date} now */
async function dueTeamFixes(env, now) {
  /** @type {D1Result<{ owner_email: string, assignee_email: string, report_id: string, issue_title: string | null, due_on: string, target_host: string | null, url: string | null, allowed_hosts: string | null }>} */
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT c.owner_email, c.assignee_email, c.report_id, c.issue_title, c.due_on, r.target_host, r.url,
      (SELECT group_concat(h.host, ' ') FROM team_member_hosts h WHERE h.owner_email = c.owner_email AND h.member_email
      = c.assignee_email) AS allowed_hosts FROM issue_collaboration c JOIN team_members m ON m.owner_email =
      c.owner_email AND m.member_email = c.assignee_email AND m.status = 'active' AND (m.revoked_at IS NULL OR
      m.revoked_at = '') LEFT JOIN audit_reports r ON r.id = c.report_id WHERE c.due_on IS NOT NULL AND c.due_on <> ''
      AND c.due_on <= ? AND c.due_on >= ? AND c.status NOT IN ('fixed', 'ignored')
      AND NOT EXISTS (SELECT 1 FROM lifecycle_emails_held l WHERE l.owner_email = c.assignee_email AND l.kind = ?)
      ORDER BY c.assignee_email, c.due_on LIMIT 1000`
  )
    .bind(utcDay(now, 2), utcDay(now, -30), `team-due:${utcDay(now)}`)
    .all();
  const zones = await workspaceSettingsFor(
    env,
    results.map((row) => row.owner_email)
  );
  /** @type {Map<string, { overdue: TeamDueFix[], today: TeamDueFix[], tomorrow: TeamDueFix[] }>} */
  const byMember = new Map();
  for (const row of results) {
    const allowed = String(row.allowed_hosts || "")
      .split(" ")
      .filter(Boolean);
    const host = String(row.target_host || "").replace(/^www\./, "");
    if (!canSeeHost(allowed, row.target_host || row.url)) continue;
    const state = dueState(row.due_on, zonedDay(now, zones.get(row.owner_email)?.timeZone || "UTC"));
    if (state === "later") continue;
    const bucket = state === "overdue" ? "overdue" : state === "today" ? "today" : "tomorrow";
    const entry = byMember.get(row.assignee_email) || { overdue: [], today: [], tomorrow: [] };
    entry[bucket].push({ title: row.issue_title || "Assigned fix", host, dueOn: row.due_on, reportId: row.report_id });
    byMember.set(row.assignee_email, entry);
  }
  return [...byMember].map(([memberEmail, groups]) => ({ memberEmail, ...groups })).slice(0, 200);
}

/** @description Runs every lifecycle email selector and sends what is due. Every selector and email is tried; if any
 * selector threw or any email failed or was put back for retry, it then throws so the scheduler's heartbeat records the
 * failure. `processed` counts the selectors run.
 * @param {Env} env
 * @param {{ now?: Date, appOrigin?: string }} [options]
 * @returns {Promise<{ sent: string[], processed: number, failed: number }>}
 */
async function sendLifecycleEmails(env, { now = new Date(), appOrigin = "https://seofixkit.com" } = {}) {
  /** @type {string[]} */
  const sent = [];
  if (!env.EMAIL || !emailSender(env)) return { sent, processed: 0, failed: 0 };
  /** @type {(() => Promise<DueEmail[]>)[]} */
  const jobs = [
    async () =>
      (await dueFixPackReminders(env, now)).map((row) => ({
        ownerEmail: row.owner_email,
        kind: `checkout-reminder:fix:${row.report_id}`,
        build: (unsubscribeUrl, t) =>
          buildCheckoutReminder({ appOrigin, host: row.target_host, reportId: row.report_id, unsubscribeUrl, t })
      })),
    async () =>
      (await duePlanReminders(env, now)).map((row) => ({
        ownerEmail: row.owner_email,
        kind: `checkout-reminder:${row.offer_key}`,
        build: (unsubscribeUrl, t) => buildCheckoutReminder({ appOrigin, offerKey: row.offer_key, unsubscribeUrl, t })
      })),
    async () =>
      (await dueWelcomes(env, now)).map((row) => ({
        ownerEmail: row.owner_email,
        kind: `welcome:${row.offer_key}`,
        marketing: false,
        build: (_unsubscribeUrl, t) =>
          buildWelcome({ appOrigin, offerKey: row.offer_key, aiTracking: configuredEngines(env).length > 0, t })
      })),
    async () =>
      (await dueSubscriptionEndings(env, now)).map((row) => ({
        ownerEmail: row.owner_email,
        kind: `${row.kind}:${row.id}`,
        marketing: false,
        build: async (_unsubscribeUrl, t) =>
          row.kind === "payment-failed"
            ? buildPaymentFailed({
                appOrigin,
                offerKey: row.offer_key,
                stillActive: Boolean(row.stillActive),
                shopify: row.provider === "shopify",
                amountMinor: Number(row.amount_minor) || 0,
                currency: row.currency || "",
                failedAt: row.created_at || "",
                t
              })
            : row.kind === "paused"
              ? buildPaused({
                  appOrigin,
                  offerKey: row.offer_key,
                  resumeAt: await pauseResumeAt(env, row.owner_email),
                  t
                })
              : buildCancelled({
                  appOrigin,
                  offerKey: row.offer_key,
                  eventId: row.id,
                  reasonKnown: Boolean(
                    await latestCancelReason(
                      env,
                      row.owner_email,
                      new Date(now.getTime() - 400 * 24 * HOUR).toISOString()
                    )
                  ),
                  t
                })
      })),
    async () =>
      (await dueDunningFollowUps(env, now)).map((row) => ({
        ownerEmail: row.owner_email,
        kind: `dunning-${row.day}:${row.issueId}`,
        marketing: false,
        build: (_unsubscribeUrl, t) =>
          buildPaymentFailed({
            appOrigin,
            offerKey: row.offer_key,
            stillActive: row.stillActive,
            followUpDay: row.day,
            shopify: row.provider === "shopify",
            amountMinor: Number(row.amount_minor) || 0,
            currency: row.currency || "",
            failedAt: row.created_at || "",
            t
          })
      })),
    async () =>
      (await dueRecoveries(env, now)).map((row) => ({
        ownerEmail: row.owner_email,
        kind: `recovered:${row.id}`,
        marketing: false,
        build: (_unsubscribeUrl, t) =>
          buildRecovered({
            appOrigin,
            offerKey: row.offer_key,
            resumed: row.from_status === "paused",
            amountMinor: Number(row.amount_minor) || 0,
            currency: row.currency || "",
            paidAt: row.created_at || "",
            t
          })
      })),
    async () =>
      (await duePauseEndings(env, now)).map((row) => ({
        ownerEmail: row.owner_email,
        kind: `pause-ending:${row.id}`,
        marketing: false,
        build: (_unsubscribeUrl, t) =>
          buildPauseEnding({ appOrigin, offerKey: row.offer_key, resumeAt: row.resume_at, t })
      })),
    async () =>
      (await dueTrialEndings(env, now)).map((row) => ({
        ownerEmail: row.owner_email,
        kind: `trial-ending:${row.id}`,
        marketing: false,
        build: (_unsubscribeUrl, t) =>
          buildTrialEnding({
            appOrigin,
            endsAt: row.trial_ends_at,
            amountMinor: row.amountMinor,
            currency: row.currency,
            interval: row.interval,
            plan: row.offer_key === OFFER_KEYS.AGENCY_WORKSPACE ? "Agency" : "Pro",
            shopify: row.provider === "shopify",
            t
          })
      })),
    async () =>
      (await dueApiKeyExpiries(env, now)).map((row) => ({
        ownerEmail: row.owner_email,
        kind: `api-key-expiring:${row.id}`,
        marketing: false,
        build: (_unsubscribeUrl, t) =>
          buildApiKeyExpiring({ appOrigin, label: row.label || "API key", expiresAt: row.expires_at, t })
      })),
    async () =>
      (await dueRenewalNotices(env, now)).map((row) => ({
        ownerEmail: row.owner_email,
        kind: row.kind,
        marketing: false,
        build: (_unsubscribeUrl, t) =>
          buildRenewalNotice({
            appOrigin,
            offerKey: row.offer_key,
            interval: row.interval,
            renewsAt: row.renewsAt,
            amountMinor: row.amountMinor,
            currency: row.currency,
            t
          })
      })),
    async () =>
      (await dueProUpsells(env, now)).map((row) => ({
        ownerEmail: row.owner_email,
        kind: "pro-upsell",
        build: (unsubscribeUrl, t) =>
          buildProUpsell({
            appOrigin,
            host: row.target_host,
            unsubscribeUrl,
            aiTracking: configuredEngines(env).length > 0,
            t
          })
      })),
    async () =>
      (await dueWinBacks(env, now)).map((row) => ({
        ownerEmail: row.owner_email,
        kind: "win-back",
        build: async (unsubscribeUrl, t) =>
          buildWinBack({
            appOrigin,
            unsubscribeUrl,
            reason: row.reason,
            discount: await winBackDiscount(env, row.owner_email, row.reason, now),
            t
          })
      })),
    async () =>
      (await dueInactiveNudges(env, now)).map((row) => ({
        ownerEmail: row.owner_email,
        kind: `inactive-nudge:${now.toISOString().slice(0, 7)}`,
        build: (unsubscribeUrl, t) => buildInactiveNudge({ appOrigin, offerKey: row.offer_key, unsubscribeUrl, t })
      })),
    async () => {
      return (await dueWeeklyTasks(env, now)).map((row) => ({
        ownerEmail: row.ownerEmail,
        kind: row.kind,
        build: (unsubscribeUrl, t) =>
          buildWeeklyTasks({
            appOrigin,
            host: row.host,
            reportId: row.reportId,
            tasks: row.tasks,
            progress: row.progress,
            outreach: row.outreach,
            unsubscribeUrl,
            t
          })
      }));
    },
    async () =>
      (await dueReferralRewards(env, now)).map((row) => ({
        ownerEmail: row.owner_email,
        kind: `referral-reward:${row.referred_email}`,
        marketing: false,
        build: (_unsubscribeUrl, t) => buildReferralReward({ appOrigin, t })
      })),
    async () =>
      (await dueSupportCsats(env, now)).map((row) => ({
        ownerEmail: row.email,
        kind: `support-csat:${row.id}`,
        marketing: false,
        build: (_unsubscribeUrl, t) => buildSupportCsat({ appOrigin, token: row.csat_token, t })
      })),
    async () =>
      (await dueRoadmapShipped(env, now)).map((row) => ({
        ownerEmail: row.owner_email,
        kind: `roadmap-shipped:${row.id}`,
        build: (unsubscribeUrl, t) =>
          buildRoadmapShipped({ appOrigin, title: row.title, changelogDate: row.changelog_date, unsubscribeUrl, t })
      })),
    async () =>
      (await dueDataAllowanceAlerts(env, now)).map((row) => ({
        ownerEmail: row.owner_email,
        kind: `data-allowance-${row.threshold}:${row.month}`,
        marketing: false,
        build: (_unsubscribeUrl, t) =>
          buildDataAllowanceAlert({
            appOrigin,
            threshold: row.threshold,
            spentUsd: row.allowance.spentUsd,
            totalUsd: row.allowance.totalUsd,
            t
          })
      })),
    async () =>
      (await dueTeamFixes(env, now)).map((row) => ({
        ownerEmail: row.memberEmail,
        kind: `team-due:${utcDay(now)}`,
        marketing: false,
        teamDue: true,
        build: (unsubscribeUrl, t) =>
          teamDueMessage(
            /** @type {Parameters<typeof teamDueMessage>[0]} team-emails.js infers never[] from its [] defaults */ ({
              ...row,
              appOrigin,
              unsubscribeUrl,
              t
            })
          )
      })),
    async () =>
      (await dueLaunchAnnouncements(env, now)).map((row) => ({
        ownerEmail: row.owner_email,
        kind: "launch-announcement",
        build: (unsubscribeUrl, t) =>
          buildLaunchAnnouncement({ appOrigin, launchDate: env.SEOFIXKIT_LAUNCH_DATE, now, unsubscribeUrl, t })
      }))
  ];
  const dictionaries = new Map();
  const report = deliveryReport("Lifecycle emails");
  await releaseExpiredEmailClaims(env.WAITLIST_DB, now);
  for (const [index, job] of jobs.entries()) {
    let emails;
    try {
      emails = await job();
    } catch (error) {
      report.jobFailed(`job ${index + 1}`, error);
      continue;
    }
    const settings = await workspaceSettingsFor(
      env,
      emails.map((email) => email.ownerEmail)
    );
    for (const email of emails) {
      const options = { ...email, now, appOrigin, settings: settings.get(email.ownerEmail), dictionaries };
      try {
        report.record(
          `${email.kind} ${email.ownerEmail}`,
          /** @type {{ status: import("./email-claims.js").DeliveryStatus, error?: string }} record ignores "waiting", as it ignores every status but sent, retry and failed */ (
            await claimAndSend(env, options)
          )
        );
      } catch (error) {
        report.jobFailed(email.kind, error);
      }
    }
  }
  report.throwIfFailed();
  return { sent: report.sent, processed: jobs.length, failed: 0 };
}

export {
  buildCancelScheduled,
  localizeEmail,
  buildCancelled,
  buildDiscountDecision,
  buildPaused,
  buildPauseEnding,
  buildRecovered,
  buildApiKeyExpiring,
  buildRenewalNotice,
  buildTrialEnding,
  claimAndSend,
  buildDataAllowanceAlert,
  buildInactiveNudge,
  buildReferralReward,
  buildProUpsell,
  buildWinBack,
  buildCheckoutReminder,
  buildLaunchAnnouncement,
  buildPaymentFailed,
  buildRoadmapShipped,
  buildSupportCsat,
  buildWeeklyTasks,
  buildWelcome,
  dueTeamFixes,
  isoWeekKey,
  sendLifecycleEmails,
  weeklyTasks
};
