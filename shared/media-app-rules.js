/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {import("./audit/types").EmailDns} EmailDns */
/** @typedef {import("./audit/types").SiteSignals} SiteSignals */
/** @typedef {ReturnType<typeof videoProbeTargets>[number] & { status?: number | null }} VideoProbe */
/** @typedef {{ id: string, found: boolean | null }} AppProbe */
/** @typedef {NonNullable<ReturnType<typeof podcastFeedFacts>> & { url?: string }} PodcastProbe */

const LIST = 4;
const MAX_VIDEOS = 20;
const MAX_APPS = 3;

/** @param {string[]} items @param {number} [limit] */
const listed = (items, limit = LIST) =>
  items.length > limit ? `${items.slice(0, limit).join("; ")} and ${items.length - limit} more` : items.join("; ");

/** @param {string | undefined} value */
const pathOf = (value) => {
  try {
    const url = new URL(String(value));
    return `${url.pathname}${url.search}`;
  } catch {
    return String(value || "");
  }
};

/** @param {string} severity @param {string} title @param {string} why @param {string} evidence @param {string} fix @param {Record<string, unknown>} [extra] */
function finding(severity, title, why, evidence, fix, extra = {}) {
  return { type: "issue", severity, title, why, evidence, fix, confidence: "verified", effort: "15-45 min", ...extra };
}

/** @param {AuditPage} page @returns {Partial<SiteSignals>} */
const signals = (page) => page.static?.hygiene?.technical?.signals || {};

/** @param {string} [src] */
export function youtubeId(src = "") {
  return (
    String(src).match(/youtube(?:-nocookie)?\.com\/embed\/([\w-]{11})/i)?.[1] ||
    String(src).match(/youtu\.be\/([\w-]{11})/i)?.[1] ||
    ""
  );
}

/** @param {AuditPage[]} [pages] */
export function videoProbeTargets(pages = []) {
  /** @type {Map<string, { id: string, pages: (string | undefined)[] }>} */
  const byId = new Map();
  for (const page of pages)
    for (const src of page.rendered?.videoEmbeds || []) {
      const id = youtubeId(src);
      if (!id) continue;
      const entry = byId.get(id) || { id, pages: [] };
      if (entry.pages.length < 5) entry.pages.push(page.finalUrl || page.url);
      byId.set(id, entry);
      if (byId.size >= MAX_VIDEOS) return [...byId.values()];
    }
  return [...byId.values()];
}

/** @param {string} id */
export const youtubeOembedUrl = (id) =>
  `https://www.youtube.com/oembed?${new URLSearchParams({ url: `https://www.youtube.com/watch?v=${id}`, format: "json" })}`;

/** @param {AuditPage[]} [pages] */
export function appProbeTargets(pages = []) {
  return [...new Set(pages.flatMap((page) => signals(page).appIds || []))].slice(0, MAX_APPS);
}

/** @param {string} id */
export const appLookupUrl = (id) => `https://itunes.apple.com/lookup?${new URLSearchParams({ id })}`;

/** @param {AuditPage[]} [pages] */
export function feedProbeTarget(pages = []) {
  return pages.flatMap((page) => signals(page).feeds || [])[0] || "";
}

