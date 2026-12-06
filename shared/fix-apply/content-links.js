import { attributes, linkHrefKey, readLinks } from "./ops.js";

const SKIP = new Set([
  "a",
  "script",
  "style",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "button",
  "code",
  "pre",
  "textarea",
  "figcaption",
  "title",
  "label",
  "select",
  "option",
  "svg"
]);
const TOKENS = /<!--[\s\S]*?(?:-->|$)|<[^>]*>|[^<]+/g;
const escapeHtml = (value = "") =>
  String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const escapeRegex = (value = "") => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function mentionPattern(anchor) {
  const words = String(anchor).trim().split(/\s+/).map(escapeRegex).join("\\s+");
  return new RegExp(`(^|[^\\p{L}\\p{N}])(${words})(?![\\p{L}\\p{N}])`, "iu");
}

export function linkTextTo(html = "", href = "", base = "") {
  return readLinks(html, base)[linkHrefKey(href, base)] ?? null;
}

export function linkMention(html = "", anchor = "", href = "") {
  const source = String(html || "");
  const patterns = [...new Set([anchor, escapeHtml(anchor)])].filter(Boolean).map(mentionPattern);
  const open = [];
  for (const match of source.matchAll(TOKENS)) {
    const token = match[0];
    const offset = match.index;
    if (token.startsWith("<!--")) continue;
    if (token.startsWith("<")) {
      const tag = token.match(/^<\s*(\/)?\s*([a-zA-Z][\w-]*)/);
      if (!tag) continue;
      const name = tag[2].toLowerCase();
      if (!SKIP.has(name)) continue;
      if (tag[1]) {
        const at = open.lastIndexOf(name);
        if (at !== -1) open.splice(at);
      } else if (!/\/\s*>$/.test(token)) open.push(name);
      continue;
    }
    if (open.length) continue;
    for (const pattern of patterns) {
      const found = token.match(pattern);
      if (!found) continue;
      const start = offset + found.index + found[1].length;
      const end = start + found[2].length;
      return {
        linked: true,
        html: `${source.slice(0, start)}<a href="${escapeHtml(href)}">${source.slice(start, end)}</a>${source.slice(end)}`
      };
    }
  }
  return { linked: false, html: source };
}

export function unlinkTarget(html = "", href = "", base = "") {
  const want = linkHrefKey(href, base);
  return String(html || "").replace(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi, (whole, attrs, inner) =>
    linkHrefKey(attributes(`<a ${attrs}>`).href || "", base) === want ? inner : whole
  );
}

export function setContentLinks(html = "", pageUrl = "", values = {}) {
  let next = String(html || "");
  for (const [target, anchor] of Object.entries(values)) {
    if (anchor === null) {
      next = unlinkTarget(next, target, pageUrl);
      continue;
    }
    if (linkTextTo(next, target, pageUrl) !== null) continue;
    const result = linkMention(next, anchor, target);
    if (!result.linked)
      throw new Error(
        `The words "${anchor}" no longer appear as plain text on this page, so there is nothing to link.`
      );
    next = result.html;
  }
  return next;
}

export const LINK_ISSUE_ID = "link-internal";

export function opsFromLinkSuggestions(report = {}) {
  return (report.findings || [])
    .flatMap((finding) => finding.linkSuggestions || [])
    .filter((item) => item?.source && item?.target && item?.anchor)
    .map((item) => ({
      pageUrl: item.source,
      key: `link:${item.target}`,
      value: item.anchor,
      issueIds: [LINK_ISSUE_ID]
    }));
}
