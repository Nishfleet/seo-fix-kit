export const POST_ACTIONS = Object.freeze({
  LEARN_MORE: "Learn more",
  BOOK: "Book",
  ORDER: "Order online",
  SHOP: "Buy",
  SIGN_UP: "Sign up",
  CALL: "Call now"
});
export const POST_SUMMARY_MAX = 1500;
const MAX_AHEAD_MS = 365 * 86_400_000;
const PAST_SLACK_MS = 5 * 60_000;
const PHONE_LIKE = /(\+?\d[\d\s().-]{7,}\d)/;

function httpsUrl(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  try {
    const url = new URL(text);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

export function cleanPostInput(input = {}, now = Date.now()) {
  const summary = String(input.summary || "")
    .replace(/\r\n/g, "\n")
    .trim();
  if (!summary) return { error: "Write the post first." };
  if (summary.length > POST_SUMMARY_MAX) return { error: `Keep the post to ${POST_SUMMARY_MAX} characters.` };
  if (PHONE_LIKE.test(summary)) {
    return { error: "Google rejects posts with a phone number in the text. Use the Call now button instead." };
  }
  const action = String(input.action || "").toUpperCase();
  if (action && !POST_ACTIONS[action]) return { error: "Pick one of the listed buttons." };
  const actionUrl = httpsUrl(input.actionUrl);
  if (actionUrl === null) return { error: "The button link must be a full https:// address." };
  if (action && action !== "CALL" && !actionUrl) return { error: "Add the page the button should open." };
  const imageUrl = httpsUrl(input.imageUrl);
  if (imageUrl === null) return { error: "The photo must be a full https:// address." };
  let publishAt = "";
  if (input.publishAt) {
    const time = Date.parse(String(input.publishAt));
    if (!Number.isFinite(time)) return { error: "Pick a valid date and time." };
    if (time < now - PAST_SLACK_MS) return { error: "Pick a time in the future." };
    if (time > now + MAX_AHEAD_MS) return { error: "Schedule posts at most a year ahead." };
    publishAt = new Date(time).toISOString();
  }
  return {
    post: {
      summary,
      action: action || "",
      actionUrl: action === "CALL" ? "" : actionUrl || "",
      imageUrl: imageUrl || "",
      publishAt
    }
  };
}

export function localPostBody(post, languageCode = "en") {
  return {
    languageCode,
    topicType: "STANDARD",
    summary: post.summary,
    ...(post.action
      ? {
          callToAction: {
            actionType: post.action,
            ...(post.action === "CALL" ? {} : { url: post.actionUrl })
          }
        }
      : {}),
    ...(post.imageUrl ? { media: [{ mediaFormat: "PHOTO", sourceUrl: post.imageUrl }] } : {})
  };
}
