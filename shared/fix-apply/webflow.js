import { translatedPageReason } from "./locale.js";
import { ALT_KEYS, altSource, comparableHost, fieldLabel, isAltKey, sameFieldValue } from "./ops.js";
/** @import { FetchLike, FieldValues, PrecheckResult, PublishOptions, Resolved, StatusError, WebflowAltField, WebflowAnswer, WebflowCmsField, WebflowCollection, WebflowConnection, WebflowFieldMap, WebflowImage, WebflowItem, WebflowLocale, WebflowPage, WebflowSchemaSplit, WebflowScript, WebflowSite, WebflowTarget } from "./platform-types.js" */

export const WEBFLOW_SCOPES = [
  "sites:read",
  "sites:write",
  "pages:read",
  "pages:write",
  "custom_code:read",
  "custom_code:write",
  "cms:read",
  "cms:write"
];
export const WEBFLOW_HOSTS = {
  us: { api: "https://api.webflow.com", app: "https://webflow.com" },
  eu: { api: "https://api.eu.webflow.com", app: "https://eu.webflow.com" }
};
/** @param {{ meta?: { region?: unknown } | null } | null} [connection] */
export const webflowRegion = (connection) => (connection?.meta?.region === "eu" ? "eu" : "us");
/** @param {{ meta?: { region?: unknown } | null } | null} [connection] */
export const webflowHosts = (connection) => WEBFLOW_HOSTS[webflowRegion(connection)];
const KEYS = ["title", "description", "og:title", "og:description", "jsonLd"];
const LOCALE_KEYS = ["title", "description", "og:title", "og:description"];
export const WEBFLOW_JSONLD_ATTR = "data-sfk-jsonld";
const JSONLD_SCRIPT = {
  displayName: "SEOFixKitJsonLd",
  version: "1.0.0",
  sourceCode: `(function(s){var j=s&&s.getAttribute("${"data-sfk-jsonld"}");if(!j)return;var t=document.createElement("script");t.type="application/ld+json";t.text=j;document.head.appendChild(t);})(document.currentScript);`
};

/** @param {FetchLike} request
 * @param {{ meta?: { region?: unknown } | null, credentials: { accessToken: string } }} connection
 * @param {string} method
 * @param {string} path
 * @param {unknown} [body]
 * @returns {Promise<WebflowAnswer | null>} */
