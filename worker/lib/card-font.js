import { selfRequest } from "./self-fetch.js";

export const CARD_FONT_PATH = "/fonts/inter-latin-wght-normal.woff2";

/** @type {Promise<string> | null} */
let inlined = null;

/** @param {ArrayBuffer} buffer @returns {string} */
function base64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let at = 0; at < bytes.length; at += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  }
  return btoa(binary);
}

/** @param {any} env @param {string} url @returns {Promise<string>} */
async function readFont(env, url) {
  const response = env?.ASSETS
    ? await env.ASSETS.fetch(new Request(url))
    : await Promise.resolve(selfRequest(env, url));
  const type = String(response?.headers?.get("content-type") || "");
  if (!response || response.status !== 200 || /text\/html/.test(type)) throw new Error("Card font not found.");
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength < 1024) throw new Error("Card font is empty.");
  return `data:font/woff2;base64,${base64(buffer)}`;
}

/** @param {any} env @param {string} origin @returns {Promise<string>} the Inter font as a data: URL, read once from the site's own assets and kept in memory, so a card drawn on about:blank never loads it cross-origin; the font's URL when it can't be read */
export async function cardFontSource(env, origin) {
  const url = `${origin}${CARD_FONT_PATH}`;
  inlined ||= readFont(env, url);
  try {
    return await inlined;
  } catch {
    inlined = null;
    return url;
  }
}
