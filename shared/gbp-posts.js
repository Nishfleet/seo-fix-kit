/** @typedef {`${string}.`} PostError @description A sentence shown to the customer. Never empty, so a truthy check on
 * `error` tells an error result from a good one. */
/** @typedef {{ type: string, title?: string, startAt?: string, endAt?: string, couponCode?: string, redeemUrl?: string, terms?: string }} PostTopic */
/** @typedef {{ summary: string, action: string, actionUrl: string, imageUrl: string, publishAt: string, topic: PostTopic, repeat: string, repeatUntil: string }} CleanPost */
/** @typedef {{ summary?: string, action?: string, actionUrl?: string, imageUrl?: string, topic?: PostTopic | null }} PostBodyInput */

/** @type {Readonly<Record<string, string>>} */
export const POST_ACTIONS = Object.freeze({
  LEARN_MORE: "Learn more",
  BOOK: "Book",
  ORDER: "Order online",
  SHOP: "Buy",
  SIGN_UP: "Sign up",
  CALL: "Call now"
});
/** @type {Readonly<Record<string, string>>} */
export const POST_TYPES = Object.freeze({ STANDARD: "Update", OFFER: "Offer", EVENT: "Event" });
export const POST_REPEATS = Object.freeze({ "": "Doesn't repeat", weekly: "Every week", monthly: "Every month" });
export const POST_SUMMARY_MAX = 1500;
const TITLE_MAX = 58;
const COUPON_MAX = 58;
const TERMS_MAX = 5000;
const LOCAL_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;
const MAX_AHEAD_MS = 365 * 86_400_000;
const PAST_SLACK_MS = 5 * 60_000;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const PHONE_LIKE = /(\+?\d[\d\s().-]{7,}\d)/;

/** @param {unknown} value @returns {string | null} "" when empty, null when not a usable https address */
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

/** @param {Record<string, unknown>} input @param {number} now @param {string} publishAt
 * @returns {{ error: PostError, topic?: undefined } | { topic: PostTopic, error?: undefined }} */
function cleanTopic(input, now, publishAt) {
  const type = String(input.type || "STANDARD").toUpperCase();
  if (!POST_TYPES[type]) return { error: "Pick update, offer or event." };
  if (type === "STANDARD") return { topic: { type } };
  const title = String(input.title || "").trim();
  if (!title) return { error: `Give the ${type === "OFFER" ? "offer" : "event"} a title.` };
  if (title.length > TITLE_MAX) return { error: `Keep the title to ${TITLE_MAX} characters.` };
  const start = String(input.startAt || "");
  const end = String(input.endAt || "");
  if (!LOCAL_TIME.test(start) || !LOCAL_TIME.test(end)) return { error: "Pick a start and an end." };
  if (end <= start) return { error: "The end must be after the start." };
  const endTime = Date.parse(`${end}:00Z`);
  const after = Math.max(now, publishAt ? Date.parse(publishAt) : 0);
  if (endTime < after - 86_400_000) return { error: "The end must be after the post goes live." };
  /** @type {PostTopic} */
  const topic = { type, title, startAt: start, endAt: end };
  if (type === "OFFER") {
    const couponCode = String(input.couponCode || "").trim();
    if (couponCode.length > COUPON_MAX) return { error: `Keep the code to ${COUPON_MAX} characters.` };
    const redeemUrl = httpsUrl(input.redeemUrl);
    if (redeemUrl === null) return { error: "The redeem link must be a full https:// address." };
    const terms = String(input.terms || "").trim();
    if (terms.length > TERMS_MAX) return { error: `Keep the terms to ${TERMS_MAX} characters.` };
    Object.assign(topic, { couponCode, redeemUrl: redeemUrl || "", terms });
  }
  return { topic };
}

