import worker from "../../worker/index.js";
import { ROOT_UNDATED_PATHS, publicSitemapPaths } from "../../shared/root-sitemap.js";

export const ORIGIN = "https://seofixkit.com";
const ctx = { waitUntil() {}, passThroughOnException() {} };
const noAssets = { fetch: async () => new Response("", { status: 404 }) };

/** @param {string} path
 * @param {Record<string, unknown>} [env]
 * @param {RequestInit} [init]
 */
export async function renderPublic(path, env = {}, init = {}) {
  const response = await worker.fetch(new Request(`${ORIGIN}${path}`, init), { ASSETS: noAssets, ...env }, ctx);
  return { status: response.status, headers: response.headers, html: await response.text() };
}

/** @param {Record<string, unknown>} [env] every page the sitemap lists that the worker renders itself; "/" is the SPA
 * shell, served from built assets, so it is left out.
 */
export async function renderSitemapPages(env = {}) {
  const pages = new Map();
  for (const path of [...publicSitemapPaths(env), ...ROOT_UNDATED_PATHS]) {
    if (path === "/") continue;
    pages.set(path, await renderPublic(path, env));
  }
  return pages;
}

export const visibleText = (html) =>
  (html.match(/<main\b[\s\S]*<\/main>/)?.[0] || html)
    .replace(/<script\b[\s\S]*?<\/script\b[^>]*>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style\b[^>]*>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#39;|&rsquo;|&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&[a-z#0-9]+;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
