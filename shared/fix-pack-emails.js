import {
  emailButton,
  emailDetails,
  emailEyebrow,
  emailFootnote,
  emailHeading,
  emailLink,
  emailText
} from "./email-layout.js";
import { normalizeFixRequestStatus } from "./fulfillment.js";
import { FIX_PACK_RERUN_SENTENCE, OFFER_KEYS } from "./offers.js";
import { hostname } from "./url.js";

const FIX_PACK_SCOPE = `This covers one guided repair pass on the problems in this report. ${FIX_PACK_RERUN_SENTENCE} We don't promise rankings.`;

/** @param {string} text */
const same = (text) => text;

/** @typedef {{ report_id: string, [key: string]: any }} FixRequestRow */
/** @param {{ appOrigin: string, fixRequest: FixRequestRow, report?: any, payment?: any, offerKey?: string,
 *   recipientType?: string, t?: (text: string) => string }} input */
export function buildPaymentNotificationEmail({
  appOrigin,
  fixRequest,
  report,
  payment,
  offerKey,
  recipientType,
  t = same
}) {
  const offer = paymentNotificationOffer(offerKey);
  const reportUrl = `${appOrigin}/beta/reports/${encodeURIComponent(fixRequest.report_id)}`;
  const target = fixRequest.target_host || hostname(fixRequest.target_url) || "site";
  const subject = t(
    recipientType === "admin" ? `Paid: ${offer.name} for ${target}` : `Payment received: ${offer.name} for ${target}`
  );
  const amount = payment?.amount && payment?.currency ? formatMoneyMinorUnits(payment.currency, payment.amount) : "";
  const paidOn = fixRequest.paid_at
    ? formatEmailDate(fixRequest.paid_at, /** @type {{ locale?: string }} */ (t).locale)
    : "";
  const intro = t(recipientType === "admin" ? offer.adminIntro : offer.ownerIntro);
  const next = t(offer.next);
  const scope = t(offer.scope);
  const stays = t("Your report stays in your workspace. It does not expire.");
  const text = [
    [intro],
    [
      t(`Site: ${fixRequest.target_url}`),
      t(`Report: ${reportUrl}`),
      amount ? t(`Amount: ${amount}`) : "",
      paidOn ? t(`Date: ${paidOn}`) : "",
      payment?.paymentId ? t(`Payment ID: ${payment.paymentId}`) : ""
    ],
    [next],
    [stays],
    [scope]
  ]
    .map((block) => block.filter(Boolean).join("\n"))
    .filter(Boolean)
    .join("\n\n");

  const html = [
    emailEyebrow(t(recipientType === "admin" ? "New payment" : "Payment received")),
    emailHeading(intro),
    emailDetails([
      [t("Site"), target],
      [t("Amount"), amount],
      [t("Date"), paidOn],
      [t("Payment ID"), payment?.paymentId || ""]
    ]),
    emailText(next, { size: 14 }),
    emailText(stays, { size: 14 }),
    emailButton(reportUrl, t("Open report"), t),
    emailFootnote(scope)
  ].join("");

  return {
    subject,
    text,
    html,
    preheader: amount
      ? t(paidOn ? `${amount} paid on ${paidOn} for ${target}.` : `${amount} paid for ${target}.`)
      : `${intro} ${t(`Site: ${target}`)}.`,
    reportUrl,
    reportTitle: report?.title || target
  };
}

/** @param {string | undefined} offerKey */
function paymentNotificationOffer(offerKey) {
  if (offerKey === OFFER_KEYS.REPAIR_SPRINT) {
    return {
      name: "Repair Sprint",
      adminIntro: "Repair Sprint payment received.",
      ownerIntro: "We received your Repair Sprint payment.",
      next: "Next: we start the repair and email you when work begins.",
      scope:
        "This covers carrying out the repairs you approved for this report, with delivery proof for each one. We don't promise rankings."
    };
  }
  return {
    name: "Fix Pack",
    adminIntro: "Fix Pack payment received.",
    ownerIntro: "We received your Fix Pack payment.",
    next: "Next: we start your repair pass and email you when work begins, then again with the before-and-after when it's delivered.",
    scope: FIX_PACK_SCOPE
  };
}

/** @param {{ appOrigin: string, fixRequest: FixRequestRow, report?: any, recipientType?: string, status: string,
 *   beforeAfter?: any, t?: (text: string) => string }} input */