/** @param {Record<string, unknown>} [input] @param {number} [now]
 * @returns {{ error: PostError, post?: undefined } | { post: CleanPost, error?: undefined }} */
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
  const topic = cleanTopic(input, now, publishAt);
  if (topic.error) return { error: topic.error };
  const repeat = String(input.repeat || "").toLowerCase();
  if (!Object.hasOwn(POST_REPEATS, repeat)) return { error: "Pick weekly, monthly or no repeat." };
  const repeatUntil = repeat ? String(input.repeatUntil || "") : "";
  if (repeatUntil) {
    if (!DAY.test(repeatUntil) || !Number.isFinite(Date.parse(`${repeatUntil}T23:59:59Z`)))
      return { error: "Pick a valid end date for the repeats." };
    const first = publishAt ? Date.parse(publishAt) : now;
    if (Date.parse(`${repeatUntil}T23:59:59Z`) < first) return { error: "The repeats must end after the first post." };
    if (Date.parse(`${repeatUntil}T00:00:00Z`) > now + MAX_AHEAD_MS) return { error: "End the repeats within a year." };
  }
  const offer = topic.topic.type === "OFFER";
  return {
    post: {
      summary,
      action: offer ? "" : action || "",
      actionUrl: offer || action === "CALL" ? "" : actionUrl || "",
      imageUrl: imageUrl || "",
      publishAt,
      topic: topic.topic,
      repeat,
      repeatUntil
    }
  };
}

/** @param {unknown} text @description Topic times passed LOCAL_TIME when the post was cleaned, and shifting a
 * repeat keeps that form, so the match is never null. */
function dateTime(text) {
  const [, year, month, day, hours, minutes] = /** @type {RegExpMatchArray} */ (String(text).match(LOCAL_TIME)).map(
    Number
  );
  return { date: { year, month, day }, time: { hours, minutes } };
}

/** @param {PostBodyInput} post @param {string} [languageCode] */
export function localPostBody(post, languageCode = "en") {
  /** @type {PostTopic} */
  const topic = post.topic?.type ? post.topic : { type: "STANDARD" };
  const schedule = () => {
    const start = dateTime(topic.startAt);
    const end = dateTime(topic.endAt);
    return { startDate: start.date, startTime: start.time, endDate: end.date, endTime: end.time };
  };
  return {
    languageCode,
    topicType: topic.type,
    ...(topic.type === "STANDARD" ? {} : { event: { title: topic.title, schedule: schedule() } }),
    ...(topic.type === "OFFER"
      ? {
          offer: {
            ...(topic.couponCode ? { couponCode: topic.couponCode } : {}),
            ...(topic.redeemUrl ? { redeemOnlineUrl: topic.redeemUrl } : {}),
            ...(topic.terms ? { termsConditions: topic.terms } : {})
          }
        }
      : {}),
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

/** @param {number} time */
function addMonth(time) {
  const date = new Date(time);
  const day = date.getUTCDate();
  const next = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1, date.getUTCHours(), date.getUTCMinutes())
  );
  const last = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  next.setUTCDate(Math.min(day, last));
  return next.getTime();
}

/** @param {string | undefined} text @param {number} ms */
function shiftLocal(text, ms) {
  if (!LOCAL_TIME.test(String(text || ""))) return text;
  return new Date(Date.parse(`${text}:00Z`) + ms).toISOString().slice(0, 16);
}

/** @param {{ repeat?: string, repeatUntil?: string, publishAt?: string, topic?: PostTopic | null }} [post]
 * @param {number} [now] */
export function nextRepeat({ repeat = "", repeatUntil = "", publishAt = "", topic = null } = {}, now = Date.now()) {
  if (!repeat || !Object.hasOwn(POST_REPEATS, repeat) || !publishAt) return null;
  const from = Date.parse(publishAt);
  if (!Number.isFinite(from)) return null;
  /** @param {number} time */
  const step = (time) => (repeat === "weekly" ? time + 7 * 86_400_000 : addMonth(time));
  let next = step(from);
  while (next <= now) next = step(next);
  const end = repeatUntil ? Date.parse(`${repeatUntil}T23:59:59Z`) : Infinity;
  if (Number.isNaN(end) || next > end) return null;
  const shift = next - from;
  const moved =
    topic?.type && topic.type !== "STANDARD"
      ? { ...topic, startAt: shiftLocal(topic.startAt, shift), endAt: shiftLocal(topic.endAt, shift) }
      : topic;
  return { publishAt: new Date(next).toISOString(), topic: moved };
}
