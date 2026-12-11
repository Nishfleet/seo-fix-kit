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
let readyCache = { at: 0, map: {} };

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

async function dictionaryFor(env, lang) {
  const [base, overlay] = await Promise.all([readStatic(env, lang), readOverlay(env, lang)]);
  return { ...overlay, ...base };
}

const isHtml = (response) => response.ok && (response.headers.get("content-type") || "").includes("text/html");

export async function withPageHreflang(response, env, origin, path) {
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

export async function localizedPageResponse({ env, origin, lang, path, renderEnglish }) {
  const readyLangs = (await readyMap(env))[path] || [];
  if (!readyLangs.includes(lang)) return null;
  const english = await renderEnglish(path);
  if (!isHtml(english)) return null;
  const [html, dictionary] = await Promise.all([english.text(), dictionaryFor(env, lang)]);
  const headers = new Headers(english.headers);
  headers.delete("content-length");
  headers.set("content-language", lang);
  if (!headers.get("cache-control")?.includes("private"))
    headers.set("cache-control", "public, max-age=3600, stale-while-revalidate=86400");
  return new Response(localizeHtml(html, { lang, path, origin, dictionary, readyLangs }), { status: 200, headers });
}

export async function refreshLocalizedPages(env, renderEnglish) {
  if (!env?.REPORTS) return { ready: {} };
  const strings = new Map();
  for (const path of LOCALIZED_PATHS) {
    const response = await renderEnglish(path);
    strings.set(path, isHtml(response) ? pageStrings(await response.text()) : []);
  }
  const all = [...new Set([MACHINE_NOTE, ...[...strings.values()].flat()])];
  await env.REPORTS.put(PAGE_STRINGS_KEY, JSON.stringify(all), { httpMetadata: { contentType: "application/json" } });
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

export async function localizedSitemapEntries(env, origin) {
  const ready = await readyMap(env);
  return Object.entries(ready)
    .filter(([path, langs]) => LOCALIZED_PATHS.includes(path) && langs.length)
    .flatMap(([path, langs]) => {
      const alternates = [
        ...["en", ...langs].map(
          (lang) => `<xhtml:link rel="alternate" hreflang="${lang}" href="${origin}${localizedPath(lang, path)}"/>`
        ),
        `<xhtml:link rel="alternate" hreflang="x-default" href="${origin}${path}"/>`
      ].join("");
      const lastmod = ROOT_PUBLIC_LASTMODS[path] ? `<lastmod>${ROOT_PUBLIC_LASTMODS[path]}</lastmod>` : "";
      return langs.map((lang) => `<url><loc>${origin}${localizedPath(lang, path)}</loc>${lastmod}${alternates}</url>`);
    })
    .join("");
}
