import { attributes, linkHrefKey, parseLinkValue, readLinks } from "./ops.js";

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
const TOKENS = /<!--[\s\S]*?(?:-->|$)|<(?:[^<>"']|"[^"]*"|'[^']*')*>|[^<]+/g;
const escapeHtml = (value = "") =>
  String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const escapeRegex = (value = "") => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** @param {string} anchor */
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
  /** @type {string[]} */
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
      const start = offset + (found.index ?? 0) + found[1].length;
      const end = start + found[2].length;
      return {
        linked: true,
        html: `${source.slice(0, start)}<a href="${escapeHtml(href)}" ${ADDED_LINK_ATTRIBUTE}="mention">${source.slice(start, end)}</a>${source.slice(end)}`
      };
    }
  }
  return { linked: false, html: source };
}

export const ADDED_LINK_ATTRIBUTE = "data-seofixkit-link";
const ADDED_BLOCK =
  /\n\n(<!-- wp:paragraph -->\n)?<p>[^<]*<a\b([^>]*\bdata-seofixkit-link="added"[^>]*)>[^<]*<\/a>[^<]*<\/p>(\n<!-- \/wp:paragraph -->)?/g;
const PARAGRAPH = /<p\b[^>]*>([\s\S]*?)<\/p\s*>/gi;
const WORD_SPLIT = /[^\p{L}\p{N}]+/u;

const plainWords = (value = "") =>
  new Set(
    String(value)
      .replace(/<[^>]*>/g, " ")
      .toLowerCase()
      .split(WORD_SPLIT)
      .filter((word) => word.length >= 3)
  );

export function sentenceSpot(html = "", anchor = "") {
  const source = String(html || "");
  const wanted = [...plainWords(anchor)];
  let best = { at: source.length, score: 0 };
  if (!wanted.length) return best.at;
  for (const match of source.matchAll(PARAGRAPH)) {
    const words = plainWords(match[1]);
    const score = wanted.filter((word) => words.has(word)).length;
    if (score <= best.score) continue;
    let at = match.index + match[0].length;
    const close = /^\s*<!-- \/wp:paragraph -->/.exec(source.slice(at));
    if (close) at += close[0].length;
    best = { at, score };
  }
  return best.at;
}

/** @param {string} [html]
 * @param {{ before?: string, anchor?: string, after?: string }} [sentence]
 * @param {string} [href] */
export function addLinkSentence(html = "", sentence = {}, href = "") {
  const source = String(html || "");
  const paragraph = `<p>${escapeHtml(sentence.before || "")}<a href="${escapeHtml(href)}" ${ADDED_LINK_ATTRIBUTE}="added">${escapeHtml(sentence.anchor || "")}</a>${escapeHtml(sentence.after || "")}</p>`;
  const block = source.includes("<!-- wp:") ? `<!-- wp:paragraph -->\n${paragraph}\n<!-- /wp:paragraph -->` : paragraph;
  const at = sentenceSpot(source, sentence.anchor);
  return `${source.slice(0, at)}\n\n${block}${source.slice(at)}`;
}

export function unlinkTarget(html = "", href = "", base = "") {
  const want = linkHrefKey(href, base);
  const source = String(html || "");
  const ours = (/** @type {string} */ attrs) => attrs.includes(ADDED_LINK_ATTRIBUTE);
  const marked = [...source.matchAll(/<a\b([^>]*)>/gi)].some(
    (match) => ours(match[1]) && linkHrefKey(attributes(`<a ${match[1]}>`).href || "", base) === want
  );
  return source
    .replace(ADDED_BLOCK, (whole, open, attrs, close) =>
      Boolean(open) === Boolean(close) && linkHrefKey(attributes(`<a ${attrs}>`).href || "", base) === want ? "" : whole
    )
    .replace(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi, (whole, attrs, inner) =>
      (!marked || ours(attrs)) && linkHrefKey(attributes(`<a ${attrs}>`).href || "", base) === want ? inner : whole
    );
}

/** @param {string} [html]
 * @param {string} [pageUrl]
 * @param {Record<string, unknown>} [values] link target to anchor text, or null to unlink */
export function setContentLinks(html = "", pageUrl = "", values = {}) {
  let next = String(html || "");
  for (const [target, anchor] of Object.entries(values)) {
    if (anchor === null) {
      next = unlinkTarget(next, target, pageUrl);
      continue;
    }
    if (linkTextTo(next, target, pageUrl) !== null) continue;
    const { anchor: words, sentence } = parseLinkValue(anchor);
    const result = linkMention(next, words, target);
    if (result.linked) next = result.html;
    else if (sentence) next = addLinkSentence(next, sentence, target);
    else
      throw new Error(`The words "${words}" no longer appear as plain text on this page, so there is nothing to link.`);
  }
  return next;
}

export const LINK_ISSUE_ID = "link-internal";

/** @typedef {{ source?: string, target?: string, anchor?: string }} LinkSuggestion */

/** @param {{ findings?: { linkSuggestions?: (LinkSuggestion | null)[] }[] }} [report] */
export function opsFromLinkSuggestions(report = {}) {
  return (report.findings || [])
    .flatMap((finding) => finding.linkSuggestions || [])
    .filter(
      /** @param {LinkSuggestion | null} item
       * @returns {item is { source: string, target: string, anchor: string }} */
      (item) => Boolean(item?.source && item?.target && item?.anchor)
    )
    .map((item) => ({
      pageUrl: item.source,
      key: `link:${item.target}`,
      value: item.anchor,
      issueIds: [LINK_ISSUE_ID]
    }));
}
