import { lastPathSegment, storedText } from "./head-html.js";
import { translatedRefusal } from "./locale.js";

/** @typedef {import("./types").FixRequest} FixRequest */
/** @typedef {import("./types").StatusError} StatusError */
/** @typedef {import("./types").FixConnection<{ spaceId: string, environment?: string }, { token: string }>} ContentfulConnection */
/** @typedef {import("./types").FixTarget & { id: string, kind: string, keys?: string[] }} ContentfulTarget */
/** @typedef {{ id: string, type?: string, linkType?: string, disabled?: boolean, omitted?: boolean }} ContentfulField */
/** @typedef {{ sys: { id: string }, fields?: ContentfulField[] }} ContentfulContentType */
/** @typedef {{ code?: string, default?: boolean }} ContentfulLocale */
/** @typedef {{ id: string, version?: number, publishedVersion?: number, contentType: { sys: { id: string } } }} ContentfulSys */
/** @typedef {{ sys: ContentfulSys, fields?: Record<string, Record<string, unknown> | undefined>, metadata?: unknown }} ContentfulEntry */
/** @typedef {{ id: string, json: boolean }} ContentfulFieldRef */
/** @typedef {{ slug: string, seoLink: string, fields: Record<string, ContentfulFieldRef> }} ContentfulFieldMap */
/** @typedef {{ locale: string, locales: string[], types: Map<string, ContentfulFieldMap> }} ContentfulSchema */

const API = "https://api.contentful.com";
/** @type {Record<string, string[]>} */
const CANDIDATES = {
  title: ["seoTitle", "metaTitle", "pageTitle", "titleTag", "title"],
  description: ["seoDescription", "metaDescription", "description", "summary", "excerpt"],
  canonical: ["canonicalUrl", "canonical"],
  "og:title": ["ogTitle", "openGraphTitle"],
  "og:description": ["ogDescription", "openGraphDescription"],
  jsonLd: ["jsonLd", "structuredData", "schemaMarkup"]
};
const SEO_LINKS = ["seo", "seoMetadata", "metadata", "meta", "seoFields"];
const SLUG_FIELDS = ["slug", "urlSlug", "path", "handle"];
/** @type {Set<string | undefined>} */
const TEXT_TYPES = new Set(["Symbol", "Text"]);

export const CONTENTFUL_ID = /^[a-z0-9]{6,64}$/i;

/** @param {FixRequest} request
 * @param {Pick<ContentfulConnection, "meta" | "credentials">} connection
 * @param {string} method
 * @param {string} path
 * @param {{ body?: unknown, version?: number, query?: Record<string, string> }} [options]
 * @returns {Promise<unknown>} the parsed JSON answer */
