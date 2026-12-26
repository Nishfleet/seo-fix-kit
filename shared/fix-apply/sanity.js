import { lastPathSegment, storedText } from "./head-html.js";
import { languageName, localeCandidate, matchLocale, siteLocales, translatedRefusal } from "./locale.js";
import { versionConflict } from "./ops.js";

/** @typedef {import("./types").FixRequest} FixRequest */
/** @typedef {import("./types").PageFetcher} PageFetcher */
/** @typedef {import("./types").StatusError} StatusError */
/** @typedef {import("./types").FixConnection<{ projectId: string, dataset: string, locale?: string }, { token: string }>} SanityConnection */
/** @typedef {import("./types").FixTarget & { id: string, paths: Record<string, string>, jsonObject?: boolean, rev?: string, own?: Record<string, string> }} SanityTarget @description jsonObject: the document keeps its JSON-LD as an object, not a string. rev: "id@_rev" as last read. own: draft fields the owner had edited themselves, which we leave alone */
/** @typedef {{ transactionId?: string, result?: unknown, message?: unknown, error?: { description?: unknown } }} SanityResponse */
/** @typedef {{ _id?: string, _rev?: string, _type?: string, title?: unknown, name?: unknown }} SanityDoc */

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
 * @param {Record<string, unknown>} [params]
 * @param {"published" | "raw"} [perspective] raw includes drafts; this API version hides them by default */
const query = (connection, groq, params = {}, perspective = "published") => {
  const search = new URLSearchParams({ query: groq, perspective });
  for (const [key, value] of Object.entries(params)) search.set(`$${key}`, JSON.stringify(value));
  return `query/${encodeURIComponent(connection.meta.dataset)}?${search}`;
};

/** @param {{ request: FixRequest, fetchPage?: PageFetcher }} deps
 * @returns {import("./types").FixAdapter<SanityConnection, SanityTarget>} */
export function createSanityAdapter({ request, fetchPage }) {
  /** @param {SanityConnection} connection
   * @param {string} id */
  const load = async (connection, id, perspective = /** @type {"published" | "raw"} */ ("published")) => {
    const path = query(connection, "*[_id == $id][0]", { id }, perspective);
    return /** @type {SanityDoc | null} @description one document or nothing */ (
      (await sanityJson(request, connection, "GET", path))?.result || null
    );
  };
  /** @description Revisions our own writes replaced, so two addresses of one document don't refuse each other.
   * @type {Map<string, string>} */
  const ours = new Map();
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
      target.rev = `${target.id}@${doc._rev}`;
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
      const doc = await load(connection, target.id);
      const current = `${target.id}@${doc?._rev}`;
      let seen = target.rev;
      while (seen && ours.has(seen)) seen = ours.get(seen);
      const moved = "This Sanity document changed since we read it.";
      if (!doc || (seen && seen !== current)) throw versionConflict(moved);
      /** @description Publishing a draft replaces the published document, so a draft field that still matches the published one is changed with it, in one transaction. One the owner edited is theirs. */
      const draft = await load(connection, `drafts.${target.id}`, "raw");
      /** @type {Record<string, unknown>} */
      const draftSet = {};
      /** @type {string[]} */
      const draftUnset = [];
      for (const path of [...Object.keys(set), ...unset]) {
        if (!draft) break;
        const held = JSON.stringify(at(draft, path));
        const parent = path.includes(".") ? at(draft, path.slice(0, path.lastIndexOf("."))) : draft;
        if (target.own && Object.hasOwn(target.own, path) && target.own[path] === held) continue;
        if (held !== JSON.stringify(at(doc, path)) || !parent || typeof parent !== "object") {
          target.own = { ...target.own, [path]: held };
          continue;
        }
        if (Object.hasOwn(set, path)) draftSet[path] = set[path];
        else draftUnset.push(path);
      }
      /** @param {string} id
       * @param {string | undefined} rev
       * @param {Record<string, unknown>} values
       * @param {string[]} removed */
      const patch = (id, rev, values, removed) => ({
        patch: {
          id,
          ...(rev ? { ifRevisionID: rev } : {}),
          ...(Object.keys(values).length ? { set: values } : {}),
          ...(removed.length ? { unset: removed } : {})
        }
      });
      const mutations = [patch(target.id, doc._rev, set, unset)];
      if (draft && (Object.keys(draftSet).length || draftUnset.length))
        mutations.push(patch(`drafts.${target.id}`, draft._rev, draftSet, draftUnset));
      try {
        const saved = await sanityJson(
          request,
          connection,
          "POST",
          `mutate/${encodeURIComponent(connection.meta.dataset)}`,
          { mutations }
        );
        if (saved?.transactionId) ours.set(current, `${target.id}@${saved.transactionId}`);
      } catch (error) {
        if (/** @type {StatusError} */ (error).status === 409) throw versionConflict(moved);
        throw error;
      }
    }
  };
}
