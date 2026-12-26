import {
  emailButton,
  emailEyebrow,
  emailFootnote,
  emailHeading,
  emailList,
  emailText
} from "../../shared/email-layout.js";
import { REPORT_GRANT_RERUN_DAYS } from "./paid-features.js";
import { dictionaryFor, localizeEmail, recipientLanguage, same } from "./email-language.js";
import { emailSender, sendWorkerEmailWithRetry } from "./email.js";

/** @param {{ host: string, reportUrl: string, t?: (text: string) => string }} options */
export function reportUnlockedMessage({ host, reportUrl, t = same }) {
  const subject = t(`Your report for ${host} is unlocked`);
  const lead = t(`We unlocked your report for ${host} at no charge. Every fix in it is yours to use.`);
  const steps = [
    t("Open the report and connect WordPress from the fixes panel."),
    t("Preview the fixes, pick the ones you want and apply them."),
    t("Run Check again to see the score change, then share the before and after with your client.")
  ];
  const label = t("Open the report");
  const why = t(
    `Checks of ${host} from this account in the next ${REPORT_GRANT_RERUN_DAYS} days are unlocked too. You get this email once, when the report is unlocked.`
  );
  const html = [
    emailEyebrow(t("Unlocked")),
    emailHeading(subject),
    emailText(lead),
    emailList(steps, { numbered: true }),
    emailButton(reportUrl, label, t),
    emailFootnote(why)
  ].join("");
  const text = [
    subject,
    "",
    lead,
    "",
    ...steps.map((step, index) => `${index + 1}. ${step}`),
    "",
    `${label}: ${reportUrl}`,
    "",
    why
  ].join("\n");
  return { subject, html, text, preheader: lead, tag: "report-unlocked" };
}

/** @param {Env} env
 * @param {{ to: string, host: string, reportUrl: string }} options
 * @returns {Promise<{ sent: boolean, error: string }>}
 */
export async function sendReportUnlockedEmail(env, { to, host, reportUrl }) {
  if (!env.EMAIL || !emailSender(env)) return { sent: false, error: "Email isn't set up." };
  try {
    const language = await recipientLanguage(env, to, to).catch(() => "en");
    /** @param {import("./email-language.js").Translator} t */
    const build = (t) => reportUnlockedMessage({ host, reportUrl, t });
    const message = await localizeEmail(build, await dictionaryFor(env, language), language);
    await sendWorkerEmailWithRetry(env, { to, ...message });
    return { sent: true, error: "" };
  } catch (error) {
    return { sent: false, error: String(error instanceof Error ? error.message : error).slice(0, 300) };
  }
}