export async function contentfulJson(request, connection, method, path, { body, version, query } = {}) {
  const url = new URL(
    `${API}/spaces/${encodeURIComponent(connection.meta.spaceId)}/environments/${encodeURIComponent(connection.meta.environment || "master")}${path}`
  );
  for (const [key, value] of Object.entries(query || {})) url.searchParams.set(key, value);
  const response = await request(url.href, {
    method,
    headers: {
      accept: "application/json",
      authorization: `Bearer ${connection.credentials.token}`,
      ...(body === undefined ? {} : { "content-type": "application/vnd.contentful.management.v1+json" }),
      ...(version === undefined ? {} : { "x-contentful-version": String(version) })
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const data = /** @type {{ message?: unknown } | null} @description Contentful answers JSON objects */ (
    await response.json().catch(() => null)
  );
  if (!response.ok) {
    const error = /** @type {StatusError} */ (
      new Error(`Contentful: ${String(data?.message || `HTTP ${response.status}`).slice(0, 300)}`)
    );
    error.status = response.status;
    throw error;
  }
  return data;
}

/** @param {ContentfulField[]} fields
 * @param {string[]} names
 * @param {(field: ContentfulField) => boolean} filter */
const pick = (fields, names, filter) =>
  names.find((name) => fields.some((field) => field.id === name && filter(field)));

/** @param {{ fields?: ContentfulField[] }} [contentType]
 * @returns {ContentfulFieldMap} */
export function contentfulFieldMap(contentType = {}) {
  const fields = (contentType.fields || []).filter((field) => !field.disabled && !field.omitted);
  /** @type {Record<string, ContentfulFieldRef>} */
  const map = {};
  for (const [key, names] of Object.entries(CANDIDATES)) {
    const id = pick(
      fields,
      names,
      (field) => TEXT_TYPES.has(field.type) || (key === "jsonLd" && field.type === "Object")
    );
    if (id) map[key] = { id, json: fields.find((field) => field.id === id)?.type === "Object" };
  }
  if (map.title?.id === "title" && map.description === undefined) delete map.title;
  return {
    slug: pick(fields, SLUG_FIELDS, (field) => TEXT_TYPES.has(field.type)) || "",
    seoLink: pick(fields, SEO_LINKS, (field) => field.type === "Link" && field.linkType === "Entry") || "",
    fields: map
  };
}

/** @param {{ request: FixRequest }} deps
 * @returns {import("./types").FixAdapter<ContentfulConnection, ContentfulTarget>} */
export function createContentfulAdapter({ request }) {
  /** @type {Map<unknown, ContentfulSchema>} */
  const cache = new Map();
  /** @param {ContentfulConnection} connection
   * @returns {Promise<ContentfulSchema>} */
  async function schema(connection) {
    const cached = cache.get(connection.id);
    if (cached) return cached;
    const [types, locales] =
      /** @type {[{ items?: ContentfulContentType[] } | null, { items?: ContentfulLocale[] } | null]} @description the content_types and locales collections */ (
        await Promise.all([
          contentfulJson(request, connection, "GET", "/content_types", { query: { limit: "200" } }),
          contentfulJson(request, connection, "GET", "/locales")
        ])
      );
    const value = {
      locale: (locales?.items || []).find((item) => item.default)?.code || "en-US",
      locales: (locales?.items || [])
        .map((item) => item.code)
        .filter(
          /** @param {string | undefined} code
           * @returns {code is string} */
          (code) => Boolean(code)
        ),
      types: new Map((types?.items || []).map((type) => [type.sys.id, contentfulFieldMap(type)]))
    };
    cache.set(connection.id, value);
    return value;
  }
  /** @param {ContentfulConnection} connection
   * @param {string} id */
  const entry = async (connection, id) =>
    /** @type {ContentfulEntry} @description a single entry */ (
      await contentfulJson(request, connection, "GET", `/entries/${encodeURIComponent(id)}`)
    );
  /** @param {ContentfulConnection} connection
   * @param {{ id: string }} target */
  async function holder(connection, target) {
    const { locale, types } = await schema(connection);
    const page = await entry(connection, target.id);
    const map = types.get(page.sys.contentType.sys.id);
    const link =
      /** @type {{ sys?: { id?: string } } | undefined} @description an Entry link field holds { sys: { id } } */ (
        map?.seoLink ? page.fields?.[map.seoLink]?.[locale] : undefined
      );
    const linked = map?.seoLink ? link?.sys?.id : "";
    if (Object.keys(map?.fields || {}).length || !linked) return { entry: page, map: map?.fields || {}, locale };
    const seo = await entry(connection, linked);
    return { entry: seo, map: types.get(seo.sys.contentType.sys.id)?.fields || {}, locale };
  }
  return {
    provider: "contentful",
    label: "Contentful",
    supportedKeys: (connection, target) => target?.keys || [],
    async resolve(connection, pageUrl) {
      const slug = lastPathSegment(pageUrl) || "home";
      const { types, locale, locales } = await schema(connection);
      const translated = translatedRefusal(pageUrl, "Contentful", "the entry's fields for that locale in Contentful", {
        defaultLocale: locale,
        locales
      });
      if (translated) return translated;
      for (const [typeId, map] of types) {
        if (!map.slug) continue;
        const found = /** @type {{ items?: ContentfulEntry[] } | null} @description an entries collection */ (
          await contentfulJson(request, connection, "GET", "/entries", {
            query: { content_type: typeId, [`fields.${map.slug}`]: slug, limit: "2" }
          })
        );
        const item = found?.items?.[0];
        if (!item) continue;
        const target = { id: item.sys.id, kind: typeId, label: slug, adminUrl: "" };
        const seo = await holder(connection, target);
        return {
          ok: true,
          target: {
            ...target,
            keys: Object.keys(seo.map),
            adminUrl: `https://app.contentful.com/spaces/${connection.meta.spaceId}/entries/${seo.entry.sys.id}`
          }
        };
      }
      return { ok: false, reason: `No Contentful entry has the slug "${slug}".` };
    },
    async read(connection, target, keys) {
      const { entry: item, map, locale } = await holder(connection, target);
      return Object.fromEntries(
        keys.map((key) => {
          const field = map[key];
          const value = field ? item.fields?.[field.id]?.[locale] : undefined;
          return [key, field?.json && value ? JSON.stringify(value) : storedText(value)];
        })
      );
    },
    async write(connection, target, values) {
      const { entry: item, map, locale } = await holder(connection, target);
      const fields = structuredClone(item.fields || {});
      for (const [key, value] of Object.entries(values)) {
        const field = map[key];
        if (!field) throw new Error(`This Contentful entry has no field for the ${key}.`);
        if (value === null) {
          delete fields[field.id]?.[locale];
          if (!Object.keys(fields[field.id] || {}).length) delete fields[field.id];
        } else fields[field.id] = { ...fields[field.id], [locale]: field.json ? JSON.parse(value) : value };
      }
      const saved = /** @type {ContentfulEntry} @description the saved entry */ (
        await contentfulJson(request, connection, "PUT", `/entries/${encodeURIComponent(item.sys.id)}`, {
          body: { fields, ...(item.metadata ? { metadata: item.metadata } : {}) },
          version: item.sys.version
        })
      );
      if (item.sys.publishedVersion && item.sys.version === item.sys.publishedVersion + 1)
        await contentfulJson(request, connection, "PUT", `/entries/${encodeURIComponent(item.sys.id)}/published`, {
          version: saved.sys.version
        });
    }
  };
}
