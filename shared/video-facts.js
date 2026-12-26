/** @description Facts said in a public YouTube video, each with the moment it was said, so an outreach pitch can
 * quote something new from the prospect's own recent video and link straight to it. Pure helpers: the Worker
 * makes the model call (worker/lib/video-facts.js). */

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"]);

/** @description Only the first 20 minutes are read: it keeps one call under about 120k tokens at low resolution. */
export const VIDEO_FACTS_WINDOW_SECONDS = 20 * 60;
export const VIDEO_FACTS_MAX = 5;

/** @param {string} value a YouTube watch, share, Shorts, live or embed link
 * @returns {{ id: string, url: string } | null} the video id and its canonical watch link, or null */
export function parseYouTubeUrl(value) {
  let url;
  try {
    url = new URL(String(value || "").trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase();
  let id = "";
  if (host === "youtu.be") id = url.pathname.split("/")[1] || "";
  else if (YOUTUBE_HOSTS.has(host)) {
    if (url.pathname === "/watch") id = url.searchParams.get("v") || "";
    else id = url.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)/)?.[1] || "";
  }
  if (!VIDEO_ID.test(id)) return null;
  return { id, url: `https://www.youtube.com/watch?v=${id}` };
}

/** @param {string} value "MM:SS" or "H:MM:SS"
 * @returns {number | null} seconds from the start, or null when it isn't a timestamp */
export function timestampSeconds(value) {
  const match = String(value || "")
    .trim()
    .match(/^(?:(\d{1,2}):)?(\d{1,3}):(\d{2})$/);
  if (!match) return null;
  const [, hours = "0", minutes, seconds] = match;
  if (Number(seconds) > 59 || (match[1] !== undefined && Number(minutes) > 59)) return null;
  return Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
}

/** @param {number} total seconds
 * @returns {string} "M:SS", or "H:MM:SS" past an hour */
export function formatTimestamp(total) {
  const seconds = Math.max(0, Math.floor(total));
  /** @param {number} number */
  const pad = (number) => String(number).padStart(2, "0");
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return hours ? `${hours}:${pad(minutes)}:${pad(seconds % 60)}` : `${minutes}:${pad(seconds % 60)}`;
}

export const VIDEO_FACTS_SCHEMA = {
  type: "object",
  properties: {
    facts: {
      type: "array",
      items: {
        type: "object",
        properties: {
          fact: { type: "string" },
          timestamp: { type: "string" },
          quote: { type: "string" }
        },
        required: ["fact", "timestamp"]
      }
    }
  },
  required: ["facts"]
};

/** @param {{ prospect?: string, site?: string }} context
 * @returns {string} the instruction sent with the video */
export function videoFactsPrompt({ prospect = "", site = "" } = {}) {
  return [
    `You are watching a public YouTube video${prospect ? ` from ${prospect}` : ""}.`,
    `List up to ${VIDEO_FACTS_MAX} specific facts the speaker states in it: a number, a result, a named finding, a change they made or something they announced.`,
    "Only list what is said or shown in this video. Never add facts from elsewhere, never guess, and skip opinions, greetings, sponsor reads and calls to subscribe.",
    "For each fact give the timestamp (M:SS, or H:MM:SS past an hour) of the moment it is said, and, where you can, the speaker's exact words as a short quote of 25 words or fewer.",
    site
      ? `Prefer facts that someone at ${site} could write to the speaker about, but never stretch a fact to fit.`
      : "",
    'If the video has no facts like these, return {"facts": []}.'
  ]
    .filter(Boolean)
    .join("\n");
}

/** @param {unknown} value
 * @param {number} max */
const clean = (value, max) =>
  String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

/** @param {unknown} raw the model's parsed JSON
 * @param {{ id: string }} video
 * @returns {{ fact: string, timestamp: string, seconds: number, quote: string, url: string }[]} facts in the
 *  order said, each linking to its moment; rows without a usable timestamp, past the window read, or repeated are
 *  dropped */
export function cleanVideoFacts(raw, video) {
  const rows = Array.isArray(/** @type {any} */ (raw)?.facts) ? /** @type {any} */ (raw).facts : [];
  const seen = new Set();
  const facts = [];
  for (const row of rows) {
    const fact = clean(row?.fact, 240);
    const seconds = timestampSeconds(row?.timestamp);
    if (!fact || /^not found\.?$/i.test(fact) || seconds === null || seconds > VIDEO_FACTS_WINDOW_SECONDS) continue;
    const key = fact.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    facts.push({
      fact,
      timestamp: formatTimestamp(seconds),
      seconds,
      quote: clean(row?.quote, 200),
      url: `https://www.youtube.com/watch?v=${video.id}&t=${seconds}s`
    });
  }
  return facts.sort((a, b) => a.seconds - b.seconds).slice(0, VIDEO_FACTS_MAX);
}
