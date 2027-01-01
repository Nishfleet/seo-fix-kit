/** @typedef {import("./audit/types").AuditFetcher} AuditFetcher */
/** @typedef {import("./audit/types").AuditFinding} AuditFinding */
/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {"ok" | "missing" | "private" | "not-embeddable" | "unknown"} VideoStatus */
/** @typedef {{ id?: string, status?: { uploadStatus?: string, privacyStatus?: string, embeddable?: boolean } }} VideoApiItem */
/** @typedef {Awaited<ReturnType<typeof checkYouTubeVideos>>} YouTubeCheck */
/** @typedef {ReturnType<typeof youtubeEmbedSummary>} YouTubeEmbedSummary */

import { forCount } from "./for-count.js";

export const YOUTUBE_EMBED_LIMIT = 50;
const EMBED_ID = /(?:youtube(?:-nocookie)?\.com\/(?:embed|shorts|v)\/|youtu\.be\/)([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])/;
const TIMEOUT_MS = 6_000;

/** @param {string} [src] */
export function youtubeIdFromUrl(src = "") {
  const match = EMBED_ID.exec(String(src || ""));
  return match && match[1] !== "videoseries" ? match[1] : "";
}

/** @param {(AuditPage | null | undefined)[]} [pages] */
export function youtubeEmbedsByVideo(pages = []) {
  /** @type {Map<string, string[]>} */
  const byId = new Map();
  for (const page of pages) {
    const sources = [
      ...(page?.rendered?.videoEmbeds || []),
      ...(page?.static?.videoEmbeds || []),
      ...(page?.static?.videoSources || [])
    ];
    for (const src of sources) {
      const id = youtubeIdFromUrl(src);
      if (!id) continue;
      if (!byId.has(id)) {
        if (byId.size >= YOUTUBE_EMBED_LIMIT) continue;
        byId.set(id, []);
      }
      const list = /** @type {string[]} set just above when missing */ (byId.get(id));
      if (page?.url && !list.includes(page.url)) list.push(page.url);
    }
  }
  return byId;
}

/** @param {VideoApiItem | undefined} item @returns {VideoStatus} */
function statusFromApiItem(item) {
  if (!item) return "missing";
  const status = item.status || {};
  if (/** @type {(string | undefined)[]} */ (["deleted", "failed", "rejected"]).includes(status.uploadStatus))
    return "missing";
  if (status.privacyStatus === "private") return "private";
  if (status.embeddable === false) return "not-embeddable";
  return "ok";
}

/** @param {AuditFetcher} fetchImpl @param {string[]} ids @param {string} apiKey */
async function viaDataApi(fetchImpl, ids, apiKey) {
  const url = new URL("https://www.googleapis.com/youtube/v3/videos");
  url.search = new URLSearchParams({ part: "status", id: ids.join(","), key: apiKey, maxResults: "50" }).toString();
  const response = await fetchImpl(url.toString(), { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`YouTube Data API ${response.status}`);
  /** @type {{ items?: VideoApiItem[] }} */
  const payload = await response.json();
  const items = new Map((payload.items || []).map((item) => [item.id, item]));
  return new Map(ids.map((id) => [id, statusFromApiItem(items.get(id))]));
}

/** @param {AuditFetcher} fetchImpl @param {string} id @returns {Promise<VideoStatus>} */
async function viaOembed(fetchImpl, id) {
  const watch = `https://www.youtube.com/watch?v=${id}`;
  try {
    const response = await fetchImpl(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watch)}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    if (response.ok) return "ok";
    if (response.status === 401 || response.status === 403) return "not-embeddable";
    if (response.status === 404 || response.status === 400) return "missing";
    return "unknown";
  } catch {
    return "unknown";
  }
}

