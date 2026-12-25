import { attributes } from "./fix-apply/ops.js";

const YOUTUBE_ID =
  /(?:youtube(?:-nocookie)?\.com\/(?:embed\/|shorts\/|v\/|live\/|watch\?(?:[^#]*&)?v=)|youtu\.be\/)([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])/;
const VIMEO_ID = /vimeo\.com\/(?:video\/)?(\d{5,12})(?!\d)/;
const VIDEO_FILE = /\.(mp4|webm|m4v|mov|ogv)(?:[?#]|$)/i;
const PLAYER_HOSTS = /(youtube(-nocookie)?\.com|youtu\.be|vimeo\.com|wistia\.(com|net)|loom\.com|dailymotion\.com)/i;
export const VIDEO_SOURCE_LIMIT = 20;

/** @typedef {import("./audit/types").AuditPage} AuditPage */

/** @param {unknown} value
 * @param {string} [base] */
function absolute(value, base) {
  const text = String(value || "")
    .trim()
    .replace(/^\/\//, "https://");
  if (!text || /^(data|blob|javascript):/i.test(text)) return "";
  try {
    return new URL(text, base || undefined).href;
  } catch {
    return "";
  }
}

/** @param {unknown} value
 * @param {string} [base] */
export function normalizeVideoUrl(value, base = "") {
  const url = absolute(value, base);
  if (!url) return "";
  const youtube = YOUTUBE_ID.exec(url)?.[1];
  if (youtube) return `https://www.youtube.com/embed/${youtube}`;
  const vimeo = /vimeo\.com/i.test(url) ? VIMEO_ID.exec(url)?.[1] : "";
  if (vimeo) return `https://player.vimeo.com/video/${vimeo}`;
  if (PLAYER_HOSTS.test(url) || VIDEO_FILE.test(url)) return url;
  return "";
}

function elementorUrls(settings = "") {
  let parsed;
  try {
    parsed = JSON.parse(settings);
  } catch {
    return [];
  }
  if (!parsed || typeof parsed !== "object") return [];
  const type = String(parsed.video_type || "youtube");
  const hosted = parsed.hosted_url?.url || parsed.external_url?.url || "";
  return [
    type === "youtube" && parsed.youtube_url,
    type === "vimeo" && parsed.vimeo_url,
    type === "dailymotion" && parsed.dailymotion_url,
    type === "hosted" && hosted,
    type === "videopress" && parsed.videopress_url
  ].filter((item) => typeof item === "string" && item);
}

export function videoSourcesFromMarkup(html = "", base = "") {
  const found = new Set();
  /** @param {unknown} value */
  const add = (value) => {
    const url = normalizeVideoUrl(value, base);
    if (url && found.size < VIDEO_SOURCE_LIMIT) found.add(url);
  };
  const markup = String(html || "");
  for (const match of markup.matchAll(/<(iframe|video|source|lite-youtube|lite-vimeo|div|section|a)\b[^>]*>/gi)) {
    const tag = match[1].toLowerCase();
    const attrs = attributes(match[0]);
    if (tag === "iframe") add(attrs.src || attrs["data-src"] || attrs["data-lazy-src"] || attrs["data-rocket-src"]);
    else if (tag === "video") add(attrs.src || attrs["data-src"]);
    else if (tag === "source") {
      if (/^video\//i.test(attrs.type || "") || VIDEO_FILE.test(attrs.src || "")) add(attrs.src || attrs["data-src"]);
    } else if (tag === "lite-youtube") add(attrs.videoid && `https://www.youtube.com/embed/${attrs.videoid}`);
    else if (tag === "lite-vimeo") add(attrs.videoid && `https://player.vimeo.com/video/${attrs.videoid}`);
    else {
      if (/\brll-youtube-player\b/.test(attrs.class || ""))
        add(attrs["data-src"] || (attrs["data-id"] && `https://www.youtube.com/embed/${attrs["data-id"]}`));
      if (/\belementor-widget-video\b/.test(attrs.class || "") || attrs["data-widget_type"] === "video.default")
        for (const url of elementorUrls(attrs["data-settings"] || "")) add(url);
    }
  }
  return [...found];
}

/** @param {AuditPage} [page] */
export function pageVideoSources(page = {}) {
  const sources = [
    ...(page.rendered?.videoEmbeds || []),
    ...(page.static?.videoEmbeds || []),
    ...(page.static?.videoSources || [])
  ];
  return [...new Set(sources.map((src) => normalizeVideoUrl(src)).filter(Boolean))];
}
