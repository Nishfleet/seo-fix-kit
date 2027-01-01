import { anchorsIn, pageDirectives } from "./link-check.js";
import { registrableDomain } from "./link-graph.js";
import { safeUrl } from "./link-outreach.js";
import { cleanText, slug } from "./text.js";
import { forCount } from "./for-count.js";

const enc = encodeURIComponent;

/** @typedef {{ text: string, title: string, url: string, subreddit: string }} ComposeInput */
/** @typedef {{ id: string, label: string, hosts: string[], maxChars: number, link: string, indexing: string, technical?: boolean, disclosure?: boolean, angle: string, compose: (draft: ComposeInput) => string }} PostChannel */
/** @typedef {{ status: number, ok?: boolean, html?: string, robotsHeader?: string, url?: string }} FetchedPage */
/** @typedef {{ keyword?: unknown, position: number, url?: string }} RankedKeyword */
/** @typedef {{ url?: string, rankTracking?: { status?: string, keywords?: RankedKeyword[] } | null, pages?: { title?: string, h1s?: string[], url?: string }[] }} PostStackReport */

/** @type {ReadonlyArray<PostChannel>} */
export const POST_CHANNELS = Object.freeze([
  {
    id: "linkedin",
    label: "LinkedIn post",
    hosts: ["linkedin.com"],
    maxChars: 3000,
    link: "inline",
    indexing: "often",
    angle:
      "A first-person lesson from doing this work: one concrete mistake people make, what to do instead, three short takeaways. No hashtag walls (3 at most at the end).",
    compose: ({ text }) => `https://www.linkedin.com/feed/?shareActive=true&text=${enc(text)}`
  },
  {
    id: "facebook",
    label: "Facebook Page post",
    hosts: ["facebook.com", "fb.com"],
    maxChars: 2000,
    link: "inline",
    indexing: "rarely",
    angle: "A short, friendly post for followers of the business: the problem in plain words, one tip, the link.",
    compose: ({ url }) => `https://www.facebook.com/sharer/sharer.php?u=${enc(url)}`
  },
  {
    id: "google_doc",
    label: "Google Doc",
    hosts: ["docs.google.com"],
    maxChars: 6000,
    link: "inline",
    indexing: "sometimes",
    angle:
      "A free, printable checklist or worksheet (500-800 words, Markdown headings) a reader can copy and use, crediting the page as the full guide. Publish it with File > Share > Publish to web.",
    compose: () => "https://docs.new"
  },
  {
    id: "github_gist",
    label: "GitHub Gist",
    hosts: ["gist.github.com"],
    maxChars: 6000,
    link: "inline",
    indexing: "often",
    technical: true,
    angle:
      "A Markdown README developers would star: a copy-paste snippet, config or command list for the task, with a 'Full guide' link. Skip anything that is not genuinely technical.",
    compose: () => "https://gist.github.com/"
  },
  {
    id: "youtube",
    label: "YouTube community post",
    hosts: ["youtube.com"],
    maxChars: 1500,
    link: "inline",
    indexing: "rarely",
    angle: "A question or poll-style post for subscribers that invites a reply, with the link for the full answer.",
    compose: () => "https://www.youtube.com/"
  },
  {
    id: "reddit",
    label: "Reddit post in your subreddit",
    hosts: ["reddit.com"],
    maxChars: 4000,
    link: "inline",
    indexing: "often",
    disclosure: true,
    angle:
      "A discussion post in your own subreddit: share the useful part in full in the post itself, say plainly you work on the site, and ask what others do. Reads like a person, not an ad.",
    compose: ({ text, title, subreddit }) =>
      subreddit
        ? `https://www.reddit.com/r/${enc(subreddit)}/submit?title=${enc(title)}&text=${enc(text)}`
        : "https://www.reddit.com/submit"
  },
  {
    id: "instagram",
    label: "Instagram post",
    hosts: ["instagram.com"],
    maxChars: 2200,
    link: "bio",
    indexing: "rarely",
    angle:
      "A carousel caption: a hook line, 3-5 short slide lines, and 'link in bio'. Up to 5 relevant hashtags. Links in captions don't work, so don't paste one.",
    compose: () => "https://www.instagram.com/"
  },
  {
    id: "medium",
    label: "Medium story",
    hosts: ["medium.com"],
    maxChars: 6000,
    link: "inline",
    indexing: "often",
    angle:
      "An original 400-700 word story from a different angle than the page (a case, a myth, a comparison), linking to the page for the full method.",
    compose: () => "https://medium.com/new-story"
  },
  {
    id: "x",
    label: "X post",
    hosts: ["x.com", "twitter.com"],
    maxChars: 280,
    link: "inline",
    indexing: "rarely",
    angle: "One sharp, specific line with the link. No hashtags.",
    compose: ({ text }) => `https://x.com/intent/post?text=${enc(text)}`
  }
]);

