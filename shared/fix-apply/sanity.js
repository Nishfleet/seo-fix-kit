import { lastPathSegment, nullable } from "./head-html.js";
import { languageName, localeCandidate, matchLocale, siteLocales, translatedRefusal } from "./locale.js";

export const SANITY_API_VERSION = "v2025-02-19";
export const SANITY_PROJECT = /^[a-z0-9]{6,16}$/;
export const SANITY_DATASET = /^[a-z0-9][a-z0-9_-]{0,63}$/;

const PATHS = {
  title: ["seo.metaTitle", "seo.title", "seoTitle", "metaTitle", "meta.title"],
  description: ["seo.metaDescription", "seo.description", "seoDescription", "metaDescription", "meta.description"],
  canonical: ["seo.canonicalUrl", "seo.canonical", "canonicalUrl"],
  "og:title": ["seo.ogTitle", "openGraph.title", "ogTitle"],
  "og:description": ["seo.ogDescription", "openGraph.description", "ogDescription"],
  jsonLd: ["seo.jsonLd", "jsonLd", "structuredData"]
};

const at = (doc, path) => path.split(".").reduce((value, part) => (value == null ? undefined : value[part]), doc);

export function sanityFieldPaths(doc = {}) {
  const map = {};
  for (const [key, paths] of Object.entries(PATHS)) {
    const found = paths.find((path) => typeof at(doc, path) === "string");
    const parent = paths.find(
      (path) => path.includes(".") && at(doc, path.split(".")[0]) && typeof at(doc, path.split(".")[0]) === "object"
    );
    if (found || parent) map[key] = found || parent;
  }
  return map;
}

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
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(
      `Sanity: ${String(data?.message || data?.error?.description || `HTTP ${response.status}`).slice(0, 300)}`
    );
    error.status = response.status;
    throw error;
  }
  return data;
}

const query = (connection, groq, params = {}) => {
  const search = new URLSearchParams({ query: groq });
  for (const [key, value] of Object.entries(params)) search.set(`$${key}`, JSON.stringify(value));
  return `query/${encodeURIComponent(connection.meta.dataset)}?${search}`;
};

export function createSanityAdapter({ request, fetchPage }) {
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
          return { locales: (Array.isArray(found) ? found : []).filter((code) => typeof code === "string") };
        },
        fetchPage
      );
      const languages = info.locales || [];
      const slug = lastPathSegment(pageUrl);
      const base = slug
        ? 'slug.current == $slug && !(_id in path("drafts.**"))'
        : '_type in ["home", "homePage", "homepage", "frontpage"] && !(_id in path("drafts.**"))';
      let groq = `*[${base}][0...2]`;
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
      const found = (await sanityJson(request, connection, "GET", query(connection, groq, params)))?.result?.[0];
      if (!found?._id) {
        const where = language ? ` in ${languageName(language)}` : "";
        return {
          ok: false,
          reason: slug
            ? `No Sanity document${where} has the slug "${slug}".`
            : `No Sanity home page document${where} found.`
        };
      }
      return {
        ok: true,
        target: {
          id: found._id,
          kind: found._type,
          label: String(found.title || found.name || slug || "Home").slice(0, 200),
          adminUrl: "",
          ...(language ? { language } : {}),
          paths: sanityFieldPaths(found)
        }
      };
    },
    async read(connection, target, keys) {
      const doc = await load(connection, target.id);
      return Object.fromEntries(
        keys.map((key) => {
          const value = at(doc, target.paths[key]);
          return [
            key,
            key === "jsonLd" && value && typeof value === "object" ? JSON.stringify(value) : nullable(value)
          ];
        })
      );
    },
    async write(connection, target, values) {
      const set = {};
      const unset = [];
      for (const [key, value] of Object.entries(values)) {
        const path = target.paths[key];
        if (!path) throw new Error(`This Sanity document has no field for the ${key}.`);
        if (value === null) unset.push(path);
        else set[path] = value;
      }
      await sanityJson(request, connection, "POST", `mutate/${encodeURIComponent(connection.meta.dataset)}`, {
        mutations: [
          { patch: { id: target.id, ...(Object.keys(set).length ? { set } : {}), ...(unset.length ? { unset } : {}) } }
        ]
      });
    }
  };
}
