import { lastPathSegment, storedText } from "./head-html.js";
import { languageName, localeCandidate, matchLocale, siteLocales, translatedRefusal } from "./locale.js";

/** @typedef {import("./types").FixRequest} FixRequest */
/** @typedef {import("./types").PageFetcher} PageFetcher */
/** @typedef {import("./types").StatusError} StatusError */
/** @typedef {import("./types").FixConnection<{ projectId: string, dataset: string, locale?: string }, { token: string }>} SanityConnection */
/** @typedef {import("./types").FixTarget & { id: string, paths: Record<string, string>, jsonObject?: boolean }} SanityTarget @description jsonObject: the document keeps its JSON-LD as an object, not a string */
/** @typedef {{ result?: unknown, message?: unknown, error?: { description?: unknown } }} SanityResponse */
/** @typedef {{ _id?: string, _type?: string, title?: unknown, name?: unknown }} SanityDoc */

export const SANITY_API_VERSION = "v2025-02-19";
export const SANITY_PROJECT = /^[a-z0-9]{6,16}$/;
export const SANITY_DATASET = /^[a-z0-9][a-z0-9_-]{0,63}$/;

/** @type {Record<string, string[]>} */
const PATHS = {
  title: ["seo.metaTitle", "seo.title", "seoTitle", "metaTitle", "meta.title"],
  description: ["seo.metaDescription", "seo.description", "seoDescription", "metaDescription", "meta.description"],
  canonical: ["seo.canonicalUrl", "seo.canonical", "canonicalUrl"],
  "og:title": ["seo.ogTitle", "openGraph.title", "ogTitle"],
  "og:description": ["seo.ogDescription", "openGraph.description", "ogDescription"],
  jsonLd: ["seo.jsonLd", "jsonLd", "structuredData"]
};

/** @param {unknown} doc
 * @param {string} path
 * @returns {unknown} */
const at = (doc, path) =>
  path
    .split(".")
    .reduce(
      (value, part) => (value == null ? undefined : /** @type {Record<string, unknown>} */ (value)[part]),
      /** @type {unknown} */ (doc)
    );

/** @param {unknown} [doc]
 * @returns {Record<string, string>} */
export function sanityFieldPaths(doc = {}) {
  /** @type {Record<string, string>} */
  const map = {};
  for (const [key, paths] of Object.entries(PATHS)) {
    const found = paths.find((path) => {
      const value = at(doc, path);
      return typeof value === "string" || (key === "jsonLd" && Boolean(value) && typeof value === "object");
    });
    const parent = paths.find(
      (path) => path.includes(".") && at(doc, path.split(".")[0]) && typeof at(doc, path.split(".")[0]) === "object"
    );
    const path = found || parent;
    /** @description A localized or structured value can't be written as one string without destroying it. */
    if (path && (key === "jsonLd" || typeof at(doc, path) !== "object" || at(doc, path) === null)) map[key] = path;
  }
  return map;
}

/** @param {FixRequest} request
 * @param {Pick<SanityConnection, "meta" | "credentials">} connection
 * @param {string} method
 * @param {string} path
 * @param {unknown} [body]
 * @returns {Promise<SanityResponse | null>} */
