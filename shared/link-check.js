import { hasNofollow, hasNoindex } from "./robots-directives.js";
import { pageBacklinks } from "./backlinks.js";
import { registrableDomain } from "./link-graph.js";

/** @typedef {ReturnType<typeof pageBacklinks>[number]} PageBacklink */
/** @typedef {{ status: string, url?: string, noindex?: boolean, links: PageBacklink[] }} PageCheck A linking page as fetched: ok, gone or failed, with the backlinks it holds */
/** @typedef {{ status: string, reason?: string, movedTo?: string, target?: string, anchor?: string, nofollow?: boolean }} LinkVerdict */
/** @typedef {LinkVerdict & { checkedAt?: string, stable?: number }} LivePage */
/** @typedef {{ source: string, target: string, anchor?: string, nofollow?: boolean, firstSeen?: string }} DiscoveredLink */
/** @typedef {{ pages?: Record<string, LivePage>, discovered?: DiscoveredLink[] }} LiveFileLike */

export const CRAWLER_AGENT_TOKEN = "SEOFixKitBot";
export const CRAWLER_USER_AGENT = `${CRAWLER_AGENT_TOKEN}/1.0 (+https://seofixkit.com/bot)`;
export const LIVE_DISCOVERED_CAP = 300;

/** @type {Record<string, string>} */
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'", "#x27": "'", "#x2F": "/" };
/** @param {unknown} value */
const decode = (value) => String(value || "").replace(/&(#?\w+);/g, (match, name) => ENTITIES[name] ?? match);

/** @param {string} tag @param {string} name */
function attr(tag, name) {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i").exec(tag);
  return match ? decode(match[1] ?? match[2] ?? match[3]) : null;
}

/** @param {unknown} html */
export const htmlText = (html) =>
  decode(
    String(html)
      .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, " ")
      .replace(/<[^>]*>/g, " ")
  )
    .replace(/\s+/g, " ")
    .trim();

/** @param {unknown} html */
function withoutComments(html) {
  const [first, ...rest] = String(html || "").split("<!--");
  return [
    first,
    ...rest.map((chunk) => {
      const end = chunk.indexOf("-->");
      return end < 0 ? "" : chunk.slice(end + 3);
    })
  ].join(" ");
}

/** @param {unknown} html */
export function anchorsIn(html) {
  const text = withoutComments(html);
  const anchors = [];
  for (const match of text.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi)) {
    const href = attr(match[1], "href");
    if (!href) continue;
    const image = /<img\b[^>]*>/i.exec(match[2]);
    anchors.push({
      href: href.trim(),
      text: htmlText(match[2]) || (image ? attr(image[0], "alt") || "" : ""),
      rel: attr(match[1], "rel") || ""
    });
  }
  return anchors;
}

/** @param {unknown} html @param {string} [robotsHeader] */
export function pageDirectives(html, robotsHeader = "") {
  let base = "";
  let nofollow = hasNofollow(robotsHeader);
  let noindex = hasNoindex(robotsHeader);
  for (const match of String(html || "").matchAll(/<(base|meta)\b[^>]*>/gi)) {
    const tag = match[0];
    if (match[1].toLowerCase() === "base") base ||= attr(tag, "href") || "";
    else if (/^(robots|googlebot|seofixkitbot)$/i.test(attr(tag, "name") || "")) {
      const content = attr(tag, "content") || "";
      nofollow ||= hasNofollow(content);
      noindex ||= hasNoindex(content);
    }
  }
  return { base, nofollow, noindex };
}

/** @param {string} pageUrl @param {unknown} html @param {Set<string>} targets @param {string} [robotsHeader] */
export function htmlBacklinks(pageUrl, html, targets, robotsHeader = "") {
  const { base, nofollow } = pageDirectives(html, robotsHeader);
  const links = anchorsIn(html).map((anchor) => ({
    path: "A@/href",
    url: anchor.href,
    text: anchor.text,
    rel: nofollow ? `nofollow ${anchor.rel}` : anchor.rel
  }));
  return pageBacklinks(
    {
      Envelope: {
        "WARC-Header-Metadata": { "WARC-Target-URI": pageUrl },
        "Payload-Metadata": { "HTTP-Response-Metadata": { "HTML-Metadata": { Head: { Base: base }, Links: links } } }
      }
    },
    targets
  );
}

const LINK_LIST =
  /resource|links?\b|partner|sponsor|friends|blogroll|directory|recommend|useful|suppliers|members|vendors/i;

/** @param {string} pageUrl @param {unknown} html @param {number} [limit] */
export function linkListPages(pageUrl, html, limit = 2) {
  let page;
  try {
    page = new URL(pageUrl);
  } catch {
    return [];
  }
  const out = new Set();
  for (const anchor of anchorsIn(html)) {
    if (out.size >= limit) break;
    let url;
    try {
      url = new URL(anchor.href, page);
    } catch {
      continue;
    }
    if (url.hostname !== page.hostname || !/^https?:$/.test(url.protocol)) continue;
    url.hash = "";
    if (url.href === page.href || !LINK_LIST.test(`${url.pathname} ${anchor.text}`)) continue;
    out.add(url.href);
  }
  return [...out];
}