export const CHANNEL_IDS = POST_CHANNELS.map((channel) => channel.id);
export const DEFAULT_CHANNELS = ["linkedin", "facebook", "google_doc", "github_gist", "youtube", "reddit", "instagram"];
export const POST_STATUSES = ["draft", "posted", "skipped"];
export const MAX_PAIR_SIMILARITY = 0.35;
export const KEYWORD_COOLDOWN_DAYS = 30;
export const WEEKLY_STACK_LIMIT = 5;
export const CHECK_AFTER_DAYS = 2;
const DAY_MS = 86_400_000;

/** @param {unknown} id */
export const channelById = (id) => POST_CHANNELS.find((channel) => channel.id === id) || null;

/** @param {unknown} input */
export function pickChannels(input) {
  const wanted = Array.isArray(input) && input.length ? input.map(String) : DEFAULT_CHANNELS;
  return CHANNEL_IDS.filter((id) => wanted.includes(id));
}

/** @param {unknown} value */
export function cleanKeyword(value) {
  return cleanText(value, 120).toLowerCase();
}

/** @param {unknown} value */
export function cleanSubreddit(value) {
  const name = String(value || "")
    .trim()
    .replace(/^\/?r\//i, "");
  return /^[A-Za-z0-9_]{3,21}$/.test(name) ? name : "";
}

/** @param {unknown} targetUrl @param {string} channelId */
export function trackedLink(targetUrl, channelId) {
  const url = safeUrl(targetUrl);
  if (!url) return "";
  url.hash = "";
  url.searchParams.set("utm_source", channelId);
  url.searchParams.set("utm_medium", "social");
  url.searchParams.set("utm_campaign", "post-stack");
  return url.href;
}

/** @param {unknown} text */
function shingles(text) {
  const words = String(text || "")
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, " ")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  const set = new Set();
  for (let index = 0; index + 3 <= words.length; index += 1) set.add(words.slice(index, index + 3).join(" "));
  if (!set.size && words.length) set.add(words.join(" "));
  return set;
}

/** @param {unknown} a @param {unknown} b */
export function similarity(a, b) {
  const left = shingles(a);
  const right = shingles(b);
  if (!left.size || !right.size) return 0;
  let shared = 0;
  for (const item of left) if (right.has(item)) shared += 1;
  return shared / (left.size + right.size - shared);
}

