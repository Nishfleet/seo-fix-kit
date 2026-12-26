import { cleanText } from "./text.js";

export const REPLY_KINDS = Object.freeze({
  yes: "Said yes",
  conditions: "Yes, with conditions",
  money: "Asks for money",
  not_now: "Not now",
  no: "Said no"
});

const NO_MONEY = /\b(?:don'?t|do not|never|won'?t|no)\s+(?:charge|charges|charging|paid|payment|fees?|pay)\b/i;
const MONEY =
  /(?:[$€£]\s?\d|\d\s?(?:usd|eur|gbp|dollars|euros|pounds)\b|\b(?:our|the|a)\s+(?:fee|rate|price)\b|\b(?:rates?|pricing|price list|invoice|paypal)\b|\bsponsored (?:post|article|link|content)\b|\bpaid (?:post|placement|link|article)\b|\b(?:there'?s|there is) a (?:small )?(?:fee|charge|cost)\b|\bcharge (?:for|a)\b)/i;
const NO =
  /\b(?:not interested|no,? thanks?|no thank you|not a (?:good )?fit|we (?:don'?t|do not) (?:accept|add|publish|take|link|do)|(?:please )?(?:remove me|stop emailing|unsubscribe)|we'?ll pass|going to pass|have to (?:decline|pass))\b/i;
const NOT_NOW =
  /\b(?:not (?:right )?now|later this|next (?:week|month|quarter|year)|in a few (?:weeks|months)|after the (?:holidays|new year)|get back to you|circle back|revisit|too busy|swamped|on hold|out of (?:the )?office)\b/i;
const CONDITIONS =
  /\b(?:as long as|provided (?:that|you)|on (?:the )?condition|only if|if you (?:can|could|would)|in (?:exchange|return)|we(?:'d| would) need|could you (?:also|first)|would you be able to|happy to .{0,40}\bif\b)/i;
const YES =
  /\b(?:sure|happy to|sounds good|go ahead|(?:i'?ve|we'?ve) (?:added|updated|linked)|added (?:it|the link|your)|it'?s (?:live|up)|send it (?:over|through)|send (?:me|us) the|yes)\b/i;

/** @param {string} text the reply, or the start of it
 * @returns {"" | keyof typeof REPLY_KINDS} what the reply says, or "" when it can't be told */
export function classifyReply(text = "") {
  const reply = String(text || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!reply) return "";
  if (MONEY.test(reply) && !NO_MONEY.test(reply)) return "money";
  if (NO.test(reply)) return "no";
  if (NOT_NOW.test(reply)) return "not_now";
  if (CONDITIONS.test(reply)) return "conditions";
  if (YES.test(reply)) return "yes";
  return "";
}

/** @param {string} kind what the reply said, from classifyReply
 * @param {{ firstName?: string, myPage?: string, myName?: string }} vars names and the page pitched
 * @returns {string} a short answer to edit before sending, or "" when no draft fits */
export function replyDraft(kind, { firstName = "", myPage = "", myName = "" } = {}) {
  const hi = `Hi ${cleanText(firstName, 40) || "there"},`;
  const sign = cleanText(myName, 60);
  const page = cleanText(myPage, 300) || "the page";
  /** @type {Record<string, string | undefined>} */
  const bodies = {
    yes: `Thank you! The page is ${page}. If anything on it is unclear or out of date for your readers, tell me and I'll fix it.`,
    conditions:
      "Thanks for coming back to me. Could you tell me exactly what you need from our side? We're glad to help with facts, data or a correction for your page, but we don't swap or pay for links.",
    money:
      "Thanks for the quick answer. We don't pay for links, so I'll leave it there. The page stays up if it's ever useful to your readers.",
    not_now: "No problem at all. When would be a better time? I'll note the date and won't write again before then.",
    no: "Thanks for letting me know, and for taking the time to read it."
  };
  const body = bodies[kind];
  return body ? [hi, "", body, ...(sign ? ["", sign] : [])].join("\n") : "";
}

/** @description Why each kind of reply gets the answer it does, shown next to the draft. */
export const REPLY_NOTES = Object.freeze({
  money:
    "Google's spam policies count buying links, and links exchanged for money, as link spam unless they're marked rel=\"sponsored\".",
  conditions:
    "Google's spam policies count excessive link exchanges (\"link to me and I'll link to you\") as link spam, so offer help, not a link back."
});

/** @param {string} snippet the start of the reply
 * @returns {string} the reply start, trimmed for storage */
export function replySnippet(snippet = "") {
  return cleanText(String(snippet || ""), 280);
}