/** @param {string} value */
const pathOf = (value) => {
  try {
    const url = new URL(value);
    return `${registrableDomain(url.hostname)}${url.pathname.replace(/\/$/, "")}`;
  } catch {
    return "";
  }
};

/** @param {PageCheck} result @param {string} domain @param {string} [source] @returns {LinkVerdict} */
export function verifyPage(result, domain, source = "") {
  if (result.status === "gone") return { status: "page-gone", reason: "page-gone" };
  if (result.status !== "ok") return { status: "unchecked" };
  const found = result.links.filter((link) => link.domain === domain);
  if (!found.length) {
    const moved = source && result.url && pathOf(result.url) !== pathOf(source);
    return {
      status: "removed",
      reason: moved ? "redirected" : result.noindex ? "noindex" : "link-removed",
      ...(moved ? { movedTo: result.url } : {})
    };
  }
  const followed = found.find((link) => !link.nofollow) || found[0];
  return { status: "live", target: followed.target, anchor: followed.anchor, nofollow: followed.nofollow };
}

export const LOST_REASONS = Object.freeze({
  "page-gone": "The linking page was deleted (404 or 410).",
  redirected: "The linking page now redirects to another page without your link.",
  noindex: "The linking page is still up, but noindexed, so Google drops it.",
  "link-removed": "The page is still up, but your link was taken out.",
  "now-nofollow": "The link is still there, but now nofollow, so it passes no ranking credit."
});

/** @param {{ domain: string, crawl: unknown, checkedAt: string, known: { source: string }[], previous?: LiveFileLike | null, results: Map<string, PageCheck> }} input */
export function liveFile({ domain, crawl, checkedAt, known, previous, results }) {
  /** @type {Record<string, LivePage>} */
  const pages = {};
  /** @type {Record<string, number>} */
  const counts = { live: 0, removed: 0, "page-gone": 0, unchecked: 0 };
  const sources = new Set(known.map((link) => link.source));
  for (const source of sources) {
    const result = results.get(source);
    const before = previous?.pages?.[source];
    if (!result) {
      if (before) pages[source] = before;
      continue;
    }
    const checked = verifyPage(result, domain, source);
    const verdict =
      checked.status === "live" && checked.nofollow && before?.status === "live" && before.nofollow === false
        ? { ...checked, reason: "now-nofollow" }
        : checked.status === "live" && before?.reason === "now-nofollow" && checked.nofollow
          ? { ...checked, reason: "now-nofollow" }
          : checked;
    counts[verdict.status] += 1;
    if (verdict.status === "unchecked" && before) pages[source] = before;
    else {
      const same = before && before.status === verdict.status && before.target === verdict.target;
      pages[source] = { ...verdict, checkedAt, stable: same ? (before.stable || 0) + 1 : 0 };
    }
  }
  /** @type {Map<string, DiscoveredLink>} */
  const discovered = new Map();
  /** @param {DiscoveredLink} link @param {string} firstSeen */
  const keep = (link, firstSeen) => {
    if (sources.has(link.source) || discovered.size >= LIVE_DISCOVERED_CAP) return;
    const key = `${link.source} ${link.target}`;
    if (!discovered.has(key)) discovered.set(key, { ...link, firstSeen });
  };
  for (const [source, result] of results) {
    if (result.status !== "ok" || sources.has(source)) continue;
    for (const link of result.links) if (link.domain === domain) keep(link, checkedAt);
  }
  for (const link of previous?.discovered || []) {
    const result = results.get(link.source);
    if (result?.status === "ok" || result?.status === "gone") continue;
    keep(link, link.firstSeen || checkedAt);
  }
  return {
    domain,
    crawl,
    checkedAt,
    counts,
    pages,
    discovered: [...discovered.values()].map(({ source, target, anchor, nofollow, firstSeen }) => ({
      source,
      target,
      anchor,
      nofollow,
      firstSeen
    }))
  };
}

/** @param {{ checkedAt?: string, stable?: unknown } | null | undefined} page @param {number} now */
export function dueForCheck(page, now) {
  if (!page?.checkedAt) return true;
  const days = 7 * 2 ** Math.min(Number(page.stable || 0), 3);
  return now - Date.parse(page.checkedAt) >= days * 86_400_000 - 12 * 3_600_000;
}

/** @param {{ source: string }[]} links @param {number} cap */
export function pagesToCheck(links, cap) {
  const bySource = new Map();
  for (const link of links) {
    const domain = registrableDomain(link.source);
    if (!bySource.has(domain)) bySource.set(domain, []);
    if (!bySource.get(domain).includes(link.source)) bySource.get(domain).push(link.source);
  }
  const out = [];
  for (let round = 0; out.length < cap; round += 1) {
    let added = false;
    for (const list of bySource.values()) {
      if (round < list.length && out.length < cap) {
        out.push(list[round]);
        added = true;
      }
    }
    if (!added) break;
  }
  return out;
}