/** @param {string} value */
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** @param {unknown} text @param {string} keyword */
export function keywordCount(text, keyword) {
  if (!keyword) return 0;
  return (
    String(text || "").match(new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(keyword)}(?![\\p{L}\\p{N}])`, "giu")) || []
  ).length;
}

/** @param {unknown} body @param {string} brand */
export function disclosureWarning(body, brand) {
  return brand && !new RegExp(escapeRegex(brand), "i").test(String(body || ""))
    ? `Say you work on ${brand}: Reddit asks for it and readers trust it.`
    : "";
}

/** @param {unknown} channelId @param {{ body?: unknown } | null | undefined} post @param {{ keyword?: string, link?: string, brand?: string }} [context] */
export function draftWarnings(channelId, post, { keyword = "", link = "", brand = "" } = {}) {
  const channel = channelById(channelId);
  if (!channel) return ["Unknown channel."];
  const body = String(post?.body || "");
  const warnings = [];
  if (!body.trim()) warnings.push("The post is empty.");
  if (body.length > channel.maxChars)
    warnings.push(
      `Longer than ${channel.label}'s ${channel.maxChars} ${forCount(channel.maxChars, "character", "characters")}.`
    );
  if (channel.link === "inline" && link && !body.includes(link)) warnings.push("The link to your page is missing.");
  if (channel.link === "bio" && /https?:\/\//.test(body)) warnings.push("Instagram captions can't link: use your bio.");
  const limit = body.length > 1500 ? 4 : 2;
  if (keywordCount(body, keyword) > limit)
    warnings.push(
      `"${keyword}" appears more than ${limit} ${forCount(limit, "time", "times")}. Write for people, not for the keyword.`
    );
  if ((body.match(/#[\p{L}\p{N}_]+/gu) || []).length > 5) warnings.push("More than 5 hashtags.");
  const disclosure = channel.disclosure ? disclosureWarning(body, brand) : "";
  if (disclosure) warnings.push(disclosure);
  return warnings;
}

/** @param {{ channel: string, body?: unknown }[]} posts @param {string} [pageText] */
export function duplicatePairs(posts, pageText = "") {
  const pairs = [];
  for (let i = 0; i < posts.length; i += 1) {
    for (let j = i + 1; j < posts.length; j += 1) {
      const score = similarity(posts[i].body, posts[j].body);
      if (score > MAX_PAIR_SIMILARITY) pairs.push({ a: posts[i].channel, b: posts[j].channel, similarity: score });
    }
    if (pageText) {
      const score = similarity(posts[i].body, pageText);
      if (score > MAX_PAIR_SIMILARITY) pairs.push({ a: posts[i].channel, b: "page", similarity: score });
    }
  }
  return pairs;
}

/** @param {{ keyword?: unknown, createdAt: string }[]} stacks @param {unknown} keyword @param {number} [now] */
export function stackGuard(stacks, keyword, now = Date.now()) {
  const key = cleanKeyword(keyword);
  if (!key) return { ok: false, code: "BAD_KEYWORD", reason: "Pass a keyword." };
  const same = stacks
    .filter((row) => cleanKeyword(row.keyword) === key)
    .map((row) => Date.parse(row.createdAt))
    .filter(Number.isFinite)
    .sort((a, b) => b - a)[0];
  if (same && now - same < KEYWORD_COOLDOWN_DAYS * DAY_MS) {
    return {
      ok: false,
      code: "KEYWORD_COOLDOWN",
      reason: `You made a post stack for "${key}" in the last ${KEYWORD_COOLDOWN_DAYS} days. Posting the same topic again reads as spam to people and to Google.`,
      retryAt: new Date(same + KEYWORD_COOLDOWN_DAYS * DAY_MS).toISOString()
    };
  }
  const week = stacks
    .map((row) => Date.parse(row.createdAt))
    .filter((time) => Number.isFinite(time) && now - time < 7 * DAY_MS)
    .sort((a, b) => a - b);
  if (week.length >= WEEKLY_STACK_LIMIT) {
    return {
      ok: false,
      code: "WEEKLY_LIMIT",
      reason: `${WEEKLY_STACK_LIMIT} post stacks a week per site is the limit, to keep each one worth reading. Google's scaled content policy targets mass posting.`,
      retryAt: new Date(week[week.length - WEEKLY_STACK_LIMIT] + 7 * DAY_MS).toISOString()
    };
  }
  return { ok: true };
}

/** @param {unknown} channelId @param {unknown} value */
export function postUrlFits(channelId, value) {
  const channel = channelById(channelId);
  const url = safeUrl(value);
  if (!channel || !url || url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  return channel.hosts.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}

const LOGIN_WALL = /\b(sign ?in|log ?in)\b.{0,60}\b(to (see|view|continue))\b/i;

/** @param {FetchedPage | null | undefined} result @param {string} siteDomain @param {string} [channelId] */
export function livePostVerdict(result, siteDomain, channelId = "") {
  const channel = channelById(channelId);
  if (!result) return { status: "unverifiable" };
  if (result.status === 404 || result.status === 410) return { status: "gone" };
  if ([401, 403, 429, 999].includes(result.status) || !result.html) return { status: "unverifiable" };
  if (!result.ok) return { status: "unverifiable" };
  const { noindex } = pageDirectives(result.html, result.robotsHeader || "");
  if (noindex) return { status: "noindex" };
  const links = anchorsIn(result.html).filter((anchor) => {
    const url = safeUrl(new URL(anchor.href, result.url || "https://x.invalid/").href);
    return url && registrableDomain(url.hostname) === siteDomain;
  });
  if (!links.length) {
    if (channel?.link === "bio") return { status: "live" };
    if (LOGIN_WALL.test(result.html.slice(0, 20_000))) return { status: "unverifiable" };
    const mentioned = result.html.toLowerCase().includes(siteDomain);
    return { status: mentioned ? "live" : "no-link" };
  }
  return { status: "live", linked: true };
}

export const LIVE_LABELS = Object.freeze({
  live: "Live",
  "no-link": "Live, link missing",
  noindex: "Hidden from search (noindex)",
  gone: "Removed",
  unverifiable: "Can't check from outside (login wall)"
});

/** @param {unknown} value */
const normalizeUrl = (value) => {
  const url = safeUrl(value);
  if (!url) return "";
  return `${url.hostname.replace(/^www\.|^m\.|^old\./, "")}${url.pathname.replace(/\/+$/, "")}`.toLowerCase();
};

/** @param {{ postUrl?: unknown, channel: string }[]} posts @param {{ keyword: string, checkedAt: string, results?: [number, string][] }[]} snapshots */
export function seenInGoogle(posts, snapshots) {
  const byUrl = new Map();
  for (const post of posts) {
    const key = normalizeUrl(post.postUrl);
    if (key) byUrl.set(key, post.channel);
  }
  const hits = new Map();
  for (const snap of snapshots) {
    for (const [position, url] of snap.results || []) {
      const channel = byUrl.get(normalizeUrl(url));
      if (!channel) continue;
      const best = hits.get(channel);
      if (!best || snap.checkedAt > best.checkedAt || (snap.checkedAt === best.checkedAt && position < best.position))
        hits.set(channel, { keyword: snap.keyword, position: Number(position), checkedAt: snap.checkedAt });
    }
  }
  return hits;
}

/** @param {{ status?: string, liveStatus?: string | null, postedAt?: string | null, google?: unknown }} post @param {number} [now] */
export function nextStep(post, now = Date.now()) {
  if (post.status === "skipped") return "";
  if (post.status !== "posted") return "post";
  if (!post.liveStatus || post.liveStatus === "unverifiable") {
    const due = Date.parse(post.postedAt || "") + CHECK_AFTER_DAYS * DAY_MS;
    return Number.isFinite(due) && now < due ? "wait" : "check";
  }
  if (post.liveStatus === "no-link") return "add-link";
  return post.google ? "done" : "wait-for-google";
}

/** @param {unknown} channelId @param {{ body?: string, title?: string, url?: string, subreddit?: string }} [draft] */
export function composeUrl(channelId, { body = "", title = "", url = "", subreddit = "" } = {}) {
  const channel = channelById(channelId);
  if (!channel) return "";
  const text = body.length > 1800 ? "" : body;
  return channel.compose({ text, title, url, subreddit: cleanSubreddit(subreddit) });
}

/** @param {PostStackReport} [report] */
export function keywordCandidates(report = {}) {
  const rows = report?.rankTracking?.status === "ready" ? report.rankTracking.keywords || [] : [];
  return rows
    .filter((row) => !(row.position > 0 && row.position <= 3))
    .map((row) => ({
      keyword: cleanKeyword(row.keyword),
      position: Number(row.position) || 0,
      url: String(row.url || "")
    }))
    .filter((row) => row.keyword)
    .sort((a, b) => (a.position || 99) - (b.position || 99))
    .slice(0, 25);
}

/** @param {PostStackReport} [report] */
export function postStackTeaser(report = {}) {
  const candidates = keywordCandidates(report);
  if (!candidates.length) return null;
  return {
    status: "locked",
    keywords: candidates.length,
    nearPageOne: candidates.filter((row) => row.position > 3 && row.position <= 20).length
  };
}

/** @param {PostStackReport} [report] @param {string} [keyword] @param {unknown} [explicit] */
export function targetFor(report = {}, keyword = "", explicit = "") {
  const site = registrableDomain(report?.url || "");
  const pick = safeUrl(explicit);
  if (pick && registrableDomain(pick.hostname) === site) return pick.href;
  const key = cleanKeyword(keyword);
  const ranked = (report?.rankTracking?.keywords || []).find(
    /** @type {(row: RankedKeyword) => row is RankedKeyword & { url: string }} */ (
      (row) => Boolean(cleanKeyword(row.keyword) === key && row.url)
    )
  );
  if (ranked && registrableDomain(ranked.url) === site) return ranked.url;
  const words = key.split(/\s+/).filter((word) => word.length > 2);
  /** @type {{ score: number, url: string | undefined } | null} */
  let best = null;
  for (const page of report?.pages || []) {
    const text = `${page.title || ""} ${(page.h1s || [])[0] || ""} ${page.url || ""}`.toLowerCase();
    const score = words.filter((word) => text.includes(word)).length;
    if (score && (!best || score > best.score)) best = { score, url: page.url };
  }
  return best?.url || report?.url || "";
}

export const POST_STACK_SCHEMA = {
  type: "object",
  properties: {
    posts: {
      type: "array",
      items: {
        type: "object",
        properties: { channel: { type: "string" }, title: { type: "string" }, body: { type: "string" } },
        required: ["channel", "title", "body"],
        additionalProperties: false
      }
    }
  },
  required: ["posts"],
  additionalProperties: false
};

/** @param {{ keyword: string, brand: string, site: string, targetUrl: string, pageSummary?: string, channels: string[], links: Record<string, string> }} input channels are known ids, as pickChannels returns them */
export function postStackPrompt({ keyword, brand, site, targetUrl, pageSummary = "", channels, links }) {
  return [
    `Write one post per channel to share the page ${targetUrl} from ${brand} (${site}) with people searching for "${keyword}".`,
    pageSummary ? `What the page covers: ${pageSummary}` : "",
    "Each post must stand on its own and be useful even if nobody clicks: a real tip, example or checklist from the page's topic. Every post takes a different angle and different wording; never reuse sentences across posts or copy the page. Use the exact search phrase at most once or twice, naturally. No invented facts, numbers, reviews or quotes. No clickbait, no 'game-changer', no emoji walls.",
    "Channels:",
    ...channels.map((id) => {
      const channel = /** @type {PostChannel} */ (channelById(id));
      const link =
        channel.link === "bio"
          ? "No link in the text; end with 'Link in bio'."
          : `Include this link once: ${links[id]}`;
      return `- ${id} (${channel.label}, max ${channel.maxChars} characters): ${channel.angle} ${link}`;
    }),
    'Return JSON {"posts":[{"channel","title","body"}]} with one entry per channel above, channel set to its id. title is a short headline (used for Reddit, Medium, Gist file name and Google Doc title).'
  ]
    .filter(Boolean)
    .join("\n");
}

/** @param {unknown} keyword */
export function gistFileName(keyword) {
  return `${slug(keyword, "guide", 60)}.md`;
}

export const PUBLISHABLE_CHANNELS = ["github_gist", "google_doc", "linkedin"];

/** @param {unknown} value */
const escapeHtml = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (char) =>
      /** @type {Record<string, string>} */ ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ]
  );

/** @param {unknown} text */
function inlineHtml(text) {
  return escapeHtml(text)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2">$1</a>')
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2">$2</a>');
}

/** @param {unknown} markdown @param {string} [title] */
export function markdownToHtml(markdown, title = "") {
  /** @type {string[]} */
  const out = [];
  /** @type {string | null} */
  let list = null;
  const close = () => {
    if (list) out.push(`</${list}>`);
    list = null;
  };
  for (const raw of String(markdown || "").split(/\r?\n/)) {
    const line = raw.trimEnd();
    const heading = line.match(/^(#{1,3})\s+(.*)$/);
    const bullet = line.match(/^\s*[-*]\s+(.*)$/);
    const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (heading) {
      close();
      out.push(`<h${heading[1].length}>${inlineHtml(heading[2])}</h${heading[1].length}>`);
    } else if (bullet || numbered) {
      const kind = bullet ? "ul" : "ol";
      if (list !== kind) {
        close();
        out.push(`<${kind}>`);
        list = kind;
      }
      out.push(`<li>${inlineHtml((bullet || numbered)?.[1])}</li>`);
    } else if (!line.trim()) {
      close();
    } else {
      close();
      out.push(`<p>${inlineHtml(line)}</p>`);
    }
  }
  close();
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head><body>${out.join("")}</body></html>`;
}

/** @param {unknown} text */
export function linkedinCommentary(text) {
  return String(text || "").replace(/[\\|{}@[\]()<>#*_~]/g, (char) => `\\${char}`);
}

/** @param {unknown} header */
export function gistTokenScopesOk(header) {
  const scopes = String(header || "")
    .split(",")
    .map((scope) => scope.trim())
    .filter(Boolean);
  return scopes.includes("gist") && scopes.every((scope) => ["gist", "read:user", "user:email"].includes(scope));
}