/** @param {string} [body] */
export function podcastFeedFacts(body = "") {
  const xml = String(body);
  const items = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || [];
  const audio = items.filter((item) => /<enclosure\b[^>]*type\s*=\s*["']audio\//i.test(item));
  if (!audio.length || !/xmlns:itunes\s*=/i.test(xml)) return null;
  return {
    episodes: audio.length,
    transcripts: audio.filter((item) => /<podcast:transcript\b/i.test(item)).length,
    chapters: audio.filter((item) => /<podcast:chapters\b/i.test(item)).length,
    namespace: /xmlns:podcast\s*=/i.test(xml)
  };
}

/** @param {{ probes?: { videos?: VideoProbe[], apps?: AppProbe[], podcast?: PodcastProbe | null }, emailDns?: EmailDns | null }} [context] */
export function mediaAppFindings({ probes = {}, emailDns = null } = {}) {
  const findings = [];

  const broken = (probes.videos || []).filter((video) =>
    /** @type {(number | null | undefined)[]} */ ([400, 401, 403, 404]).includes(video.status)
  );
  if (broken.length) {
    /** @param {VideoProbe} video */
    const reason = (video) =>
      video.status === 404 || video.status === 400 ? "deleted or never existed" : "private or embedding turned off";
    findings.push(
      finding(
        "warning",
        "Embedded YouTube videos no longer play",
        "When a video is deleted, made private or blocked from embedding, the page shows a grey error box instead. Visitors leave, and Google stops treating the page as having a video.",
        `${listed(broken.map((video) => `${video.id} (${reason(video)}) on ${video.pages.map(pathOf).slice(0, 2).join(", ")}`))}.`,
        "Replace each video with a working one, or remove the embed and any VideoObject markup for it. If the channel was suspended, re-upload the videos to a channel you control.",
        { source: "https://developers.google.com/search/docs/appearance/video" }
      )
    );
  }

  const missingApps = (probes.apps || []).filter((app) => app.found === false);
  if (missingApps.length)
    findings.push(
      finding(
        "warning",
        "The site points to an App Store app that doesn't exist",
        "Apple's lookup returns nothing for this app ID, so the Smart App Banner and “Download on the App Store” links lead nowhere. The app may have been removed, or the ID is wrong.",
        `${listed(missingApps.map((app) => `app ID ${app.id}`))}.`,
        "Update the apple-itunes-app meta tag and App Store links with the current app ID, or remove them if the app is gone.",
        { source: "https://developer.apple.com/documentation/webkit/promoting-apps-with-smart-app-banners" }
      )
    );

  const podcast = probes.podcast;
  if (podcast && podcast.episodes >= 3 && (podcast.transcripts < podcast.episodes / 2 || podcast.chapters === 0))
    findings.push(
      finding(
        "notice",
        "Podcast episodes have no transcripts or chapters in the feed",
        "Apple Podcasts, Spotify and other apps read the Podcasting 2.0 podcast:transcript and podcast:chapters tags. Transcript text is what makes episodes searchable in those apps, and chapters help listeners jump around.",
        `${podcast.url ? `${pathOf(podcast.url)}: ` : ""}${podcast.transcripts} of ${podcast.episodes} episodes have a transcript tag, ${podcast.chapters} have chapters${podcast.namespace ? "" : ", and the feed doesn't declare the podcast namespace"}.`,
        'Declare xmlns:podcast="https://podcastindex.org/namespace/1.0" on the rss element and add <podcast:transcript url="…" type="text/vtt"/> and <podcast:chapters url="…" type="application/json+chapters"/> to each episode. Most hosts generate both.',
        { source: "https://podcasting2.org/docs/podcast-namespace/tags/transcript", effort: "30-90 min" }
      )
    );

  if (emailDns?.ok) {
    const { domain, dmarc = "", bimi = "" } = emailDns;
    const policy = (dmarc.match(/;\s*p=(\w+)/i) || [])[1]?.toLowerCase() || "";
    const enforced = policy === "quarantine" || policy === "reject";
    const logo = bimi.match(/;\s*l=([^;\s]*)/i)?.[1] || "";
    if (bimi && !enforced)
      findings.push(
        finding(
          "warning",
          "The BIMI logo record has no effect without an enforcing DMARC policy",
          "Mailbox providers only show a BIMI logo when DMARC is set to quarantine or reject. Until then the record does nothing.",
          `default._bimi.${domain} exists, but _dmarc.${domain} ${dmarc ? `says p=${policy || "none"}` : "is missing"}.`,
          "Move DMARC to p=quarantine or p=reject once your reports show real senders pass.",
          { source: "https://support.google.com/a/answer/10911320" }
        )
      );
    else if (bimi && !/^https:\/\/.+\.svg(?:$|\?)/i.test(logo))
      findings.push(
        finding(
          "warning",
          "The BIMI record's logo isn't an HTTPS SVG",
          "BIMI needs the logo as an SVG Tiny P/S file served over HTTPS. Anything else is ignored.",
          `default._bimi.${domain} has l=${logo || "(empty)"}.`,
          "Export the logo as SVG Tiny P/S, host it over HTTPS and point l= at it.",
          { source: "https://bimigroup.org/implementation-guide/" }
        )
      );
    else if (!bimi && enforced)
      findings.push(
        finding(
          "notice",
          "Your brand logo could show next to your emails",
          "Your DMARC policy already enforces, which is the hard part of BIMI. A BIMI record lets Gmail, Apple Mail and Yahoo show your logo beside your messages, which lifts recognition and opens. Gmail and Apple Mail also need a Verified or Common Mark Certificate.",
          `_dmarc.${domain} says p=${policy}, but there is no BIMI record at default._bimi.${domain}.`,
          "Publish your logo as an SVG Tiny P/S file over HTTPS and add a TXT record. Add a=… with your VMC or CMC certificate URL for Gmail and Apple Mail.",
          {
            source: "https://support.google.com/a/answer/10911320",
            snippet: `default._bimi.${domain}. TXT "v=BIMI1; l=https://${domain}/bimi-logo.svg;"`,
            effort: "1-3 hours"
          }
        )
      );
  }
  return findings;
}
