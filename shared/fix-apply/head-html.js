import { canonicalJsonLd } from "./ops.js";

const START = "<!-- seofixkit:json-ld -->";
const END = "<!-- /seofixkit:json-ld -->";
const BLOCK = /<!-- seofixkit:json-ld -->[\s\S]*?<!-- \/seofixkit:json-ld -->\n?/;

export function jsonLdFromHead(html = "") {
  const block = String(html || "").match(BLOCK)?.[0] || "";
  const body = block.match(/<script[^>]*>([\s\S]*?)<\/script>/i)?.[1] || "";
  return body ? canonicalJsonLd(body.replace(/\\u003c/g, "<")) || null : null;
}

export function headWithJsonLd(html = "", jsonLd = null) {
  const rest = String(html || "").replace(BLOCK, "");
  if (jsonLd === null || jsonLd === "") return rest;
  const json = canonicalJsonLd(jsonLd).replace(/</g, "\\u003c");
  return `${START}<script type="application/ld+json">${json}</script>${END}\n${rest}`;
}

export function lastPathSegment(pageUrl = "") {
  try {
    const parts = decodeURIComponent(new URL(pageUrl).pathname).split("/").filter(Boolean);
    return parts.at(-1) || "";
  } catch {
    return "";
  }
}

export const nullable = (value) => (value === undefined || value === null || value === "" ? null : String(value));
