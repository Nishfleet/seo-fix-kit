import { registrableDomain } from "../../shared/link-graph.js";
import { vendorCallBilled } from "../../shared/spend-budget.js";
import { cleanText } from "../../shared/text.js";
import { safeFetch } from "../../shared/url-safety.js";
import {
  VIDEO_FACTS_SCHEMA,
  VIDEO_FACTS_WINDOW_SECONDS,
  cleanVideoFacts,
  parseYouTubeUrl,
  videoFactsPrompt
} from "../../shared/video-facts.js";
import { meteredAiFetch, monthlyAllowance, paidPlanKey, recordSpend } from "./spend-budget.js";
import { parseJson } from "./text.js";

/** @description Held from the plan's allowance per video: 20 minutes at low resolution is about 120k input tokens. */
export const VIDEO_FACTS_COST_USD = 0.03;
const DEFAULT_MODEL = "gemini-3.5-flash-lite";

export class VideoFactsError extends Error {
  /** @param {string} message @param {number} status @param {string} code */
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** @param {import("../env").Env | Record<string, any>} env
 * @returns {boolean} on only when VIDEO_FACTS_ENABLED is "true" and the Gemini key is set */
export function videoFactsOn(env) {
  return String(env?.VIDEO_FACTS_ENABLED || "").toLowerCase() === "true" && Boolean(env?.AI_VISIBILITY_GEMINI_API_KEY);
}

/** @description Reads up to the first 20 minutes of a public YouTube video with Gemini's YouTube-link input and
 * returns the facts said in it, each with its timestamp and a link to that moment. Nothing is sent to anyone.
 * @param {Record<string, any>} env
 * @param {{ ownerEmail: string, accessMode?: string, report: any, videoUrl: string, prospect?: string }} input
 * @param {{ fetcher?: typeof fetch, now?: number }} [options] */
export async function videoFactsFor(
  env,
  { ownerEmail, accessMode = "", report, videoUrl, prospect = "" },
  { fetcher = safeFetch, now = Date.now() } = {}
) {
  if (!videoFactsOn(env))
    throw new VideoFactsError("Facts from YouTube videos aren't switched on yet.", 503, "VIDEO_FACTS_OFF");
  const video = parseYouTubeUrl(videoUrl);
  if (!video)
    throw new VideoFactsError(
      "Paste a link to a public YouTube video, like youtube.com/watch?v=…",
      400,
      "BAD_VIDEO_URL"
    );
  const plan = await paidPlanKey(env, ownerEmail, accessMode, { reportId: report?.id });
  if (!plan)
    throw new VideoFactsError(
      "Facts from videos come with the Fix Pack and the Pro and Agency Workspace plans.",
      402,
      "PAID_FEATURE_LOCKED"
    );
  const allowance = await monthlyAllowance(env, ownerEmail, plan, now);
  if (!(await allowance.take(VIDEO_FACTS_COST_USD)))
    throw new VideoFactsError(
      "This month's AI and data allowance for your plan is used up. It resets on the 1st.",
      429,
      "ALLOWANCE_USED"
    );
  const model = cleanText(env.VIDEO_FACTS_GEMINI_MODEL || "", 80) || DEFAULT_MODEL;
  let response;
  let payload = null;
  try {
    response = await meteredAiFetch(env, "video-facts", fetcher, { charged: true })(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": env.AI_VISIBILITY_GEMINI_API_KEY },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [
                {
                  fileData: { fileUri: video.url },
                  videoMetadata: { startOffset: "0s", endOffset: `${VIDEO_FACTS_WINDOW_SECONDS}s` }
                },
                {
                  text: videoFactsPrompt({
                    prospect: registrableDomain(prospect) || cleanText(prospect, 80),
                    site: registrableDomain(report?.url || "")
                  })
                }
              ]
            }
          ],
          generationConfig: {
            responseMimeType: "application/json",
            responseSchema: VIDEO_FACTS_SCHEMA,
            mediaResolution: "MEDIA_RESOLUTION_LOW"
          }
        }),
        signal: AbortSignal.timeout(90_000)
      }
    );
    if (!response.ok) allowance.refund(VIDEO_FACTS_COST_USD);
    else payload = await response.json().catch(() => null);
  } catch (error) {
    if (!vendorCallBilled(error)) allowance.refund(VIDEO_FACTS_COST_USD);
    throw error;
  } finally {
    await recordSpend(env, ownerEmail, "gemini-video-facts", allowance, now);
  }
  if (!response.ok) {
    if (response.status === 400 || response.status === 403 || response.status === 404)
      throw new VideoFactsError(
        "Gemini couldn't open that video. It needs to be public, not private or unlisted.",
        422,
        "VIDEO_UNREADABLE"
      );
    throw new VideoFactsError("The video reader didn't answer. Try again in a minute.", 502, "VIDEO_FACTS_FAILED");
  }
  const text = (payload?.candidates?.[0]?.content?.parts || []).map((part) => String(part?.text || "")).join("");
  const raw = parseJson(text, null);
  if (!raw)
    throw new VideoFactsError("The video reader didn't return usable facts. Try again.", 502, "VIDEO_FACTS_FAILED");
  return { video: video.url, facts: cleanVideoFacts(raw, video), readSeconds: VIDEO_FACTS_WINDOW_SECONDS };
}
