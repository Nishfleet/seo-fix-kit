import { translatedPageReason } from "./locale.js";
import { ALT_KEYS, altSource, comparableHost, isAltKey } from "./ops.js";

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
export const webflowRegion = (connection) => (connection?.meta?.region === "eu" ? "eu" : "us");
export const webflowHosts = (connection) => WEBFLOW_HOSTS[webflowRegion(connection)];
const KEYS = ["title", "description", "og:title", "og:description", "jsonLd"];
const LOCALE_KEYS = ["title", "description", "og:title", "og:description"];
export const WEBFLOW_JSONLD_ATTR = "data-sfk-jsonld";
const JSONLD_SCRIPT = {
  displayName: "SEOFixKitJsonLd",
  version: "1.0.0",
  sourceCode: `(function(s){var j=s&&s.getAttribute("${"data-sfk-jsonld"}");if(!j)return;var t=document.createElement("script");t.type="application/ld+json";t.text=j;document.head.appendChild(t);})(document.currentScript);`
};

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
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(`Webflow: ${String(data?.message || `HTTP ${response.status}`).slice(0, 300)}`);
    error.status = response.status;
    throw error;
  }
  return data;
}

function pagePath(page = {}) {
  const raw = String(page.publishedPath ?? (page.slug ? `/${page.slug}` : "/"));
  return raw === "" ? "/" : raw.replace(/\/+$/, "") || "/";
}

function urlPath(pageUrl = "") {
  try {
    return new URL(pageUrl).pathname.replace(/\/+$/, "") || "/";
  } catch {
    return "";
  }
}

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

