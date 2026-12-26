import { registrableDomain } from "../../shared/link-graph.js";
import { siteWatchKey, watchSummary } from "../../shared/site-watch.js";

async function readWatch(/** @type {Env} */ env, /** @type {string} */ domain) {
  const object = await env.REPORTS.get(siteWatchKey(domain));
  if (!object) return null;
  return JSON.parse(await new Response(object.body.pipeThrough(new DecompressionStream("gzip"))).text());
}

export async function siteActivityFor(/** @type {Env} */ env, /** @type {unknown[]} */ urls, now = Date.now()) {
  if (!env.REPORTS) return [];
  const domains = [...new Set(urls.map((url) => registrableDomain(url)).filter(Boolean))].slice(0, 6);
  const files = await Promise.all(domains.map((domain) => readWatch(env, domain).catch(() => null)));
  return files.map((file) => watchSummary(file, now)).filter(Boolean);
}
