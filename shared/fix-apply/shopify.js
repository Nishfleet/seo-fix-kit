export const SHOPIFY_API_VERSION = "2026-10";
import { ALT_KEYS, altSource, isAltKey, versionConflict } from "./ops.js";
import { LOCALE_SEGMENT, languageName, translatedPageReason } from "./locale.js";
/** @import { FetchLike, FieldValues, FixOpLike, HandEdit, Resolved, ShopifyAnswer, ShopifyConnection, ShopifyData, ShopifyMediaNode, ShopifyPath, ShopifyRedirect, ShopifyResourceNode, ShopifySiteTarget, ShopifyTarget, ShopifyTheme, ShopifyTranslatable, ShopifyUserError, StatusError } from "./platform-types.js" */

export const SHOPIFY_SCOPES = [
  "read_products",
  "write_products",
  "read_files",
  "write_files",
  "read_content",
  "write_content",
  "read_online_store_pages",
  "write_online_store_pages",
  "read_themes",
  "write_themes",
  "read_online_store_navigation",
  "write_online_store_navigation",
  "read_translations",
  "write_translations"
];
export const SHOPIFY_ROBOTS_FILE = "templates/robots.txt.liquid";
const RAW_OPEN = "{% raw %}";
const RAW_CLOSE = "{% endraw %}";

/** @param {unknown} text */
export function robotsLiquid(text) {
  return `${RAW_OPEN}\n${String(text).replace(/\{%\s*endraw\s*%\}/gi, "")}${RAW_CLOSE}\n`;
}

