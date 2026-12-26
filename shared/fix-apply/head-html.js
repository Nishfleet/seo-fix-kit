import { canonicalJsonLd } from "./ops.js";

const START = "<!-- seofixkit:json-ld -->";
const END = "<!-- /seofixkit:json-ld -->";
const BLOCK = /<!-- seofixkit:json-ld -->[\s\S]*?<!-- \/seofixkit:json-ld -->\n?/;
const BLOCK_ALONE = /<!-- seofixkit:json-ld -->[\s\S]*?<!-- \/seofixkit:json-ld -->/;

export function jsonLdFromHead(html = "") {
  const block = String(html || "").match(BLOCK)?.[0] || "";
  const open = block.indexOf(">", block.indexOf("<script"));
  const close = block.lastIndexOf("</");
  const body = open > 0 && close > open ? block.slice(open + 1, close) : "";
  return body.trim() ? canonicalJsonLd(body) || null : null;
}

/** @param {string} [html]
 * @param {unknown} [jsonLd] */
export function headWithJsonLd(html = "", jsonLd = null) {
  const source = String(html || "");
  if (jsonLd === null || jsonLd === "") return source.replace(BLOCK, "");
  const json = canonicalJsonLd(jsonLd).replace(/</g, "\\u003c");
  const block = `${START}<script type="application/ld+json">${json}</script>${END}`;
  /** @description A block already there is replaced where it stands, so the owner's code around it does not move. */
  return BLOCK_ALONE.test(source) ? source.replace(BLOCK_ALONE, () => block) : `${block}\n${source}`;
}

export function lastPathSegment(pageUrl = "") {
  try {
    const parts = decodeURIComponent(new URL(pageUrl).pathname).split("/").filter(Boolean);
    return parts.at(-1) || "";
  } catch {
    return "";
  }
}

/** @param {unknown} value
 * @returns {string | null} */
export const nullable = (value) => (value === undefined || value === null || value === "" ? null : String(value));

/** @description Like nullable, but an empty string stays one, so undo can put it back.
 * @param {unknown} value
 * @returns {string | null} */
export const storedText = (value) => (value === undefined || value === null ? null : String(value));
