import { ROOT_PUBLIC_LASTMODS } from "../../shared/root-sitemap.js";
import {
  LOCALES,
  LOCALIZED_PATHS,
  MACHINE_NOTE,
  READY_COVERAGE,
  coverage,
  localizeHtml,
  localizedPath,
  pageStrings,
  withHreflang
} from "../../shared/localized-pages.js";
import { PAGE_STRINGS_KEY, readOverlay, readStatic } from "./ui-translation.js";

const READY_KEY = "ui-translations/ready-pages.json";
const READY_TTL_MS = 10 * 60_000;
/** @type {{ at: number, map: Record<string, string[]> }} */
let readyCache = { at: 0, map: {} };

/** @param {Env} env @returns {Promise<Record<string, string[]>>} */
export async function readyMap(env, now = Date.now()) {
  if (!env?.REPORTS) return {};
  if (now - readyCache.at < READY_TTL_MS) return readyCache.map;
  const object = await env.REPORTS.get(READY_KEY).catch(() => null);
  const map = object ? await object.json().catch(() => ({})) : {};
  readyCache = { at: now, map: map && typeof map === "object" ? map : {} };
  return readyCache.map;
}

export function resetReadyCache() {
  readyCache = { at: 0, map: {} };
}

async function dictionaryFor(/** @type {Env} */ env, /** @type {string} */ lang) {
  const [base, overlay] = await Promise.all([readStatic(env, lang), readOverlay(env, lang)]);
  return { ...overlay, ...base };
}

const isHtml = (/** @type {Response} */ response) =>
  response.ok && (response.headers.get("content-type") || "").includes("text/html");

export async function withPageHreflang(
  /** @type {Response} */ response,
  /** @type {Env} */ env,
  /** @type {string} */ origin,
  /** @type {string} */ path
) {
  if (!isHtml(response)) return response;
  const langs = (await readyMap(env))[path] || [];
  if (!langs.length) return response;
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  return new Response(withHreflang(await response.text(), origin, path, langs), {
    status: response.status,
    headers
  });
}

export async function isLocalizedPageReady(
  /** @type {Env} */ env,
  /** @type {string} */ lang,
  /** @type {string} */ path
) {
  return ((await readyMap(env))[path] || []).includes(lang);
}

/** @param {{ env: Env, origin: string, lang: string, path: string, renderEnglish: (path: string) => Response | Promise<Response> }} page */
export async function localizedPageResponse({ env, origin, lang, path, renderEnglish }) {
  if (!(await isLocalizedPageReady(env, lang, path))) return null;
  const ready = await readyMap(env);
  const english = await renderEnglish(path);
  if (!isHtml(english)) return null;
  const [html, dictionary] = await Promise.all([english.text(), dictionaryFor(env, lang)]);
  const headers = new Headers(english.headers);
  headers.delete("content-length");
  headers.set("content-language", lang);
  if (!headers.get("cache-control")?.includes("private"))
    headers.set("cache-control", "public, max-age=3600, stale-while-revalidate=86400");
  return new Response(localizeHtml(html, { lang, path, origin, dictionary, ready }), { status: 200, headers });
}

export async function refreshLocalizedPages(
  /** @type {Env} */ env,
  /** @type {(path: string) => Response | Promise<Response>} */ renderEnglish
) {
  if (!env?.REPORTS) return { ready: {} };
  const strings = new Map();
  for (const path of LOCALIZED_PATHS) {
    const response = await renderEnglish(path);
    strings.set(path, isHtml(response) ? pageStrings(await response.text()) : []);
  }
  const all = [...new Set([MACHINE_NOTE, ...[...strings.values()].flat()])];
  await env.REPORTS.put(PAGE_STRINGS_KEY, JSON.stringify(all), { httpMetadata: { contentType: "application/json" } });
  /** @type {Record<string, string[]>} */
  const ready = {};
  for (const lang of LOCALES) {
    const dictionary = await dictionaryFor(env, lang);
    for (const path of LOCALIZED_PATHS) {
      if (strings.get(path).length && coverage(strings.get(path), dictionary) >= READY_COVERAGE)
        (ready[path] ||= []).push(lang);
    }
  }
  await env.REPORTS.put(READY_KEY, JSON.stringify(ready), { httpMetadata: { contentType: "application/json" } });
  resetReadyCache();
  return { ready };
}

/** @param {Env} env worker env
 * @param {string} origin site origin
 * @param {string} xml the English sitemap
 * @returns {Promise<string>} the sitemap with each translated page listed, and every page that has translations,
 *   the English one included, carrying the same full set of hreflang alternates, as Google asks of each URL in a set
 */
export async function localizedSitemap(env, origin, xml) {
  const ready = await readyMap(env);
  const sets = Object.entries(ready).filter(([path, langs]) => LOCALIZED_PATHS.includes(path) && langs.length);
  if (!sets.length) return xml;
  let out = xml.replace("<urlset ", '<urlset xmlns:xhtml="http://www.w3.org/1999/xhtml" ');
  const extra = [];
  for (const [path, langs] of sets) {
    const alternates = [
      ...["en", ...langs].map(
        (lang) => `<xhtml:link rel="alternate" hreflang="${lang}" href="${origin}${localizedPath(lang, path)}"/>`
      ),
      `<xhtml:link rel="alternate" hreflang="x-default" href="${origin}${path}"/>`
    ].join("");
    const lastmod = ROOT_PUBLIC_LASTMODS[path] ? `<lastmod>${ROOT_PUBLIC_LASTMODS[path]}</lastmod>` : "";
    const english = `<url><loc>${origin}${path}</loc>${lastmod}</url>`;
    if (out.includes(english))
      out = out.replace(english, `<url><loc>${origin}${path}</loc>${lastmod}${alternates}</url>`);
    for (const lang of langs)
      extra.push(`<url><loc>${origin}${localizedPath(lang, path)}</loc>${lastmod}${alternates}</url>`);
  }
  return out.replace("</urlset>", `${extra.join("")}</urlset>`);
}