export async function sanityJson(request, connection, method, path, body = undefined) {
  const response = await request(
    `https://${connection.meta.projectId}.api.sanity.io/${SANITY_API_VERSION}/data/${path}`,
    {
      method,
      headers: {
        accept: "application/json",
        authorization: `Bearer ${connection.credentials.token}`,
        ...(body === undefined ? {} : { "content-type": "application/json" })
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    }
  );
  const data = /** @type {SanityResponse | null} @description Sanity answers JSON objects */ (
    await response.json().catch(() => null)
  );
  if (!response.ok) {
    const error = /** @type {StatusError} */ (
      new Error(
        `Sanity: ${String(data?.message || data?.error?.description || `HTTP ${response.status}`).slice(0, 300)}`
      )
    );
    error.status = response.status;
    throw error;
  }
  return data;
}

/** @param {SanityConnection} connection
 * @param {string} groq
 * @param {Record<string, unknown>} [params] */
const query = (connection, groq, params = {}) => {
  const search = new URLSearchParams({ query: groq });
  for (const [key, value] of Object.entries(params)) search.set(`$${key}`, JSON.stringify(value));
  return `query/${encodeURIComponent(connection.meta.dataset)}?${search}`;
};

/** @param {{ request: FixRequest, fetchPage?: PageFetcher }} deps
 * @returns {import("./types").FixAdapter<SanityConnection, SanityTarget>} */
export function createSanityAdapter({ request, fetchPage }) {
  /** @param {SanityConnection} connection
   * @param {string} id */
  const load = async (connection, id) =>
    (await sanityJson(request, connection, "GET", query(connection, "*[_id == $id][0]", { id })))?.result || null;
  return {
    provider: "sanity",
    label: "Sanity",
    supportedKeys: (connection, target) => Object.keys(target?.paths || {}),
    async resolve(connection, pageUrl) {
      const info = await siteLocales(
        connection,
        "Sanity",
        async () => {
          const groq = 'array::unique(*[defined(language) && !(_id in path("drafts.**"))].language)';
          const found = (await sanityJson(request, connection, "GET", query(connection, groq)))?.result;
          return {
            locales: (Array.isArray(found) ? found : []).filter(
              /** @param {unknown} code
               * @returns {code is string} */
              (code) => typeof code === "string"
            )
          };
        },
        fetchPage
      );
      const languages = info.locales || [];
      const slug = lastPathSegment(pageUrl);
      const base = slug
        ? 'slug.current == $slug && !(_id in path("drafts.**"))'
        : '_type in ["home", "homePage", "homepage", "frontpage"] && !(_id in path("drafts.**"))';
      let groq = `*[${base}][0...2]`;
      /** @type {Record<string, string>} */
      const params = slug ? { slug } : {};
      let language = "";
      if (languages.length) {
        const folder = matchLocale(localeCandidate(pageUrl), languages);
        language = folder || matchLocale(info.defaultLocale, languages);
        if (!language)
          return {
            ok: false,
            reason:
              "This Sanity dataset keeps one document per language, and the site's main language couldn't be read from its home page. Change it in that language's document in Sanity Studio."
          };
        groq = folder
          ? `*[${base} && language == $lang][0...2]`
          : `*[${base} && (language == $lang || !defined(language))][0...2]`;
        params.lang = language;
      } else {
        const translated = translatedRefusal(pageUrl, "Sanity", "that language's document in Sanity Studio", info);
        if (translated) return translated;
      }
      const docs = /** @type {SanityDoc[] | null | undefined} @description a GROQ [0...2] slice answers an array */ (
        (await sanityJson(request, connection, "GET", query(connection, groq, params)))?.result
      );
      const found = docs?.[0];
      if (!found?._id) {
        const where = language ? ` in ${languageName(language)}` : "";
        return {
          ok: false,
          reason: slug
            ? `No Sanity document${where} has the slug "${slug}".`
            : `No Sanity home page document${where} found.`
        };
      }
      const paths = sanityFieldPaths(found);
      const jsonLd = paths.jsonLd ? at(found, paths.jsonLd) : undefined;
      return {
        ok: true,
        target: {
          id: found._id,
          kind: found._type,
          label: String(found.title || found.name || slug || "Home").slice(0, 200),
          adminUrl: "",
          ...(language ? { language } : {}),
          paths,
          ...(jsonLd && typeof jsonLd === "object" ? { jsonObject: true } : {})
        }
      };
    },
    async read(connection, target, keys) {
      const doc = await load(connection, target.id);
      if (!doc) throw new Error("Sanity has no published document with that ID any more.");
      return Object.fromEntries(
        keys.map((key) => {
          const value = at(doc, target.paths[key]);
          return [
            key,
            key === "jsonLd" && value && typeof value === "object" ? JSON.stringify(value) : storedText(value)
          ];
        })
      );
    },
    async write(connection, target, values) {
      /** @type {Record<string, unknown>} */
      const set = {};
      /** @type {string[]} */
      const unset = [];
      for (const [key, value] of Object.entries(values)) {
        const path = target.paths[key];
        if (!path) throw new Error(`This Sanity document has no field for the ${key}.`);
        if (value === null) unset.push(path);
        else set[path] = key === "jsonLd" && target.jsonObject ? JSON.parse(value) : value;
      }
      await sanityJson(request, connection, "POST", `mutate/${encodeURIComponent(connection.meta.dataset)}`, {
        mutations: [
          { patch: { id: target.id, ...(Object.keys(set).length ? { set } : {}), ...(unset.length ? { unset } : {}) } }
        ]
      });
    }
  };
}
