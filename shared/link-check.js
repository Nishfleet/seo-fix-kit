import { pageBacklinks } from "./backlinks.js";
import { registrableDomain } from "./link-graph.js";

export const CRAWLER_AGENT_TOKEN = "SEOFixKitBot";
export const CRAWLER_USER_AGENT = `${CRAWLER_AGENT_TOKEN}/1.0 (+https://github.com/Nishfleet/seo-fix-kit/blob/main/docs/backlinks.md#our-link-crawler)`;
export const LIVE_DISCOVERED_CAP = 300;

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'", "#x27": "'", "#x2F": "/" };
const decode = (value) => String(value || "").replace(/&(#?\w+);/g, (match, name) => ENTITIES[name] ?? match);

function attr(tag, name) {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i").exec(tag);
  return match ? decode(match[1] ?? match[2] ?? match[3]) : null;
}

export const htmlText = (html) =>
  decode(
    String(html)
      .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, " ")
      .replace(/<[^>]*>/g, " ")
  )
    .replace(/\s+/g, " ")
    .trim();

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

export function pageDirectives(html, robotsHeader = "") {
  let base = "";
  let nofollow = /\bnofollow\b|\bnone\b/i.test(robotsHeader);
  let noindex = /\bnoindex\b|\bnone\b/i.test(robotsHeader);
  for (const match of String(html || "").matchAll(/<(base|meta)\b[^>]*>/gi)) {
    const tag = match[0];
    if (match[1].toLowerCase() === "base") base ||= attr(tag, "href") || "";
    else if (/^(robots|googlebot|seofixkitbot)$/i.test(attr(tag, "name") || "")) {
      const content = attr(tag, "content") || "";
      nofollow ||= /\bnofollow\b|\bnone\b/i.test(content);
      noindex ||= /\bnoindex\b|\bnone\b/i.test(content);
    }
  }
  return { base, nofollow, noindex };
}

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

const pathOf = (value) => {
  try {
    const url = new URL(value);
    return `${registrableDomain(url.hostname)}${url.pathname.replace(/\/$/, "")}`;
  } catch {
    return "";
  }
};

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

export function liveFile({ domain, crawl, checkedAt, known, previous, results }) {
  const pages = {};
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
  const discovered = new Map();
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

export function dueForCheck(page, now) {
  if (!page?.checkedAt) return true;
  const days = 7 * 2 ** Math.min(Number(page.stable || 0), 3);
  return now - Date.parse(page.checkedAt) >= days * 86_400_000 - 12 * 3_600_000;
}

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