/** @param {unknown} source */
export function robotsFromLiquid(source) {
  const text = String(source ?? "");
  const trimmed = text.trim();
  const inner = trimmed.slice(RAW_OPEN.length, -RAW_CLOSE.length);
  if (trimmed.startsWith(RAW_OPEN) && trimmed.endsWith(RAW_CLOSE) && !/\{%-?\s*endraw/i.test(inner))
    return inner.replace(/^\n/, "");
  return text;
}

/** @description A value holding Liquid is the store's own template source, read from the theme, so undo writes it
 * back as it was. Wrapping it in raw would serve the Liquid code as the robots.txt.
 * @param {unknown} value */
const robotsFile = (value) => (/\{%|\{\{/.test(String(value)) ? String(value) : robotsLiquid(value));

const THEME_ROBOTS = `query { themes(first: 1, roles: [MAIN]) { nodes { id files(filenames: ["${SHOPIFY_ROBOTS_FILE}"], first: 1) { nodes { filename body { ... on OnlineStoreThemeFileBodyText { content } } } } } } }`;

export const SHOPIFY_THEME_EDIT_BLOCKED =
  "Shopify hasn't approved theme edits for SEO Fix Kit yet, so robots.txt can't be changed for you. Copy the text below into templates/robots.txt.liquid in your theme's code editor.";

/** @param {StatusError | null | undefined} error
 * @returns {never} */
export const themeScopeHint = (error) => {
  const message = String(error?.message || "");
  if (/scope/i.test(message) && !/exemption/i.test(message))
    throw new Error(
      "Approve SEO Fix Kit's updated permissions in your Shopify admin, then reconnect Shopify here, to change robots.txt."
    );
  if (/access|denied|exemption/i.test(message)) throw new Error(SHOPIFY_THEME_EDIT_BLOCKED);
  throw error;
};
export const SHOPIFY_INDEX_NOW_PREFIX = "https://seofixkit.com/indexnow/";
const INDEX_NOW_REDIRECTS = `query($query: String!) { urlRedirects(first: 20, query: $query) { nodes { id path target } } }`;
/** @param {StatusError | null | undefined} error
 * @returns {never} */
const navigationScopeHint = (error) => {
  if (/access|scope|denied/i.test(String(error?.message || "")))
    throw new Error(
      "Approve SEO Fix Kit's updated permissions in your Shopify admin, then reconnect Shopify here, to add URL redirects."
    );
  throw error;
};
export const SHOPIFY_EMBED_HANDLE = "json-ld";
const PATH_REDIRECTS = `query($query: String!) { urlRedirects(first: 5, query: $query) { nodes { id path target } } }`;
const SITE_KIND = "site";
const TRANSLATED_KIND = "translated";
/** @type {Record<string, string>} */
const TRANSLATION_KEYS = { title: "meta_title", description: "meta_description" };
const TRANSLATABLE = `query($id: ID!, $locale: String!) { translatableResource(resourceId: $id) { translatableContent { key value digest } translations(locale: $locale) { key value } } }`;
/** @param {StatusError | null | undefined} error
 * @returns {never} */
const translationScopeHint = (error) => {
  if (/access|scope|denied/i.test(String(error?.message || "")))
    throw new Error(
      "Approve SEO Fix Kit's updated permissions in your Shopify admin, then reconnect Shopify here, to change translated pages."
    );
  throw error;
};

export function shopifyRedirectPath(pageUrl = "") {
  const path = new URL(pageUrl).pathname;
  return path.length > 1 ? path.replace(/\/+$/, "") : "/";
}

/** @param {string} value
 * @param {string} pageUrl */
function shopifyRedirectTarget(value, pageUrl) {
  const url = new URL(value, pageUrl);
  return url.origin === new URL(pageUrl).origin ? `${url.pathname}${url.search}${url.hash}` : url.href;
}

/** @param {ShopifyConnection} connection
 * @param {string} pageUrl
 * @returns {ShopifyTarget} */
const siteTarget = (connection, pageUrl) => ({
  id: "site",
  kind: SITE_KIND,
  label: shopifyRedirectPath(pageUrl),
  adminUrl: `https://${connection.meta.shop}/admin/online_store/redirects`,
  pageUrl
});

/** @description siteTarget is the only maker of a site target, and it always sets pageUrl.
 * @param {ShopifyTarget} target
 * @returns {target is ShopifySiteTarget} */
const isSiteTarget = (target) => target.kind === SITE_KIND;

const SHOP_DOMAIN = /^[a-z0-9][a-z0-9-]{0,60}\.myshopify\.com$/;

/** @type {Record<string, { namespace: string, key: string, type: string }>} */
const METAFIELDS = {
  title: { namespace: "global", key: "title_tag", type: "single_line_text_field" },
  description: { namespace: "global", key: "description_tag", type: "single_line_text_field" },
  jsonLd: { namespace: "seofixkit", key: "json_ld", type: "multi_line_text_field" },
  robots: { namespace: "seo", key: "hidden", type: "number_integer" }
};

/** @type {Record<string, string>} */
const RESOURCE_QUERIES = {
  product: `query($handle: String!) { item: productByIdentifier(identifier: { handle: $handle }) { id title } }`,
  collection: `query($handle: String!) { item: collectionByIdentifier(identifier: { handle: $handle }) { id title } }`,
  page: `query($query: String!) { items: pages(first: 1, query: $query) { nodes { id title handle } } }`,
  article: `query($query: String!) { items: articles(first: 5, query: $query) { nodes { id title handle blog { handle } } } }`
};

/** @type {Record<string, string>} */
const ADMIN_PATHS = { product: "products", collection: "collections", page: "pages", article: "articles" };

/** @param {unknown} value */
export function scriptSafeJson(value) {
  return String(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
}

export function shopifyImageStem(src = "") {
  let path;
  try {
    path = new URL(src, "https://cdn.shopify.com/").pathname;
  } catch {
    return "";
  }
  const file = decodeURIComponent(path.split("/").pop() || "").toLowerCase();
  const dot = file.lastIndexOf(".");
  const stem = dot > 0 ? file.slice(0, dot) : file;
  return stem
    .replace(/_(\d+x\d*|x\d+|pico|icon|thumb|small|compact|medium|large|grande|original|master)(@\dx)?$/, "")
    .replace(/_(crop_)?(top|center|bottom|left|right)$/, "");
}

const PRODUCT_MEDIA = `query($id: ID!) { node(id: $id) { ... on Product { media(first: 100) { nodes { ... on MediaImage { id alt image { url } } } } } } }`;

export function normalizeShopDomain(value = "") {
  const text = String(value || "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "");
  const shop = text.endsWith(".myshopify.com") ? text : `${text}.myshopify.com`;
  return SHOP_DOMAIN.test(shop) ? shop : "";
}

/** @param {string} [pageUrl]
 * @returns {ShopifyPath | null} */
export function shopifyPathTarget(pageUrl = "") {
  let path;
  try {
    path = decodeURIComponent(new URL(pageUrl).pathname);
  } catch {
    return null;
  }
  const parts = path.split("/").filter(Boolean);
  const locale =
    parts.length > 1 && LOCALE_SEGMENT.test(parts[0])
      ? /** @type {string} @description parts has more than one entry here, so shift returns one. */ (
          parts.shift()
        ).toLowerCase()
      : null;
  const found = shopifyResource(parts);
  return found && locale ? { ...found, locale } : found;
}

/** @param {string[]} parts
 * @returns {ShopifyPath | null} */
function shopifyResource(parts) {
  if (parts[0] === "collections" && parts[2] === "products" && parts[3]) return { kind: "product", handle: parts[3] };
  if (parts[0] === "products" && parts[1] && parts.length === 2) return { kind: "product", handle: parts[1] };
  if (parts[0] === "collections" && parts[1] && parts.length === 2) return { kind: "collection", handle: parts[1] };
  if (parts[0] === "pages" && parts[1] && parts.length === 2) return { kind: "page", handle: parts[1] };
  if (parts[0] === "blogs" && parts[1] && parts[2] && parts.length === 3) {
    return { kind: "article", handle: parts[2], blog: parts[1] };
  }
  if (!parts.length) return { kind: "home" };
  return null;
}

/** @param {FetchLike} request
 * @param {{ meta: { shop: string }, credentials: { accessToken: string } }} connection
 * @param {string} query
 * @param {Record<string, unknown>} [variables]
 * @returns {Promise<ShopifyData>} */
export async function shopifyGraphql(request, connection, query, variables = {}) {
  const response = await request(`https://${connection.meta.shop}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json",
      "x-shopify-access-token": connection.credentials.accessToken
    },
    body: JSON.stringify({ query, variables })
  });
  const data = /** @type {ShopifyAnswer | null} @description parsed JSON, read defensively below. */ (
    await response.json().catch(() => null)
  );
  if (!response.ok || data?.errors?.length) {
    const errors = data?.errors;
    const message =
      (typeof errors === "string" ? undefined : errors?.[0]?.message) || errors || `HTTP ${response.status}`;
    /** @type {StatusError} */
    const error = new Error(`Shopify: ${String(message).slice(0, 300)}`);
    const throttled = typeof errors !== "string" && errors?.[0]?.extensions?.code === "THROTTLED";
    error.status = throttled ? 429 : response.status;
    throw error;
  }
  return /** @type {ShopifyData} @description an ok answer without errors carries data. */ (data?.data);
}

/** @param {ShopifyUserError[] | null | undefined} errors */
function throwUserErrors(errors) {
  if (errors?.length)
    throw new Error(
      `Shopify: ${errors
        .map((item) => item.message)
        .join("; ")
        .slice(0, 300)}`
    );
}

/** @typedef {{ type?: string, digest?: string | null }} MetafieldVersion digest is null when the field did not exist */

/** @param {{ request: FetchLike, themeWrites?: boolean, translationWrites?: boolean }} options */
export function createShopifyAdapter({ request, themeWrites = false, translationWrites = false }) {
  /** @type {WeakMap<ShopifyTarget, Record<string, MetafieldVersion>>} what read saw, per target and key */
  const seen = new WeakMap();
  /** @type {Map<string, Set<MetafieldVersion>>} the same records by resource and key, as two addresses can be one resource */
  const held = new Map();
  /** @type {WeakSet<ShopifyTarget>} targets whose last read found no redirect on the path */
  const noRedirect = new WeakSet();
  /** @param {ShopifyTarget} target
   * @param {string} key
   * @param {string | null | undefined} from
   * @param {string | null | undefined} to */
  const moveDigest = (target, key, from, to) => {
    if (from === undefined) return;
    for (const record of held.get(`${target.id}|${key}`) || []) if (record.digest === from) record.digest = to;
  };
  /** @param {ShopifyConnection} connection
   * @param {ShopifyPath} parsed */
  const canTranslate = (connection, parsed) =>
    translationWrites &&
    parsed.kind !== "home" &&
    /^[a-z]{2}$/.test(String(parsed.locale)) &&
    !(connection.meta?.missingScopes || []).some((scope) => /translations$/.test(scope));
  return {
    provider: "shopify",
    label: "Shopify",
    /** @param {FixOpLike} op
     * @param {ShopifyTarget | null | undefined} target
     * @returns {HandEdit | null} */
    handEdit: (op, target) =>
      target?.kind === TRANSLATED_KIND
        ? {
            reason:
              target.writable && TRANSLATION_KEYS[op.key]
                ? `Shopify has no main-language SEO ${op.key === "title" ? "title" : "description"} for "${target.name}" to translate yet. Set it in Shopify first, or add the ${languageName(target.locale || "")} text in Translate & Adapt.`
                : translatedPageReason("Shopify", target.locale || "", "Translate & Adapt"),
            ...(typeof op.value === "string" ? { copyText: op.value } : {}),
            editUrl: target.adminUrl
          }
        : target?.kind === "theme" && op.key === "robotsTxt" && typeof op.value === "string"
          ? { reason: SHOPIFY_THEME_EDIT_BLOCKED, copyText: robotsLiquid(op.value), editUrl: target.adminUrl }
          : null,
    /** @param {ShopifyConnection} connection
     * @param {ShopifyTarget | null | undefined} target
     * @returns {string[]} */
    supportedKeys: (connection, target) =>
      target?.kind === TRANSLATED_KIND
        ? target.writable
          ? target.sources || []
          : []
        : target?.kind === "theme"
          ? themeWrites
            ? ["robotsTxt", "indexNowKey"]
            : ["indexNowKey"]
          : target?.kind === SITE_KIND
            ? ["redirect"]
            : target?.kind === "home"
              ? []
              : target?.kind === "product"
                ? [...Object.keys(METAFIELDS), ALT_KEYS]
                : Object.keys(METAFIELDS),
    /** @param {ShopifyConnection} connection
     * @param {string} pageUrl
     * @returns {Promise<Resolved<ShopifyTarget>>} */
    async resolve(connection, pageUrl) {
      if (new URL(pageUrl).pathname === "/robots.txt")
        return {
          ok: true,
          target: {
            id: "robots",
            kind: "theme",
            label: "robots.txt",
            adminUrl: `https://${connection.meta.shop}/admin/themes/current/editor`
          }
        };
      const parsed = shopifyPathTarget(pageUrl);
      if (!parsed) return { ok: true, target: siteTarget(connection, pageUrl) };
      /** @returns {Resolved<ShopifyTarget>} */
      const handEditOnly = () => ({
        ok: true,
        target: {
          id: `${parsed.locale}:${parsed.kind}:${parsed.handle || ""}`,
          kind: TRANSLATED_KIND,
          locale: parsed.locale,
          label: shopifyRedirectPath(pageUrl),
          adminUrl: `https://${connection.meta.shop}/admin/apps/translate-and-adapt`
        }
      });
      if (parsed.locale && !canTranslate(connection, parsed)) return handEditOnly();
      if (parsed.kind === "home") {
        return {
          ok: true,
          target: {
            id: "home",
            kind: "home",
            label: "Home page",
            adminUrl: `https://${connection.meta.shop}/admin/online_store/preferences`
          }
        };
      }
      /** @type {ShopifyResourceNode | null} */
      let node;
      if (parsed.kind === "product" || parsed.kind === "collection") {
        const data = await shopifyGraphql(request, connection, RESOURCE_QUERIES[parsed.kind], {
          handle: parsed.handle
        });
        node = data?.item || null;
      } else {
        const data = await shopifyGraphql(request, connection, RESOURCE_QUERIES[parsed.kind], {
          query: `handle:'${String(parsed.handle).replace(/['\\]/g, "")}'`
        });
        const nodes = data?.items?.nodes || [];
        node =
          nodes.find((item) => item.handle === parsed.handle && (!parsed.blog || item.blog?.handle === parsed.blog)) ||
          null;
      }
      if (!node?.id) return parsed.locale ? handEditOnly() : { ok: true, target: siteTarget(connection, pageUrl) };
      const numericId = String(node.id).split("/").pop();
      if (parsed.locale) {
        const { translatableContent = [] } = await this.translations(connection, {
          id: node.id,
          locale: parsed.locale
        });
        return {
          ok: true,
          target: {
            id: node.id,
            kind: TRANSLATED_KIND,
            locale: parsed.locale,
            writable: true,
            name: String(node.title || parsed.handle).slice(0, 190),
            sources: Object.keys(TRANSLATION_KEYS).filter((key) =>
              translatableContent.some((item) => item.key === TRANSLATION_KEYS[key] && item.digest)
            ),
            label: `${String(node.title || parsed.handle).slice(0, 190)} (${parsed.locale})`,
            adminUrl: `https://${connection.meta.shop}/admin/apps/translate-and-adapt`
          }
        };
      }
      return {
        ok: true,
        target: {
          id: node.id,
          kind: parsed.kind,
          label: String(node.title || parsed.handle).slice(0, 200),
          adminUrl: `https://${connection.meta.shop}/admin/${ADMIN_PATHS[parsed.kind]}/${numericId}`
        }
      };
    },
    /** @param {ShopifyConnection} connection
     * @param {{ id: string, locale?: string }} target
     * @returns {Promise<ShopifyTranslatable>} */
    async translations(connection, target) {
      const data = await shopifyGraphql(request, connection, TRANSLATABLE, {
        id: target.id,
        locale: target.locale
      }).catch(translationScopeHint);
      return data?.translatableResource || {};
    },
    /** @param {ShopifyConnection} connection
     * @param {ShopifyTarget} target
     * @param {string[]} keys
     * @returns {Promise<FieldValues>} */
    async read(connection, target, keys) {
      if (target.kind === TRANSLATED_KIND) {
        const { translations = [] } = await this.translations(connection, target);
        return Object.fromEntries(
          keys.map((key) => [
            key,
            translations.find((item) => item.key === TRANSLATION_KEYS[key] && item.value)?.value ?? null
          ])
        );
      }
      if (isSiteTarget(target)) {
        if (!keys.includes("redirect")) return {};
        const found = await this.pathRedirect(connection, target);
        if (found) noRedirect.delete(target);
        else noRedirect.add(target);
        return { redirect: found ? new URL(found.target, target.pageUrl).href : null };
      }
      if (target.kind === "theme") {
        /** @type {FieldValues} */
        const values = {};
        if (keys.includes("robotsTxt")) {
          const theme = await this.mainTheme(connection);
          const content = theme.files?.nodes?.[0]?.body?.content;
          if (theme.files?.nodes?.length && typeof content !== "string")
            throw new Error("Shopify did not return the text of robots.txt.liquid.");
          values.robotsTxt = typeof content === "string" ? robotsFromLiquid(content) : null;
        }
        if (keys.includes("indexNowKey")) {
          const [found] = await this.indexNowRedirects(connection);
          values.indexNowKey = found ? found.path.slice(1, -4) : null;
        }
        return values;
      }
      const values = await this.readMetafields(connection, target, keys);
      const altKeys = keys.filter(isAltKey);
      if (altKeys.length) {
        const media = await productMedia(request, connection, target);
        for (const key of altKeys) {
          const found = matchingImage(media, altSource(key));
          values[key] = found ? found.alt : null;
        }
      }
      return values;
    },
    /** @param {ShopifyConnection} connection
     * @returns {Promise<ShopifyRedirect[]>} */
    async indexNowRedirects(connection) {
      const data = await shopifyGraphql(request, connection, INDEX_NOW_REDIRECTS, {
        query: `target:${SHOPIFY_INDEX_NOW_PREFIX}*`
      }).catch(navigationScopeHint);
      return (data?.urlRedirects?.nodes || []).filter(
        (node) =>
          String(node.target || "").startsWith(SHOPIFY_INDEX_NOW_PREFIX) &&
          /^\/[A-Za-z0-9-]{8,128}\.txt$/.test(node.path)
      );
    },
    /** @param {ShopifyConnection} connection
     * @param {ShopifySiteTarget} target
     * @returns {Promise<ShopifyRedirect | null>} */
    async pathRedirect(connection, target) {
      const path = shopifyRedirectPath(target.pageUrl);
      const data = await shopifyGraphql(request, connection, PATH_REDIRECTS, {
        query: `path:'${path.replace(/['\\]/g, "")}'`
      }).catch(navigationScopeHint);
      const nodes = data?.urlRedirects?.nodes || [];
      return (
        nodes.find((node) => node.path === path) ||
        nodes.find((node) => String(node.path || "").toLowerCase() === path.toLowerCase()) ||
        null
      );
    },
    /** @param {ShopifyConnection} connection
     * @param {ShopifySiteTarget} target
     * @param {string | null | undefined} value
     * @description Creating is the one redirect write Shopify guards: it refuses a path that got a redirect since it
     * was read. */
    async writeRedirect(connection, target, value) {
      const creating = Boolean(value) && noRedirect.has(target);
      const found = creating ? null : await this.pathRedirect(connection, target);
      if (!value) {
        if (!found) return;
        const removed = await shopifyGraphql(
          request,
          connection,
          `mutation($id: ID!) { result: urlRedirectDelete(id: $id) { userErrors { field message } } }`,
          { id: found.id }
        ).catch(navigationScopeHint);
        throwUserErrors(removed?.result?.userErrors);
        return;
      }
      const redirectTarget = shopifyRedirectTarget(value, target.pageUrl);
      const data = found
        ? await shopifyGraphql(
            request,
            connection,
            `mutation($id: ID!, $urlRedirect: UrlRedirectInput!) { result: urlRedirectUpdate(id: $id, urlRedirect: $urlRedirect) { userErrors { field message } } }`,
            { id: found.id, urlRedirect: { path: found.path, target: redirectTarget } }
          ).catch(navigationScopeHint)
        : await shopifyGraphql(
            request,
            connection,
            `mutation($urlRedirect: UrlRedirectInput!) { result: urlRedirectCreate(urlRedirect: $urlRedirect) { userErrors { field message } } }`,
            { urlRedirect: { path: shopifyRedirectPath(target.pageUrl), target: redirectTarget } }
          ).catch(navigationScopeHint);
      if (creating && data?.result?.userErrors?.some((item) => /taken|already/i.test(String(item.message)))) {
        const theirs = await this.pathRedirect(connection, target);
        if (theirs?.target === redirectTarget) return;
        if (theirs) throw versionConflict("Shopify has a new redirect on this path.");
      }
      throwUserErrors(data?.result?.userErrors);
    },
    /** @param {ShopifyConnection} connection
     * @returns {Promise<ShopifyTheme>} */
    async mainTheme(connection) {
      const data = await shopifyGraphql(request, connection, THEME_ROBOTS).catch(themeScopeHint);
      const theme = data?.themes?.nodes?.[0];
      if (!theme?.id) throw new Error("Shopify has no published theme.");
      return theme;
    },
    /** @param {ShopifyConnection} connection
     * @param {ShopifyTarget} target
     * @param {string[]} keys
     * @returns {Promise<FieldValues>} */
    async readMetafields(connection, target, keys) {
      const wanted = keys.filter((key) => METAFIELDS[key]);
      if (!wanted.length) return {};
      const selections = wanted
        .map(
          (key, index) =>
            `f${index}: metafield(namespace: "${METAFIELDS[key].namespace}", key: "${METAFIELDS[key].key}") { value type compareDigest }`
        )
        .join(" ");
      const data = await shopifyGraphql(
        request,
        connection,
        `query($id: ID!) { node(id: $id) { ... on HasMetafields { ${selections} } } }`,
        { id: target.id }
      );
      const known = seen.get(target) || {};
      /** @type {FieldValues} */
      const values = {};
      wanted.forEach((key, index) => {
        const field = data?.node?.[`f${index}`];
        const record = { type: field?.type || known[key]?.type, digest: field ? field.compareDigest : null };
        known[key] = record;
        const name = `${target.id}|${key}`;
        held.set(name, (held.get(name) || new Set()).add(record));
        values[key] =
          key === "robots"
            ? String(field?.value || "") === "1"
              ? "noindex, nofollow"
              : null
            : field?.value
              ? String(field.value)
              : null;
      });
      seen.set(target, known);
      return values;
    },
    /** @param {ShopifyConnection} connection
     * @param {ShopifyTarget} target
     * @param {FieldValues} values */
    async writeTranslations(connection, target, values) {
      const { translatableContent = [] } = await this.translations(connection, target);
      /** @type {{ locale: string | undefined, key: string, value: string, translatableContentDigest: string }[]} */
      const register = [];
      /** @type {string[]} */
      const remove = [];
      for (const [key, value] of Object.entries(values)) {
        const field = TRANSLATION_KEYS[key];
        if (!field) throw new Error(`Shopify cannot translate ${key}.`);
        if (value === null) {
          remove.push(field);
          continue;
        }
        const source = translatableContent.find((item) => item.key === field && item.digest);
        if (!source)
          throw new Error(
            `Set the main-language SEO ${key === "title" ? "title" : "description"} in Shopify first, then add its translation.`
          );
        register.push({
          locale: target.locale,
          key: field,
          value: String(value),
          translatableContentDigest: /** @type {string} @description found with a truthy digest just above. */ (
            source.digest
          )
        });
      }
      if (register.length) {
        const data = await shopifyGraphql(
          request,
          connection,
          `mutation($id: ID!, $translations: [TranslationInput!]!) { result: translationsRegister(resourceId: $id, translations: $translations) { userErrors { field message } } }`,
          { id: target.id, translations: register }
        ).catch(translationScopeHint);
        throwUserErrors(data?.result?.userErrors);
      }
      if (remove.length) {
        const data = await shopifyGraphql(
          request,
          connection,
          `mutation($id: ID!, $keys: [String!]!, $locales: [String!]!) { result: translationsRemove(resourceId: $id, translationKeys: $keys, locales: $locales) { userErrors { field message } } }`,
          { id: target.id, keys: remove, locales: [target.locale] }
        ).catch(translationScopeHint);
        throwUserErrors(data?.result?.userErrors);
      }
    },
    /** @param {ShopifyConnection} connection
     * @param {ShopifyTarget} target
     * @param {FieldValues} values
     * @returns {Promise<void>}
     * @description metafieldsSet compares the digests and writes all or nothing, so it goes before the deletes and the
     * image alt text, which take no version: a refusal leaves the page untouched. */
    async write(connection, target, values) {
      if (target.kind === TRANSLATED_KIND) return this.writeTranslations(connection, target, values);
      if (isSiteTarget(target)) {
        for (const key of Object.keys(values)) if (key !== "redirect") throw new Error(`Shopify cannot set ${key}.`);
        if ("redirect" in values) await this.writeRedirect(connection, target, values.redirect);
        return;
      }
      if (target.kind === "theme" && "indexNowKey" in values) {
        for (const found of await this.indexNowRedirects(connection)) {
          const removed = await shopifyGraphql(
            request,
            connection,
            `mutation($id: ID!) { result: urlRedirectDelete(id: $id) { userErrors { field message } } }`,
            { id: found.id }
          ).catch(navigationScopeHint);
          throwUserErrors(removed?.result?.userErrors);
        }
        if (values.indexNowKey) {
          const key = values.indexNowKey;
          const made = await shopifyGraphql(
            request,
            connection,
            `mutation($urlRedirect: UrlRedirectInput!) { result: urlRedirectCreate(urlRedirect: $urlRedirect) { userErrors { field message } } }`,
            { urlRedirect: { path: `/${key}.txt`, target: `${SHOPIFY_INDEX_NOW_PREFIX}${key}.txt` } }
          ).catch(navigationScopeHint);
          throwUserErrors(made?.result?.userErrors);
        }
        if (!("robotsTxt" in values)) return;
      }
      if (target.kind === "theme") {
        const theme = await this.mainTheme(connection);
        const data =
          values.robotsTxt === null
            ? await shopifyGraphql(
                request,
                connection,
                `mutation($themeId: ID!, $files: [String!]!) { result: themeFilesDelete(themeId: $themeId, files: $files) { userErrors { field message } } }`,
                { themeId: theme.id, files: [SHOPIFY_ROBOTS_FILE] }
              ).catch(themeScopeHint)
            : await shopifyGraphql(
                request,
                connection,
                `mutation($themeId: ID!, $files: [OnlineStoreThemeFilesUpsertFileInput!]!) { result: themeFilesUpsert(themeId: $themeId, files: $files) { userErrors { field message } } }`,
                {
                  themeId: theme.id,
                  files: [
                    { filename: SHOPIFY_ROBOTS_FILE, body: { type: "TEXT", value: robotsFile(values.robotsTxt) } }
                  ]
                }
              ).catch(themeScopeHint);
        throwUserErrors(data?.result?.userErrors);
        return;
      }
      const known = seen.get(target) || {};
      /** @type {{ ownerId: string, namespace: string, key: string, type: string, value: string, compareDigest?: string | null }[]} */
      const set = [];
      /** @type {{ ownerId: string, namespace: string, key: string }[]} */
      const remove = [];
      const alts = Object.entries(values).filter(([key]) => isAltKey(key));
      /** @type {{ id: string, alt: string }[]} */
      let files = [];
      if (alts.length) {
        const media = await productMedia(request, connection, target);
        files = alts.map(([key, value]) => {
          const found = matchingImage(media, altSource(key));
          if (!found) throw new Error("Shopify has no single product image with that address.");
          return { id: found.id, alt: value ?? "" };
        });
      }
      /** @type {string[]} */
      const setKeys = [];
      /** @type {string[]} */
      const removeKeys = [];
      for (const [key, value] of Object.entries(values)) {
        if (isAltKey(key)) continue;
        const field = METAFIELDS[key];
        if (!field) throw new Error(`Shopify cannot set ${key}.`);
        if (key === "robots") {
          if (value !== null && /nofollow/.test(value) && !/noindex/.test(value))
            throw new Error("Shopify can hide a page from search engines (noindex) but not set nofollow on its own.");
        }
        if (value === null || (key === "robots" && !/noindex/.test(value))) {
          removeKeys.push(key);
          remove.push({ ownerId: target.id, namespace: field.namespace, key: field.key });
          continue;
        }
        const digest = known[key]?.digest;
        setKeys.push(key);
        set.push({
          ownerId: target.id,
          namespace: field.namespace,
          key: field.key,
          type: key === "robots" ? field.type : known[key]?.type || field.type,
          value: key === "robots" ? "1" : key === "jsonLd" ? scriptSafeJson(value) : String(value),
          ...(digest !== undefined && { compareDigest: digest })
        });
      }
      if (set.length) {
        const data = await shopifyGraphql(
          request,
          connection,
          `mutation($metafields: [MetafieldsSetInput!]!) { metafieldsSet(metafields: $metafields) { metafields { namespace key compareDigest } userErrors { field message code } } }`,
          { metafields: set }
        );
        const errors = data?.metafieldsSet?.userErrors;
        if (errors?.some((item) => item.code === "STALE_OBJECT"))
          throw versionConflict("Shopify says this field changed since it was read.");
        throwUserErrors(errors);
        for (const key of setKeys) {
          const stored = data?.metafieldsSet?.metafields?.find(
            (item) => item.namespace === METAFIELDS[key].namespace && item.key === METAFIELDS[key].key
          );
          if (stored) moveDigest(target, key, known[key]?.digest, stored.compareDigest);
        }
      }
      if (remove.length) {
        const data = await shopifyGraphql(
          request,
          connection,
          `mutation($metafields: [MetafieldIdentifierInput!]!) { metafieldsDelete(metafields: $metafields) { userErrors { field message } } }`,
          { metafields: remove }
        );
        throwUserErrors(data?.metafieldsDelete?.userErrors);
        for (const key of removeKeys) moveDigest(target, key, known[key]?.digest, null);
      }
      if (files.length) {
        const data = await shopifyGraphql(
          request,
          connection,
          `mutation($files: [FileUpdateInput!]!) { fileUpdate(files: $files) { userErrors { field message } } }`,
          { files }
        );
        throwUserErrors(data?.fileUpdate?.userErrors);
      }
    }
  };
}

/** @param {FetchLike} request
 * @param {ShopifyConnection} connection
 * @param {ShopifyTarget} target
 * @returns {Promise<{ id: string, alt: string | null, url: string }[]>} */
async function productMedia(request, connection, target) {
  const data = await shopifyGraphql(request, connection, PRODUCT_MEDIA, { id: target.id });
  return (data?.node?.media?.nodes || [])
    .filter(
      /** @param {ShopifyMediaNode | null} item
       * @returns {item is ShopifyMediaNode & { id: string, image: { url: string } }} */
      (item) => Boolean(item?.id && item.image?.url)
    )
    .map((item) => ({ id: item.id, alt: item.alt ? String(item.alt) : null, url: item.image.url }));
}

/** @param {string} src */
const imageName = (src) => {
  try {
    return decodeURIComponent(new URL(src, "https://cdn.shopify.com/").pathname.split("/").pop() || "").toLowerCase();
  } catch {
    return "";
  }
};

/** @description shirt.jpg, shirt.png and shirt_large.jpg can be three different uploads, so the closest name wins and
 * a tie matches nothing: the wrong picture's alt text is never changed.
 * @template {{ url: string }} Image
 * @param {Image[]} media
 * @param {string} src
 * @returns {Image | null} */
function matchingImage(media, src) {
  const name = imageName(src);
  const stem = shopifyImageStem(src);
  /** @param {string} file */
  const sized = (file) => `${shopifyImageStem(file)}${file.slice(file.lastIndexOf("."))}`;
  /** @type {((file: string) => boolean)[]} */
  const rules = [
    (file) => file === name,
    (file) => sized(file) === sized(name),
    (file) => shopifyImageStem(file) === stem
  ];
  for (const rule of rules) {
    const found = media.filter((item) => rule(imageName(item.url)));
    if (found.length) return found.length === 1 ? found[0] : null;
  }
  return null;
}

/** @param {FetchLike} request
 * @param {{ meta: { shop: string }, credentials: { accessToken: string } }} connection */
export async function shopifyShopInfo(request, connection) {
  const data = await shopifyGraphql(
    request,
    connection,
    `query { shop { name email myshopifyDomain primaryDomain { host } } }`
  );
  return {
    name: String(data?.shop?.name || ""),
    email: String(data?.shop?.email || ""),
    myshopifyDomain: String(data?.shop?.myshopifyDomain || ""),
    primaryHost: String(data?.shop?.primaryDomain?.host || "")
  };
}

/** @param {string} shop
 * @param {string} apiKey */
export function shopifyEmbedActivationUrl(shop, apiKey) {
  return `https://${shop}/admin/themes/current/editor?context=apps&activateAppId=${encodeURIComponent(apiKey)}/${SHOPIFY_EMBED_HANDLE}`;
}

/** @param {string | URLSearchParams | Record<string, string>} query */
export function shopifyOAuthHmacMessage(query) {
  return [...new URLSearchParams(query)]
    .filter(([key]) => key !== "hmac" && key !== "signature")
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join("&");
}
