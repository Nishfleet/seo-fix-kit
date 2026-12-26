import { emailButton, emailEyebrow, emailFootnote, emailHeading, emailText } from "../../shared/email-layout.js";
import { same } from "./email-language.js";

export const FEEDBACK_ASK_KIND = "feedback-ask";

/** @param {{ appOrigin: string, host: string, firstScore: number | string, latestScore: number | string, token: string, unsubscribeUrl: string, t?: import("./email-language.js").Translator }} input */
export function buildFeedbackAsk({ appOrigin, host, firstScore, latestScore, token, unsubscribeUrl, t = same }) {
  const subject = t(`${host} went from ${firstScore} to ${latestScore}. How did it go?`);
  const href = `${appOrigin}/feedback/${token}`;
  const paragraphs = [
    t("Your fixes are showing up in the score. Nice work."),
    t(
      "I'm the founder, and I read every answer. Two questions, about a minute: would you recommend SEO Fix Kit, and what changed for you? If you're happy for me to quote you, there's a box for that. Nothing is published without it."
    )
  ];
  const cta = t("Answer two questions");
  const why = t("You get this once. Or just reply to this email.");
  const stop = t("Stop these emails");
  const html = [
    emailEyebrow(t("Quick question")),
    emailHeading(subject),
    ...paragraphs.map((text) => emailText(text)),
    emailButton(href, cta, t),
    emailFootnote(why, { unsubscribeUrl, unsubscribeLabel: stop })
  ].join("");
  const text = [
    subject,
    "",
    paragraphs[0],
    "",
    paragraphs[1],
    "",
    `${cta}: ${href}`,
    "",
    why,
    `${stop}: ${unsubscribeUrl}`
  ].join("\n");
  return {
    subject,
    html,
    text,
    preheader: t("Two questions, about a minute."),
    tag: FEEDBACK_ASK_KIND
  };
}