/** @param {AuditFetcher} fetchImpl @param {string[]} [ids] @param {{ apiKey?: string }} [options] @returns {Promise<{ source: string, statuses: Map<string, VideoStatus> }>} */
export async function checkYouTubeVideos(fetchImpl, ids = [], { apiKey = "" } = {}) {
  const unique = [...new Set(ids)].slice(0, YOUTUBE_EMBED_LIMIT);
  if (!unique.length) return { source: "none", statuses: new Map() };
  if (apiKey) {
    try {
      return { source: "data-api", statuses: await viaDataApi(fetchImpl, unique, apiKey) };
    } catch {
      return { source: "data-api", statuses: new Map(unique.map((id) => [id, "unknown"])) };
    }
  }
  /** @type {Map<string, VideoStatus>} */
  const statuses = new Map();
  for (let start = 0; start < unique.length; start += 8) {
    const batch = unique.slice(start, start + 8);
    const results = await Promise.all(batch.map((id) => viaOembed(fetchImpl, id)));
    batch.forEach((id, index) => statuses.set(id, results[index]));
  }
  return { source: "oembed", statuses };
}

/** @param {string} severity @param {string} title @param {string} why */
const problem = (severity, title, why) => ({ severity, title, why });
/** @type {Partial<Record<VideoStatus, ReturnType<typeof problem>>>} */
const PROBLEM = {
  missing: problem(
    "warning",
    "Embedded YouTube video is gone",
    "The video was deleted, removed or never existed, so visitors see an error box."
  ),
  private: problem(
    "warning",
    "Embedded YouTube video is private",
    "Private videos don’t play for visitors or search engines."
  ),
  "not-embeddable": problem(
    "warning",
    "Embedded YouTube video can’t play here",
    "The video’s owner turned off embedding or it is private, so it won’t play on your page."
  )
};

/** @param {Map<string, string[]>} byId @param {YouTubeCheck} check */
export function youtubeEmbedSummary(byId, check) {
  const videos = [...byId].map(([id, pages]) => ({
    id,
    pages: pages.slice(0, 10),
    status: check.statuses.get(id) || "unknown"
  }));
  return {
    source: check.source,
    checked: videos.length,
    problems: videos.filter((video) => PROBLEM[video.status]).length,
    unknown: videos.filter((video) => video.status === "unknown").length,
    videos
  };
}

/** @param {YouTubeEmbedSummary | null | undefined} summary */
export function youtubeEmbedFindings(summary) {
  if (!summary?.videos?.length) return [];
  /** @type {AuditFinding[]} */
  const findings = summary.videos
    .filter((video) => PROBLEM[video.status])
    .map((video) => {
      const { severity, title, why } =
        /** @type {ReturnType<typeof problem>} the filter above keeps listed statuses only */ (PROBLEM[video.status]);
      return {
        type: "issue",
        severity,
        title,
        why,
        evidence: `Video ${video.id} is embedded on ${video.pages.length} ${video.pages.length === 1 ? "page" : "pages"}: ${video.pages.slice(0, 5).join(", ")}.`,
        fix: "Replace the embed with a public video that allows embedding, or remove it and its VideoObject markup.",
        pageUrl: video.pages[0] || "",
        workType: "content",
        effort: "15-30 min",
        videoId: video.id
      };
    });
  if (summary.unknown)
    findings.push({
      type: "issue",
      severity: "notice",
      title: "Some YouTube embeds couldn’t be checked",
      why: "YouTube didn’t answer in time, so these videos may or may not play.",
      evidence: `${summary.unknown} of ${summary.checked} embedded ${forCount(summary.checked, "video", "videos")} ${forCount(summary.unknown, "is", "are")} unknown: ${summary.videos
        .filter((video) => video.status === "unknown")
        .slice(0, 5)
        .map((video) => video.id)
        .join(", ")}.`,
      fix: "Run the audit again, or open each video on YouTube to confirm it plays.",
      workType: "content",
      effort: "5-15 min",
      confidence: "unverified"
    });
  return findings;
}