export function buildStatusNotificationEmail({
  appOrigin,
  fixRequest,
  report,
  recipientType,
  status,
  beforeAfter = null,
  t = same
}) {
  const normalizedStatus = normalizeFixRequestStatus(status, fixRequest.status || "new");
  const reportUrl = `${appOrigin}/beta/reports/${encodeURIComponent(fixRequest.report_id)}`;
  const deliveryUrl = fixRequest.delivery_url || "";
  const finalReportUrl = fixRequest.final_report_id
    ? `${appOrigin}/beta/reports/${encodeURIComponent(fixRequest.final_report_id)}`
    : "";
  const target = fixRequest.target_host || hostname(fixRequest.target_url) || "site";
  const customerNote = String(fixRequest.customer_note || "")
    .replace(/\s+/g, " ")
    .trim();
  const subject = t(
    normalizedStatus === "delivered"
      ? recipientType === "admin"
        ? `Fix Pack marked delivered: ${target}`
        : `Fix Pack delivered: ${target}`
      : recipientType === "admin"
        ? `Fix Pack marked in progress: ${target}`
        : `Fix Pack started: ${target}`
  );
  const intro = t(
    normalizedStatus === "delivered"
      ? recipientType === "admin"
        ? "Fix Pack marked delivered."
        : "Your Fix Pack is done."
      : recipientType === "admin"
        ? "Fix Pack marked in progress."
        : "We've started work on your Fix Pack."
  );
  const locale = /** @type {{ locale?: string }} */ (t).locale;
  const delivered = normalizedStatus === "delivered";
  const dueOn = fixRequest.due_at && !delivered ? formatEmailDate(fixRequest.due_at, locale) : "";
  const nextUpdate = fixRequest.next_update_at && !delivered ? formatEmailDate(fixRequest.next_update_at, locale) : "";
  const nextOn = nextUpdate === dueOn ? "" : nextUpdate;
  const timeline = [dueOn ? t(`Expected by: ${dueOn}`) : "", nextOn ? t(`Next update by: ${nextOn}`) : ""].filter(
    Boolean
  );
  const proofRows = beforeAfterRows(beforeAfter, t);
  const proof = proofRows.map(([label, value]) => `${label}: ${value.replace(" → ", " -> ")}`);
  const stays = t("Your reports stay in your workspace. They do not expire.");
  const scope = t(FIX_PACK_SCOPE);
  const text = [
    [intro],
    [
      t(`Site: ${fixRequest.target_url}`),
      t(`Original report: ${reportUrl}`),
      deliveryUrl ? t(`Delivery: ${deliveryUrl}`) : "",
      finalReportUrl ? t(`Final rerun: ${finalReportUrl}`) : "",
      customerNote ? `${t("Note")}: ${customerNote}` : "",
      ...timeline,
      ...proof
    ],
    [stays],
    [scope]
  ]
    .map((block) => block.filter(Boolean).join("\n"))
    .filter(Boolean)
    .join("\n\n");

  const openReport = t("Open report");
  const openDelivery = t("Open delivery notes");
  const openRerun = t("Open final rerun");
  const primary = deliveryUrl
    ? { href: deliveryUrl, label: openDelivery }
    : finalReportUrl
      ? { href: finalReportUrl, label: openRerun }
      : { href: reportUrl, label: openReport };
  const html = [
    emailEyebrow(t(delivered ? "Delivered" : "In progress")),
    emailHeading(intro),
    emailDetails([
      [t("Site"), target],
      [t("Original report"), emailLink(reportUrl, openReport), { html: true }],
      finalReportUrl && deliveryUrl ? [t("Final rerun"), emailLink(finalReportUrl, openRerun), { html: true }] : null,
      [t("Note"), customerNote],
      [t("Expected by"), dueOn],
      [t("Next update by"), nextOn],
      ...proofRows
    ]),
    emailText(stays, { size: 14 }),
    emailButton(primary.href, primary.label, t),
    emailFootnote(scope)
  ].join("");

  return {
    subject,
    text,
    html,
    preheader: `${intro} ${t(`Site: ${target}`)}.`,
    reportUrl,
    reportTitle: report?.title || target
  };
}

/** @param {unknown} value @param {string} [locale] */
export function formatEmailDate(value, locale = "en-GB") {
  const date = new Date(/** @type {string | number | Date} */ (value));
  if (Number.isNaN(date.getTime())) return String(value || "");
  const tag = locale || "en-GB";
  const options = /** @type {const} */ ({
    day: "numeric",
    month: /^en\b/i.test(tag) ? "short" : "long",
    year: "numeric",
    timeZone: "UTC"
  });
  try {
    return date.toLocaleDateString(tag, options);
  } catch {
    return date.toLocaleDateString("en-GB", options);
  }
}

/** @param {any} summary
 * @param {(text: string) => string} [t]
 * @returns {Array<[string, string]>}
 */
function beforeAfterRows(summary, t = same) {
  if (!summary || typeof summary !== "object") return [];
  /** @type {Array<[string, string]>} */
  const rows = [];
  if (Number.isFinite(Number(summary.beforeScore)) && Number.isFinite(Number(summary.afterScore))) {
    const delta = Number(summary.afterScore) - Number(summary.beforeScore);
    rows.push([t("Score"), `${summary.beforeScore} → ${summary.afterScore} (${delta >= 0 ? "+" : ""}${delta})`]);
  }
  if (Number.isFinite(Number(summary.beforeFindings)) && Number.isFinite(Number(summary.afterFindings))) {
    const fixed = Number(summary.beforeFindings) - Number(summary.afterFindings);
    const change = fixed >= 0 ? ` (${t(`${fixed} fewer`)})` : "";
    rows.push([t("Problems"), `${summary.beforeFindings} → ${summary.afterFindings}${change}`]);
  }
  return rows;
}

/** @param {unknown} currency @param {unknown} amount */
function formatMoneyMinorUnits(currency, amount) {
  const code = String(currency || "").toUpperCase();
  const value = Number(amount || 0);
  if (!code || !Number.isFinite(value)) return "";
  const zeroDecimalCurrencies = new Set([
    "BIF",
    "CLP",
    "DJF",
    "GNF",
    "JPY",
    "KMF",
    "KRW",
    "MGA",
    "PYG",
    "RWF",
    "UGX",
    "VND",
    "VUV",
    "XAF",
    "XOF",
    "XPF"
  ]);
  const threeDecimalCurrencies = new Set(["BHD", "JOD", "KWD", "OMR", "TND"]);
  const divisor = zeroDecimalCurrencies.has(code) ? 1 : threeDecimalCurrencies.has(code) ? 1000 : 100;
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: code }).format(value / divisor);
  } catch {
    return `${code} ${(value / divisor).toFixed(String(divisor).length - 1)}`;
  }
}