export async function webflowJson(request, connection, method, path, body = undefined) {
  const response = await request(path.startsWith("https://") ? path : `${webflowHosts(connection).api}/v2${path}`, {
    method,
    headers: {
      accept: "application/json",
      authorization: `Bearer ${connection.credentials.accessToken}`,
      ...(body === undefined ? {} : { "content-type": "application/json" })
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const data = /** @type {WebflowAnswer | null} @description parsed JSON, read defensively. */ (
    await response.json().catch(() => null)
  );
  if (!response.ok) {
    /** @type {StatusError} */
    const error = new Error(`Webflow: ${String(data?.message || `HTTP ${response.status}`).slice(0, 300)}`);
    error.status = response.status;
    throw error;
  }
  return data;
}

/** @param {WebflowPage} [page] */
function pagePath(page = {}) {
  const raw = String(page.publishedPath ?? (page.slug ? `/${page.slug}` : "/"));
  return raw === "" ? "/" : raw.replace(/\/+$/, "") || "/";
}

/** @param {string} [pageUrl] */
function urlPath(pageUrl = "") {
  try {
    return new URL(pageUrl).pathname.replace(/\/+$/, "") || "/";
  } catch {
    return "";
  }
}

/** @type {Record<string, string[]>} */
const CMS_FIELDS = {
  title: ["seo-title", "meta-title", "seo-meta-title", "title-tag", "page-title"],
  description: ["meta-description", "seo-description", "seo-meta-description", "description-tag"],
  "og:title": ["og-title", "open-graph-title", "social-title"],
  "og:description": ["og-description", "open-graph-description", "social-description"],
  "og:image": ["og-image", "open-graph-image", "social-image", "share-image", "seo-image", "meta-image"]
};
const TEXT_FIELD_TYPES = new Set(["PlainText"]);
const IMAGE_FIELD_TYPES = new Set(["Image"]);
const ALT_FIELD_TYPES = new Set(["Image", "MultiImage"]);
const fieldKey = (value = "") =>
  String(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** @param {WebflowCollection} [collection]
 * @returns {WebflowFieldMap} */
export function webflowCmsFieldMap(collection = {}) {
  const fields =
    /** @type {{ slug: string, displayName?: string, type?: string }[]} @description kept only fields with a slug. */ (
      (collection.fields || []).filter((field) => field?.slug && field.isEditable !== false)
    );
  /** @type {WebflowFieldMap} */
  const map = {};
  for (const [key, names] of Object.entries(CMS_FIELDS)) {
    const types = key === "og:image" ? IMAGE_FIELD_TYPES : TEXT_FIELD_TYPES;
    for (const name of names) {
      const field = fields.find(
        (item) => types.has(String(item.type)) && (item.slug === name || fieldKey(item.displayName) === name)
      );
      if (field) {
        map[key] = { slug: field.slug, name: String(field.displayName || field.slug), image: key === "og:image" };
        break;
      }
    }
  }
  const images = fields.filter((field) => ALT_FIELD_TYPES.has(String(field.type)));
  if (images.length)
    map[ALT_KEYS] = {
      slugs: images.map((field) => field.slug),
      name: images.map((field) => String(field.displayName || field.slug)).join(", ")
    };
  return map;
}

const imageName = (src = "") => {
  try {
    return decodeURIComponent(new URL(src).pathname.split("/").pop() || "").toLowerCase();
  } catch {
    return "";
  }
};
const sameImage = (a = "", b = "") =>
  Boolean(a && b) && (a === b || (imageName(a) !== "" && imageName(a) === imageName(b)));

/** @param {Record<string, unknown>} [fieldData]
 * @param {string[]} [slugs] */
function itemImages(fieldData = {}, slugs = []) {
  /** @type {{ slug: string, index: number, multi: boolean, image: WebflowImage }[]} */
  const found = [];
  for (const slug of slugs) {
    const value = fieldData[slug];
    const list = /** @type {(WebflowImage | null)[]} @description image and multi-image fields hold image objects. */ (
      Array.isArray(value) ? value : value ? [value] : []
    );
    list.forEach((image, index) => {
      if (image?.url) found.push({ slug, index, multi: Array.isArray(value), image });
    });
  }
  return found;
}

/** @param {{ kind?: string, fields?: WebflowFieldMap } | null} [target]
 * @param {string} [key] */
export const webflowFieldNote = (target = {}, key = "") => {
  if (target?.kind !== "cms-item") return "";
  const field = target.fields?.[isAltKey(key) ? ALT_KEYS : key];
  return field ? `CMS field: ${field.name}` : "";
};

/** @param {unknown} value */
const nullable = (value) => (value === undefined || value === null || value === "" ? null : String(value));
/** @description For fields where "" is stored on purpose, so undo can put back "" and not null.
 * @param {unknown} value */
const textOrNull = (value) => (value === undefined || value === null ? null : String(value));
/** @description An own social value: null while Webflow copies the SEO one, "" when it is switched off and empty.
 * @param {boolean | undefined} copied
 * @param {string | null | undefined} value */
const socialValue = (copied, value) => (copied ? null : copied === false ? (value ?? "") : nullable(value));

/** @description A draft, or staged edits that are not live yet: publishing the item would push them out.
 * @param {WebflowItem | null} item */
function hasUnpublishedEdits(item) {
  if (item?.isDraft === true || item?.lastPublished === null) return true;
  return Date.parse(item?.lastUpdated || "") > Date.parse(item?.lastPublished || "") + 1000;
}

/** @param {WebflowSite | null | undefined} site */
function siteHasUnpublished(site) {
  const updated = Date.parse(site?.lastUpdated || "");
  const published = Date.parse(site?.lastPublished || "");
  return Number.isFinite(updated) && (!Number.isFinite(published) || updated > published + 1000);
}

/** @typedef {WebflowTarget & { published?: boolean, sitePublishedAt?: string | null }} WebflowUndoTarget @description what apply notes on a target for undo: that we published it, or when the site was last published before an unpublished apply */

/** @param {{ key: string }[]} changes */
const changedFields = (changes) => changes.map((change) => fieldLabel(change.key)).join(", ");

/** @param {StatusError | null | undefined} error */
const nativeUnavailable = (error) => {
  const status = error?.status;
  return status === 501 || (status !== undefined && status >= 400 && status < 500 && ![401, 429].includes(status));
};

export const WEBFLOW_SCHEMA_TAG = "seofixkit";
const GRAPH_TAG = `${WEBFLOW_SCHEMA_TAG}-graph`;
/** @param {unknown} value
 * @returns {value is Record<string, unknown>} */
const isNode = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
/** @param {Record<string, unknown>} node
 * @param {string[]} keys */
const withoutKeys = (node, keys) => Object.fromEntries(Object.entries(node).filter(([key]) => !keys.includes(key)));

/** @param {unknown} value
 * @returns {Record<string, unknown>[]} */
function documentNodes(value) {
  if (Array.isArray(value)) return value.filter(isNode).flatMap(documentNodes);
  if (!isNode(value)) return [];
  if (!Array.isArray(value["@graph"])) return [withoutKeys(value, ["@context"])];
  const rest = withoutKeys(value, ["@context", "@graph"]);
  return [...value["@graph"].filter(isNode), ...(Object.keys(rest).length ? [rest] : [])];
}

/** @param {{ jsonLdSchema?: unknown, rawJsonLdSchema?: unknown } | null} [data]
 * @returns {WebflowSchemaSplit} */
export function splitWebflowSchema(data) {
  const schema = data?.jsonLdSchema;
  if (!isNode(schema)) return { raw: nullable(data?.rawJsonLdSchema), context: undefined, owner: [], ours: [] };
  const nodes = documentNodes(schema);
  /** @param {Record<string, unknown>} node */
  const tagged = (node) => node["@index"] === WEBFLOW_SCHEMA_TAG || node["@index"] === GRAPH_TAG;
  return {
    raw: null,
    context: schema["@context"],
    owner: nodes.filter((node) => !tagged(node)),
    ours: nodes.filter(tagged)
  };
}

/** @param {WebflowSchemaSplit} split */
export function ourWebflowSchema(split) {
  if (!split.ours.length) return null;
  const context = split.ours[0]["@context"] ?? split.context;
  const nodes = split.ours.map((node) => withoutKeys(node, ["@index", "@context"]));
  if (nodes.length === 1 && split.ours[0]["@index"] === WEBFLOW_SCHEMA_TAG)
    return JSON.stringify({ ...(context === undefined ? {} : { "@context": context }), ...nodes[0] });
  return JSON.stringify({ ...(context === undefined ? {} : { "@context": context }), "@graph": nodes });
}

/** @param {WebflowSchemaSplit} split
 * @param {string | null} jsonLd */
export function mergeWebflowSchema(split, jsonLd) {
  let parsed;
  try {
    parsed = jsonLd === null ? null : JSON.parse(jsonLd);
  } catch {
    parsed = null;
  }
  const ourContext = isNode(parsed) ? parsed["@context"] : undefined;
  const single = isNode(parsed) && !Array.isArray(parsed["@graph"]);
  const ownerContext = split.owner.length ? split.context : ourContext;
  const ownContext =
    split.owner.length && JSON.stringify(ourContext) !== JSON.stringify(split.context) && ourContext !== undefined;
  const ours = documentNodes(parsed).map((node) => ({
    ...(ownContext ? { "@context": ourContext } : {}),
    ...node,
    "@index": single ? WEBFLOW_SCHEMA_TAG : GRAPH_TAG
  }));
  const nodes = [...split.owner, ...ours];
  if (!nodes.length) return null;
  const context = ownerContext === undefined ? {} : { "@context": ownerContext };
  if (nodes.length === 1) return { ...context, ...nodes[0] };
  return { ...context, "@graph": nodes };
}

/** @param {WebflowSite} [site] */
export function webflowSiteHosts(site = {}) {
  const hosts = (site.customDomains || []).map((domain) => comparableHost(domain.url || ""));
  if (site.shortName) hosts.push(comparableHost(`${site.shortName}.webflow.io`));
  return hosts.filter(Boolean);
}

/** @param {{ request: FetchLike }} options */
export function createWebflowAdapter({ request }) {
  /** @type {Map<WebflowConnection["id"], WebflowPage[]>} */
  const pageLists = new Map();
  /** @param {WebflowConnection} connection
   * @returns {Promise<WebflowPage[]>} */
  async function listPages(connection) {
    const listed = pageLists.get(connection.id);
    if (listed) return listed;
    /** @type {WebflowPage[]} */
    const pages = [];
    for (let offset = 0; offset < 2000; offset += 100) {
      const data = await webflowJson(
        request,
        connection,
        "GET",
        `/sites/${encodeURIComponent(connection.meta.siteId)}/pages?limit=100&offset=${offset}`
      );
      const batch = data?.pages || [];
      pages.push(...batch);
      if (batch.length < 100 || pages.length >= Number(data?.pagination?.total || 0)) break;
    }
    pageLists.set(connection.id, pages);
    return pages;
  }

  /** @param {StatusError} error
   * @returns {never} */
  const cmsHint = (error) => {
    if (error?.status === 401 || error?.status === 403)
      error.message = "Reconnect Webflow and allow CMS access so collection item pages can be fixed.";
    throw error;
  };

  /** @template T
   * @param {Map<unknown, Promise<T>>} cache
   * @param {unknown} key
   * @param {() => Promise<T>} load
   * @returns {Promise<T>} */
  const cached = (cache, key, load) => {
    if (!cache.has(key)) {
      const pending = load();
      cache.set(key, pending);
      pending.catch(() => cache.delete(key));
    }
    return /** @type {Promise<T>} @description set just above when missing. */ (cache.get(key));
  };
  /** @type {Map<unknown, Promise<WebflowCollection[]>>} */
  const collectionLists = new Map();
  /** @param {WebflowConnection} connection */
  const collections = (connection) =>
    cached(collectionLists, connection.id, async () => {
      const listed = await webflowJson(
        request,
        connection,
        "GET",
        `/sites/${encodeURIComponent(connection.meta.siteId)}/collections`
      ).catch(cmsHint);
      return listed?.collections || [];
    });
  /** @type {Map<unknown, Promise<WebflowAnswer | null>>} */
  const schemas = new Map();
  /** @param {WebflowConnection} connection
   * @param {string} collectionId */
  const collectionSchema = (connection, collectionId) =>
    cached(schemas, `${connection.id}:${collectionId}`, () =>
      webflowJson(request, connection, "GET", `/collections/${encodeURIComponent(collectionId)}`).catch(cmsHint)
    );
  /** @param {WebflowTarget} target */
  const itemPath = (target) =>
    `/collections/${encodeURIComponent(String(target.collectionId))}/items/${encodeURIComponent(target.id)}`;
  /** @param {WebflowConnection} connection
   * @param {WebflowTarget} target */
  const readItem = (connection, target) => webflowJson(request, connection, "GET", itemPath(target)).catch(cmsHint);

  /** @param {WebflowConnection} connection
   * @param {string} collectionId
   * @param {string} slug
   * @returns {Promise<WebflowItem | null>} */
  async function findItem(connection, collectionId, slug) {
    const data = await webflowJson(
      request,
      connection,
      "GET",
      `/collections/${encodeURIComponent(collectionId)}/items?slug=${encodeURIComponent(slug)}&limit=100`
    ).catch(cmsHint);
    return (data?.items || []).find((item) => item?.fieldData?.slug === slug && !item.isArchived) || null;
  }

  /** @param {WebflowConnection} connection
   * @param {string} path
   * @param {WebflowPage[]} pages
   * @returns {Promise<Resolved<WebflowTarget> | null>} */
  async function resolveItem(connection, path, pages) {
    const cut = path.lastIndexOf("/");
    const slug = path.slice(cut + 1);
    const prefix = path.slice(0, cut) || "/";
    if (!slug) return null;
    const templates = pages.filter((page) => page.collectionId && !page.archived);
    for (const collection of await collections(connection)) {
      const prefixes = new Set([`/${String(collection.slug || "").replace(/^\/+|\/+$/g, "")}`]);
      for (const page of templates.filter((item) => item.collectionId === collection.id)) {
        const templatePath = pagePath(page);
        prefixes.add(templatePath.slice(0, templatePath.lastIndexOf("/")) || "/");
      }
      if (!prefixes.has(prefix)) continue;
      const item = await findItem(connection, String(collection.id), slug);
      if (!item) continue;
      const fields = webflowCmsFieldMap(
        /** @type {WebflowCollection} @description a failed read throws; an answer with no JSON body throws here, as it always has. */ (
          await collectionSchema(connection, String(collection.id))
        )
      );
      const name = String(collection.displayName || collection.slug || "CMS");
      return {
        ok: true,
        target: {
          id: String(item.id),
          kind: "cms-item",
          collectionId: String(collection.id),
          keys: Object.keys(fields),
          fields,
          label: `${name}: ${String(item.fieldData?.name || slug)}`.slice(0, 200),
          adminUrl: `${webflowHosts(connection).app}/dashboard/sites/${encodeURIComponent(connection.meta.shortName || "")}/general`
        }
      };
    }
    return null;
  }

  /** @description Only alt:* holds a list of image fields, and alt keys are handled before a key's own field is read.
   * @param {WebflowFieldMap} fields
   * @param {string} key */
  const keyField = (fields, key) => /** @type {WebflowCmsField | undefined} */ (fields[key]);

  /** @description The image at this exact address, else one with the same file name.
   * @param {Record<string, unknown>} data
   * @param {WebflowFieldMap} fields
   * @param {string} src */
  function findImage(data, fields, src) {
    const images = itemImages(data, fields[ALT_KEYS]?.slugs);
    return images.find((entry) => entry.image.url === src) || images.find((entry) => sameImage(entry.image.url, src));
  }

  /** @param {WebflowConnection} connection
   * @param {WebflowTarget} target
   * @param {string[]} keys
   * @returns {Promise<FieldValues>} */
  async function readCmsItem(connection, target, keys) {
    return cmsValues((await readItem(connection, target))?.fieldData || {}, target, keys);
  }

  /** @param {Record<string, unknown>} data
   * @param {WebflowTarget} target
   * @param {string[]} keys
   * @returns {FieldValues} */
  function cmsValues(data, target, keys) {
    const fields = target.fields || {};
    return Object.fromEntries(
      keys.map((key) => {
        if (isAltKey(key)) {
          const found = findImage(data, fields, altSource(key));
          return [key, textOrNull(found?.image.alt)];
        }
        const field = keyField(fields, key);
        if (!field) return [key, null];
        return [
          key,
          field.image
            ? nullable(
                /** @type {WebflowImage | null | undefined} @description an image field holds an image object. */ (
                  data[field.slug]
                )?.url
              )
            : textOrNull(data[field.slug])
        ];
      })
    );
  }

  /** @param {WebflowConnection} connection
   * @param {WebflowTarget} target
   * @param {FieldValues} values */
  async function writeCmsItem(connection, target, values) {
    const item = await readItem(connection, target);
    const data = item?.fieldData || {};
    const fields = target.fields || {};
    /** @type {Record<string, unknown>} */
    const fieldData = {};
    for (const [key, value] of Object.entries(values)) {
      if (isAltKey(key)) {
        const found = findImage(data, fields, altSource(key));
        if (!found) throw new Error("This Webflow CMS item has no image field holding that image.");
        fieldData[found.slug] ??= structuredClone(data[found.slug]);
        const copy = fieldData[found.slug];
        const image =
          /** @type {WebflowImage} @description itemImages found an image object at this slug and index. */ (
            found.multi ? /** @type {unknown[]} */ (copy)[found.index] : copy
          );
        image.alt = value;
        continue;
      }
      const field = keyField(fields, key);
      if (!field) throw new Error(`This Webflow collection has no field for the ${key}.`);
      fieldData[field.slug] = field.image ? (value === null ? null : { url: value }) : value;
    }
    await webflowJson(request, connection, "PATCH", itemPath(target), {
      ...(typeof item?.isDraft === "boolean" && { isDraft: item.isDraft }),
      ...(typeof item?.isArchived === "boolean" && { isArchived: item.isArchived }),
      fieldData
    }).catch(cmsHint);
  }

  /** @param {WebflowConnection} connection */
  const readSite = (connection) =>
    webflowJson(request, connection, "GET", `/sites/${encodeURIComponent(connection.meta.siteId)}`);
  /** @description Whether the last publishing check held publishing back. Taken before undo writes anything,
   * because our own writes leave the site and its items with unpublished changes. No entry means this undo
   * did not ask to publish, or nothing has checked yet.
   * @type {WeakMap<object, boolean>} */
  const publishHeld = new WeakMap();
  /** @param {(WebflowTarget | null | undefined)[]} targets
   * @param {boolean} held */
  const notePublishCheck = (targets, held) => {
    for (const target of targets) if (target) publishHeld.set(target, held);
  };
  /** @description The site's publishing times as undo first saw them, before any of its writes.
   * @type {Map<unknown, Promise<WebflowAnswer | null>>} */
  const undoSites = new Map();

  /** @param {WebflowTarget} target */
  const pageUrlPath = (target) =>
    `/pages/${encodeURIComponent(target.id)}${target.localeId ? `?localeId=${encodeURIComponent(target.localeId)}` : ""}`;
  /** @param {WebflowConnection} connection
   * @param {WebflowTarget} target */
  const readPage = async (connection, target) => webflowJson(request, connection, "GET", pageUrlPath(target));

  /** @type {Map<unknown, Promise<WebflowLocale[]>>} */
  const localeLists = new Map();
  /** @param {WebflowConnection} connection */
  const secondaryLocales = (connection) =>
    cached(localeLists, connection.id, async () => {
      const site = await webflowJson(
        request,
        connection,
        "GET",
        `/sites/${encodeURIComponent(connection.meta.siteId)}`
      ).catch(() => null);
      return (site?.locales?.secondary || []).filter((locale) => locale?.id && locale?.subdirectory);
    });

  /** @param {StatusError} error
   * @returns {never} */
  const scopeHint = (error) => {
    if (error?.status === 401 || error?.status === 403)
      error.message = "Reconnect Webflow and allow custom code so structured data can be added to pages.";
    throw error;
  };

  /** @param {WebflowConnection} connection */
  const scriptsPath = (connection) => `/sites/${encodeURIComponent(connection.meta.siteId)}/registered_scripts`;
  /** @param {WebflowConnection} connection
   * @returns {Promise<string | null>} */
  async function findJsonLdScriptId(connection) {
    const listed = await webflowJson(request, connection, "GET", scriptsPath(connection)).catch(scopeHint);
    const found = (listed?.registeredScripts || []).find(
      (item) => item.displayName === JSONLD_SCRIPT.displayName && item.version === JSONLD_SCRIPT.version
    );
    return found?.id || null;
  }

  /** @param {WebflowConnection} connection
   * @returns {Promise<string>} */
  async function jsonLdScriptId(connection) {
    const site = scriptsPath(connection);
    const found = await findJsonLdScriptId(connection);
    if (found) return found;
    const made = await webflowJson(request, connection, "POST", `${site}/inline`, JSONLD_SCRIPT).catch(scopeHint);
    return /** @type {string} @description Webflow answers a registered script with its id. */ (
      /** @type {WebflowAnswer} */ (made).id
    );
  }

  /** @param {WebflowConnection} connection
   * @param {WebflowTarget} target
   * @returns {Promise<WebflowScript[]>} */
  async function pageScripts(connection, target) {
    const data = await webflowJson(
      request,
      connection,
      "GET",
      `/pages/${encodeURIComponent(target.id)}/custom_code`
    ).catch(scopeHint);
    return data?.scripts || [];
  }

  /** @param {WebflowConnection} connection
   * @param {WebflowTarget} target
   * @param {string} id */
  async function readScriptJsonLd(connection, target, id) {
    const ours = (await pageScripts(connection, target)).find((item) => item.id === id);
    return nullable(ours?.attributes?.[WEBFLOW_JSONLD_ATTR]);
  }

  /** @param {WebflowConnection} connection
   * @param {WebflowTarget} target
   * @param {string} id
   * @param {string | null} jsonLd */
  async function writeScriptJsonLd(connection, target, id, jsonLd) {
    const before = await pageScripts(connection, target);
    if (jsonLd === null && !before.some((item) => item.id === id)) return;
    /** @type {WebflowScript[]} */
    const scripts = before
      .filter((item) => item.id !== id)
      .map(({ id: scriptId, location, version, attributes }) => ({
        id: scriptId,
        location,
        version,
        ...(attributes ? { attributes } : {})
      }));
    if (jsonLd !== null)
      scripts.push({
        id,
        location: "header",
        version: JSONLD_SCRIPT.version,
        attributes: { [WEBFLOW_JSONLD_ATTR]: jsonLd }
      });
    await webflowJson(request, connection, "PUT", `/pages/${encodeURIComponent(target.id)}/custom_code`, {
      scripts
    }).catch(scopeHint);
  }

  /** @param {WebflowConnection} connection
   * @param {WebflowTarget} target */
  const schemaPath = (connection, target) =>
    `${webflowHosts(connection).api}/beta/pages/${encodeURIComponent(target.id)}/schema-markup`;
  /** @param {StatusError} error
   * @returns {never} */
  const pageHint = (error) => {
    if (error?.status === 401)
      error.message = "Reconnect Webflow and allow page access so structured data can be written to pages.";
    throw error;
  };

  /** @param {WebflowConnection} connection */
  const legacyScriptId = (connection) => findJsonLdScriptId(connection).catch(() => null);

  /** @param {WebflowConnection} connection
   * @param {WebflowTarget} target
   * @returns {Promise<WebflowSchemaSplit | null>} */
  async function readNativeSchema(connection, target) {
    try {
      return splitWebflowSchema(await webflowJson(request, connection, "GET", schemaPath(connection, target)));
    } catch (caught) {
      const error = /** @type {StatusError} @description webflowJson throws Errors. */ (caught);
      if (!nativeUnavailable(error)) return pageHint(error);
      return null;
    }
  }

  /** @param {WebflowConnection} connection
   * @param {WebflowTarget} target
   * @returns {Promise<string | null>} */
  async function readJsonLd(connection, target) {
    const split = await readNativeSchema(connection, target);
    if (!split || split.raw !== null) {
      const registered = await findJsonLdScriptId(connection);
      return registered ? readScriptJsonLd(connection, target, registered) : null;
    }
    const ours = ourWebflowSchema(split);
    if (ours !== null) return ours;
    const legacy = await legacyScriptId(connection);
    return legacy ? readScriptJsonLd(connection, target, legacy).catch(() => null) : null;
  }

  /** @param {WebflowConnection} connection
   * @param {WebflowTarget} target
   * @param {string | null} jsonLd
   * @returns {Promise<void>} */
  async function writeJsonLd(connection, target, jsonLd) {
    const split = await readNativeSchema(connection, target);
    const viaScript = () => jsonLdScriptId(connection).then((id) => writeScriptJsonLd(connection, target, id, jsonLd));
    if (!split || split.raw !== null) return viaScript();
    if (jsonLd === null && !split.ours.length) {
      const legacy = await legacyScriptId(connection);
      if (legacy) await writeScriptJsonLd(connection, target, legacy, null);
      return;
    }
    try {
      await webflowJson(request, connection, "PUT", schemaPath(connection, target), {
        jsonLdSchema: mergeWebflowSchema(split, jsonLd)
      });
    } catch (caught) {
      const error = /** @type {StatusError} @description webflowJson throws Errors. */ (caught);
      if (!nativeUnavailable(error)) return pageHint(error);
      return viaScript();
    }
    const legacy = await legacyScriptId(connection);
    if (legacy) await writeScriptJsonLd(connection, target, legacy, null).catch(() => null);
  }

  /** @param {WebflowConnection} connection
   * @param {(WebflowTarget | null | undefined)[]} targets
   * @returns {Promise<PrecheckResult>} */
  async function publishCheck(connection, targets) {
    const items = targets.flatMap((target) => (target?.kind === "cms-item" ? [target] : []));
    for (const target of items) {
      if (hasUnpublishedEdits(await readItem(connection, target)))
        return {
          ok: false,
          code: "WEBFLOW_UNPUBLISHED_CHANGES",
          error:
            "This Webflow CMS item is a draft or has other unpublished changes. Publishing would push them live too. Apply without publishing, or confirm you want everything published."
        };
    }
    if (items.length && items.length === targets.length) return { ok: true };
    if (siteHasUnpublished(await readSite(connection))) {
      return {
        ok: false,
        code: "WEBFLOW_UNPUBLISHED_CHANGES",
        error:
          "This Webflow site has other unpublished changes. Publishing would push them live too. Apply without publishing, or confirm you want everything published."
      };
    }
    return { ok: true };
  }

  /** @param {WebflowConnection} connection
   * @param {(WebflowTarget | null | undefined)[]} targets */
  async function notePublishTime(connection, targets) {
    const pages = /** @type {WebflowUndoTarget[]} @description only the static targets are kept. */ (
      targets.filter((target) => target?.kind === "static")
    ).filter((target) => target.sitePublishedAt === undefined);
    if (!pages.length) return;
    const site = await readSite(connection).catch(() => null);
    if (site) for (const target of pages) target.sitePublishedAt = site.lastPublished ?? null;
  }

  /** @param {WebflowConnection} connection
   * @param {WebflowUndoTarget} target
   * @param {{ key: string, before: string | null, after: string | null }[]} changes */
  async function itemUndoLimit(connection, target, changes) {
    const live = await webflowJson(request, connection, "GET", `${itemPath(target)}/live`).catch((error) =>
      error.status === 404 ? null : cmsHint(error)
    );
    if (!live) return null;
    const keys = changes.map((change) => change.key);
    const values = cmsValues(live.fieldData || {}, target, keys);
    const ours = changes.filter((change) => sameFieldValue(change.key, values[change.key] ?? null, change.after));
    if (!ours.length) return null;
    const checked = publishHeld.get(target);
    if (checked === false) return null;
    const held = checked ?? hasUnpublishedEdits(await readItem(connection, target));
    if (target.published && !held) return null;
    return `Our change to the ${changedFields(ours)} is still live. Undo puts the old value back in Webflow but does not publish it, ${held ? "because publishing would also put your other unpublished changes live" : "because we did not publish this change"}. To finish, open "${target.label}" in the Webflow CMS and publish it when you are ready. Any other unpublished edits to that item go live with it.`;
  }

  /** @description Webflow's API has no published copy of a page's settings, so this works from the site's
   * publishing times: with nothing unpublished, the live page is what Webflow holds now.
   * @param {WebflowConnection} connection
   * @param {WebflowUndoTarget} target
   * @param {{ key: string, before: string | null, after: string | null }[]} changes
   * @param {() => Promise<FieldValues>} readHeld */
  async function pageUndoLimit(connection, target, changes, readHeld) {
    const checked = publishHeld.get(target);
    if (checked === false) return null;
    const site = await cached(undoSites, connection.id, () => readSite(connection));
    if (!site?.lastPublished) return null;
    if (!target.published && target.sitePublishedAt === site.lastPublished) return null;
    const unpublished = siteHasUnpublished(site);
    const blocked = checked ?? unpublished;
    if (target.published && !blocked) return null;
    if (!unpublished) {
      const held = await readHeld();
      if (!changes.some((change) => sameFieldValue(change.key, held[change.key] ?? null, change.after))) return null;
    }
    return `Our change to the ${changedFields(changes)} ${unpublished ? "may still be" : "is still"} live. Undo puts the old value back in Webflow but does not publish it, ${blocked ? "because publishing would also put your other unpublished changes live" : "because we did not publish this change"}. To finish, open your site in Webflow and click Publish when your own changes are ready to go live too.`;
  }

  return {
    provider: "webflow",
    label: "Webflow",
    /** @param {WebflowConnection} connection
     * @param {WebflowTarget | null | undefined} target
     * @returns {string[]} */
    supportedKeys: (connection, target) =>
      target?.kind === "static"
        ? target.localeId
          ? LOCALE_KEYS
          : KEYS
        : target?.kind === "cms-item"
          ? target.keys || []
          : [],
    /** @param {WebflowConnection} connection
     * @param {string} pageUrl
     * @returns {Promise<Resolved<WebflowTarget>>} */
    async resolve(connection, pageUrl) {
      const path = urlPath(pageUrl);
      const pages = await listPages(connection);
      const page = pages.find((item) => pagePath(item) === path && !item.archived);
      if (page) {
        return {
          ok: true,
          target: {
            id: String(page.id),
            kind: page.collectionId ? "collection-template" : "static",
            label: String(page.title || path).slice(0, 200),
            adminUrl: `${webflowHosts(connection).app}/dashboard/sites/${encodeURIComponent(connection.meta.shortName || "")}/general`
          }
        };
      }
      const [first, ...rest] = path.split("/").filter(Boolean);
      const locale = first
        ? (await secondaryLocales(connection)).find(
            (entry) =>
              String(entry.subdirectory)
                .replace(/^\/+|\/+$/g, "")
                .toLowerCase() === first.toLowerCase()
          )
        : null;
      if (locale) {
        const mainPath = rest.length ? `/${rest.join("/")}` : "/";
        const mainPage = pages.find((item) => pagePath(item) === mainPath && !item.archived && !item.collectionId);
        if (mainPage)
          return {
            ok: true,
            target: {
              id: String(mainPage.id),
              kind: "static",
              localeId: String(locale.id),
              label: `${String(mainPage.title || mainPath).slice(0, 180)} (${locale.subdirectory})`,
              adminUrl: `${webflowHosts(connection).app}/dashboard/sites/${encodeURIComponent(connection.meta.shortName || "")}/general`
            }
          };
        return {
          ok: false,
          reason: translatedPageReason(
            "Webflow",
            String(locale.tag || locale.subdirectory),
            "the Webflow Designer's Localization view"
          )
        };
      }
      const item = await resolveItem(connection, path, pages);
      if (item) return item;
      return { ok: false, reason: "This URL is not a Webflow page or CMS collection item on the connected site." };
    },
    /** @param {WebflowConnection} connection
     * @param {WebflowTarget} target
     * @param {string[]} keys
     * @returns {Promise<FieldValues>} */
    async read(connection, target, keys) {
      if (target.kind === "cms-item") return readCmsItem(connection, target, keys);
      let jsonLd = null;
      if (keys.includes("jsonLd")) {
        jsonLd = await readJsonLd(connection, target);
        if (keys.length === 1) return { jsonLd };
      }
      const page = await readPage(connection, target);
      /** @type {FieldValues} */
      const values = {
        title: nullable(page?.seo?.title),
        description: nullable(page?.seo?.description),
        "og:title": socialValue(page?.openGraph?.titleCopied, page?.openGraph?.title),
        "og:description": socialValue(page?.openGraph?.descriptionCopied, page?.openGraph?.description),
        jsonLd
      };
      return Object.fromEntries(keys.map((key) => [key, values[key] ?? null]));
    },
    /** @param {WebflowConnection} connection
     * @param {WebflowTarget} target
     * @param {FieldValues} values
     * @returns {Promise<void>} */
    async write(connection, target, values) {
      if (target.kind === "cms-item") return writeCmsItem(connection, target, values);
      if ("jsonLd" in values) {
        await writeJsonLd(connection, target, values.jsonLd);
        values = Object.fromEntries(Object.entries(values).filter(([key]) => key !== "jsonLd"));
        if (!Object.keys(values).length) return;
      }
      const page = await readPage(connection, target);
      const seo = { title: page?.seo?.title || "", description: page?.seo?.description || "" };
      const openGraph = {
        title: page?.openGraph?.title || "",
        titleCopied: Boolean(page?.openGraph?.titleCopied),
        description: page?.openGraph?.description || "",
        descriptionCopied: Boolean(page?.openGraph?.descriptionCopied)
      };
      if ("title" in values) seo.title = values.title ?? "";
      if ("description" in values) seo.description = values.description ?? "";
      if ("og:title" in values) {
        openGraph.title = values["og:title"] ?? "";
        openGraph.titleCopied = values["og:title"] === null;
      }
      if ("og:description" in values) {
        openGraph.description = values["og:description"] ?? "";
        openGraph.descriptionCopied = values["og:description"] === null;
      }
      await webflowJson(request, connection, "PUT", pageUrlPath(target), {
        ...(("title" in values || "description" in values) && { seo }),
        ...(("og:title" in values || "og:description" in values) && { openGraph })
      });
    },
    /** @param {WebflowConnection} connection
     * @param {WebflowTarget} target
     * @param {{ key: string, before: string | null, after: string | null }[]} changes */
    async undoLimit(connection, target, changes) {
      if (target.kind === "cms-item") return itemUndoLimit(connection, target, changes);
      if (target.kind !== "static") return null;
      const keys = changes.map((change) => change.key);
      return pageUndoLimit(connection, target, changes, () => this.read(connection, target, keys));
    },
    /** @param {WebflowConnection} connection
     * @param {PublishOptions} [options]
     * @param {(WebflowTarget | null | undefined)[]} [targets]
     * @returns {Promise<PrecheckResult>} */
    async precheck(connection, options = {}, targets = []) {
      if (!options.publish) await notePublishTime(connection, targets);
      undoSites.delete(connection.id);
      if (!options.publish || options.publishAll) return { ok: true };
      notePublishCheck(targets, true);
      const check = await publishCheck(connection, targets);
      notePublishCheck(targets, !check.ok);
      return check;
    },
    /** @param {WebflowConnection} connection
     * @param {(WebflowTarget | null | undefined)[]} [targets]
     * @param {PublishOptions} [options] */
    async afterApply(connection, targets = [], options = {}) {
      for (const target of targets) if (target) publishHeld.delete(target);
      undoSites.delete(connection.id);
      if (!options.publish) return { ok: true, published: false };
      if (!(/** @type {PublishOptions & { rollback?: boolean }} */ (options).rollback))
        for (const target of targets) if (target) /** @type {WebflowUndoTarget} */ (target).published = true;
      /** @type {Map<string | undefined, Set<string>>} */
      const items = new Map();
      for (const target of targets) {
        if (target?.kind !== "cms-item") continue;
        items.set(target.collectionId, new Set([...(items.get(target.collectionId) || []), target.id]));
      }
      for (const [collectionId, itemIds] of items)
        await webflowJson(
          request,
          connection,
          "POST",
          `/collections/${encodeURIComponent(String(collectionId))}/items/publish`,
          {
            itemIds: [...itemIds]
          }
        ).catch(cmsHint);
      if (items.size && targets.every((target) => target?.kind === "cms-item")) return { ok: true, published: true };
      const site = await readSite(connection);
      await webflowJson(request, connection, "POST", `/sites/${encodeURIComponent(connection.meta.siteId)}/publish`, {
        customDomains: (site?.customDomains || []).map((domain) => domain.id),
        publishToWebflowSubdomain: true
      });
      return { ok: true, published: true };
    }
  };
}