export function webflowCmsFieldMap(collection = {}) {
  const fields = (collection.fields || []).filter((field) => field?.slug && field.isEditable !== false);
  const map = {};
  for (const [key, names] of Object.entries(CMS_FIELDS)) {
    const types = key === "og:image" ? IMAGE_FIELD_TYPES : TEXT_FIELD_TYPES;
    for (const name of names) {
      const field = fields.find(
        (item) => types.has(item.type) && (item.slug === name || fieldKey(item.displayName) === name)
      );
      if (field) {
        map[key] = { slug: field.slug, name: String(field.displayName || field.slug), image: key === "og:image" };
        break;
      }
    }
  }
  const images = fields.filter((field) => ALT_FIELD_TYPES.has(field.type));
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

function itemImages(fieldData = {}, slugs = []) {
  const found = [];
  for (const slug of slugs) {
    const value = fieldData[slug];
    const list = Array.isArray(value) ? value : value ? [value] : [];
    list.forEach((image, index) => {
      if (image?.url) found.push({ slug, index, multi: Array.isArray(value), image });
    });
  }
  return found;
}

export const webflowFieldNote = (target = {}, key = "") => {
  if (target?.kind !== "cms-item") return "";
  const field = target.fields?.[isAltKey(key) ? ALT_KEYS : key];
  return field ? `CMS field: ${field.name}` : "";
};

const nullable = (value) => (value === undefined || value === null || value === "" ? null : String(value));

const nativeUnavailable = (error) =>
  error?.status === 501 || (error?.status >= 400 && error?.status < 500 && ![401, 429].includes(error.status));

export const WEBFLOW_SCHEMA_TAG = "seofixkit";
const GRAPH_TAG = `${WEBFLOW_SCHEMA_TAG}-graph`;
const isNode = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const withoutKeys = (node, keys) => Object.fromEntries(Object.entries(node).filter(([key]) => !keys.includes(key)));

function documentNodes(value) {
  if (Array.isArray(value)) return value.filter(isNode).flatMap(documentNodes);
  if (!isNode(value)) return [];
  if (!Array.isArray(value["@graph"])) return [withoutKeys(value, ["@context"])];
  const rest = withoutKeys(value, ["@context", "@graph"]);
  return [...value["@graph"].filter(isNode), ...(Object.keys(rest).length ? [rest] : [])];
}

export function splitWebflowSchema(data) {
  const schema = data?.jsonLdSchema;
  if (!isNode(schema)) return { raw: nullable(data?.rawJsonLdSchema), context: undefined, owner: [], ours: [] };
  const nodes = documentNodes(schema);
  const tagged = (node) => node["@index"] === WEBFLOW_SCHEMA_TAG || node["@index"] === GRAPH_TAG;
  return {
    raw: null,
    context: schema["@context"],
    owner: nodes.filter((node) => !tagged(node)),
    ours: nodes.filter(tagged)
  };
}

export function ourWebflowSchema(split) {
  if (!split.ours.length) return null;
  const context = split.ours[0]["@context"] ?? split.context;
  const nodes = split.ours.map((node) => withoutKeys(node, ["@index", "@context"]));
  if (nodes.length === 1 && split.ours[0]["@index"] === WEBFLOW_SCHEMA_TAG)
    return JSON.stringify({ ...(context === undefined ? {} : { "@context": context }), ...nodes[0] });
  return JSON.stringify({ ...(context === undefined ? {} : { "@context": context }), "@graph": nodes });
}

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

export function webflowSiteHosts(site = {}) {
  const hosts = (site.customDomains || []).map((domain) => comparableHost(domain.url || ""));
  if (site.shortName) hosts.push(comparableHost(`${site.shortName}.webflow.io`));
  return hosts.filter(Boolean);
}

export function createWebflowAdapter({ request }) {
  const pageLists = new Map();
  async function listPages(connection) {
    if (pageLists.has(connection.id)) return pageLists.get(connection.id);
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

  const cmsHint = (error) => {
    if (error?.status === 401 || error?.status === 403)
      error.message = "Reconnect Webflow and allow CMS access so collection item pages can be fixed.";
    throw error;
  };

  const cached = (cache, key, load) => {
    if (!cache.has(key)) {
      const pending = load();
      cache.set(key, pending);
      pending.catch(() => cache.delete(key));
    }
    return cache.get(key);
  };
  const collectionLists = new Map();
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
  const schemas = new Map();
  const collectionSchema = (connection, collectionId) =>
    cached(schemas, `${connection.id}:${collectionId}`, () =>
      webflowJson(request, connection, "GET", `/collections/${encodeURIComponent(collectionId)}`).catch(cmsHint)
    );
  const itemPath = (target) =>
    `/collections/${encodeURIComponent(target.collectionId)}/items/${encodeURIComponent(target.id)}`;
  const readItem = (connection, target) => webflowJson(request, connection, "GET", itemPath(target)).catch(cmsHint);

  async function findItem(connection, collectionId, slug) {
    const data = await webflowJson(
      request,
      connection,
      "GET",
      `/collections/${encodeURIComponent(collectionId)}/items?slug=${encodeURIComponent(slug)}&limit=100`
    ).catch(cmsHint);
    return (data?.items || []).find((item) => item?.fieldData?.slug === slug && !item.isArchived) || null;
  }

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
      const item = await findItem(connection, collection.id, slug);
      if (!item) continue;
      const fields = webflowCmsFieldMap(await collectionSchema(connection, collection.id));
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

  async function readCmsItem(connection, target, keys) {
    const data = (await readItem(connection, target))?.fieldData || {};
    const fields = target.fields || {};
    return Object.fromEntries(
      keys.map((key) => {
        if (isAltKey(key)) {
          const found = itemImages(data, fields[ALT_KEYS]?.slugs).find((entry) =>
            sameImage(entry.image.url, altSource(key))
          );
          return [key, found ? nullable(found.image.alt) : null];
        }
        const field = fields[key];
        if (!field) return [key, null];
        return [key, nullable(field.image ? data[field.slug]?.url : data[field.slug])];
      })
    );
  }

  async function writeCmsItem(connection, target, values) {
    const data = (await readItem(connection, target))?.fieldData || {};
    const fields = target.fields || {};
    const fieldData = {};
    for (const [key, value] of Object.entries(values)) {
      if (isAltKey(key)) {
        const found = itemImages(data, fields[ALT_KEYS]?.slugs).find((entry) =>
          sameImage(entry.image.url, altSource(key))
        );
        if (!found) throw new Error("This Webflow CMS item has no image field holding that image.");
        fieldData[found.slug] ??= structuredClone(data[found.slug]);
        const image = found.multi ? fieldData[found.slug][found.index] : fieldData[found.slug];
        image.alt = value ?? "";
        continue;
      }
      const field = fields[key];
      if (!field) throw new Error(`This Webflow collection has no field for the ${key}.`);
      fieldData[field.slug] = field.image ? (value === null ? null : { url: value }) : value;
    }
    await webflowJson(request, connection, "PATCH", itemPath(target), { fieldData }).catch(cmsHint);
  }

  const pageUrlPath = (target) =>
    `/pages/${encodeURIComponent(target.id)}${target.localeId ? `?localeId=${encodeURIComponent(target.localeId)}` : ""}`;
  const readPage = async (connection, target) => webflowJson(request, connection, "GET", pageUrlPath(target));

  const localeLists = new Map();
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

  const scopeHint = (error) => {
    if (error?.status === 401 || error?.status === 403)
      error.message = "Reconnect Webflow and allow custom code so structured data can be added to pages.";
    throw error;
  };

  const scriptsPath = (connection) => `/sites/${encodeURIComponent(connection.meta.siteId)}/registered_scripts`;
  async function findJsonLdScriptId(connection) {
    const listed = await webflowJson(request, connection, "GET", scriptsPath(connection)).catch(scopeHint);
    const found = (listed?.registeredScripts || []).find(
      (item) => item.displayName === JSONLD_SCRIPT.displayName && item.version === JSONLD_SCRIPT.version
    );
    return found?.id || null;
  }

  async function jsonLdScriptId(connection) {
    const site = scriptsPath(connection);
    const found = await findJsonLdScriptId(connection);
    if (found) return found;
    const made = await webflowJson(request, connection, "POST", `${site}/inline`, JSONLD_SCRIPT).catch(scopeHint);
    return made.id;
  }

  async function pageScripts(connection, target) {
    const data = await webflowJson(
      request,
      connection,
      "GET",
      `/pages/${encodeURIComponent(target.id)}/custom_code`
    ).catch(scopeHint);
    return data?.scripts || [];
  }

  async function readScriptJsonLd(connection, target, id) {
    const ours = (await pageScripts(connection, target)).find((item) => item.id === id);
    return nullable(ours?.attributes?.[WEBFLOW_JSONLD_ATTR]);
  }

  async function writeScriptJsonLd(connection, target, id, jsonLd) {
    const before = await pageScripts(connection, target);
    if (jsonLd === null && !before.some((item) => item.id === id)) return;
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

  const schemaPath = (connection, target) =>
    `${webflowHosts(connection).api}/beta/pages/${encodeURIComponent(target.id)}/schema-markup`;
  const pageHint = (error) => {
    if (error?.status === 401)
      error.message = "Reconnect Webflow and allow page access so structured data can be written to pages.";
    throw error;
  };

  const legacyScriptId = (connection) => findJsonLdScriptId(connection).catch(() => null);

  async function readNativeSchema(connection, target) {
    try {
      return splitWebflowSchema(await webflowJson(request, connection, "GET", schemaPath(connection, target)));
    } catch (error) {
      if (!nativeUnavailable(error)) return pageHint(error);
      return null;
    }
  }

  async function readJsonLd(connection, target) {
    const split = await readNativeSchema(connection, target);
    if (!split || split.raw !== null) return readScriptJsonLd(connection, target, await jsonLdScriptId(connection));
    const ours = ourWebflowSchema(split);
    if (ours !== null) return ours;
    const legacy = await legacyScriptId(connection);
    return legacy ? readScriptJsonLd(connection, target, legacy).catch(() => null) : null;
  }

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
    } catch (error) {
      if (!nativeUnavailable(error)) return pageHint(error);
      return viaScript();
    }
    const legacy = await legacyScriptId(connection);
    if (legacy) await writeScriptJsonLd(connection, target, legacy, null).catch(() => null);
  }

  return {
    provider: "webflow",
    label: "Webflow",
    supportedKeys: (connection, target) =>
      target?.kind === "static"
        ? target.localeId
          ? LOCALE_KEYS
          : KEYS
        : target?.kind === "cms-item"
          ? target.keys || []
          : [],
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
      const locale =
        first && rest.length
          ? (await secondaryLocales(connection)).find(
              (entry) =>
                String(entry.subdirectory)
                  .replace(/^\/+|\/+$/g, "")
                  .toLowerCase() === first.toLowerCase()
            )
          : null;
      if (locale) {
        const mainPath = `/${rest.join("/")}`;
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
    async read(connection, target, keys) {
      if (target.kind === "cms-item") return readCmsItem(connection, target, keys);
      let jsonLd = null;
      if (keys.includes("jsonLd")) {
        jsonLd = await readJsonLd(connection, target);
        if (keys.length === 1) return { jsonLd };
      }
      const page = await readPage(connection, target);
      const values = {
        title: nullable(page?.seo?.title),
        description: nullable(page?.seo?.description),
        "og:title": page?.openGraph?.titleCopied ? null : nullable(page?.openGraph?.title),
        "og:description": page?.openGraph?.descriptionCopied ? null : nullable(page?.openGraph?.description),
        jsonLd
      };
      return Object.fromEntries(keys.map((key) => [key, values[key] ?? null]));
    },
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
      await webflowJson(request, connection, "PUT", pageUrlPath(target), { seo, openGraph });
    },
    async precheck(connection, options = {}, targets = []) {
      if (!options.publish || options.publishAll) return { ok: true };
      if (targets.length && targets.every((target) => target?.kind === "cms-item")) return { ok: true };
      const site = await webflowJson(
        request,
        connection,
        "GET",
        `/sites/${encodeURIComponent(connection.meta.siteId)}`
      );
      const updated = Date.parse(site?.lastUpdated || "");
      const published = Date.parse(site?.lastPublished || "");
      if (Number.isFinite(updated) && (!Number.isFinite(published) || updated > published + 1000)) {
        return {
          ok: false,
          code: "WEBFLOW_UNPUBLISHED_CHANGES",
          error:
            "This Webflow site has other unpublished changes. Publishing would push them live too. Apply without publishing, or confirm you want everything published."
        };
      }
      return { ok: true };
    },
    async afterApply(connection, targets = [], options = {}) {
      if (!options.publish) return { ok: true, published: false };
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
          `/collections/${encodeURIComponent(collectionId)}/items/publish`,
          {
            itemIds: [...itemIds]
          }
        ).catch(cmsHint);
      if (items.size && targets.every((target) => target?.kind === "cms-item")) return { ok: true, published: true };
      const site = await webflowJson(
        request,
        connection,
        "GET",
        `/sites/${encodeURIComponent(connection.meta.siteId)}`
      );
      await webflowJson(request, connection, "POST", `/sites/${encodeURIComponent(connection.meta.siteId)}/publish`, {
        customDomains: (site?.customDomains || []).map((domain) => domain.id),
        publishToWebflowSubdomain: true
      });
      return { ok: true, published: true };
    }
  };
}
