import { lastPathSegment, nullable } from "./head-html.js";
import { languageName } from "./locale.js";
import { comparableHost } from "./ops.js";
/** @import { BigCommerceAnswer, BigCommerceConnection, BigCommerceRouteAnswer, BigCommerceRow, BigCommerceSite, CommerceTarget, FetchLike, FieldValues, MagentoAnswer, MagentoConnection, MagentoRecord, MagentoStores, MagentoStoreView, Resolved, StatusError } from "./platform-types.js" */

/** @param {string} [url] */
const pathOf = (url = "") => {
  try {
    return new URL(url).pathname.replace(/\/+$/, "") || "/";
  } catch {
    return "";
  }
};

const RATE_LIMIT_RETRIES = 3;
const MAX_RATE_WAIT_MS = 15_000;
/** @param {number} ms */
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** @param {FetchLike} request
 * @param {string} url
 * @param {RequestInit} init
 * @param {string} label
 * @returns {Promise<unknown>} */
async function json(request, url, init, label) {
  let response = await request(url, init);
  for (let attempt = 0; response.status === 429 && attempt < RATE_LIMIT_RETRIES; attempt += 1) {
    const reset = Number(response.headers?.get?.("x-rate-limit-time-reset-ms"));
    await pause(Math.min(MAX_RATE_WAIT_MS, Number.isFinite(reset) && reset > 0 ? reset : 1000 * (attempt + 1)));
    response = await request(url, init);
  }
  const data =
    /** @type {{ title?: unknown, message?: unknown, errors?: { message?: unknown }[] } | null} @description parsed JSON, read defensively. */ (
      await response.json().catch(() => null)
    );
  if (!response.ok) {
    const message = data?.title || data?.message || data?.errors?.[0]?.message || `HTTP ${response.status}`;
    /** @type {StatusError} */
    const error = new Error(`${label}: ${String(message).slice(0, 300)}`);
    error.status = response.status;
    throw error;
  }
  return data;
}

export const BIGCOMMERCE_HASH = /^[a-z0-9]{5,20}$/;

/** @param {FetchLike} request
 * @param {BigCommerceConnection} connection
 * @param {string} method
 * @param {string} path
 * @param {unknown} [body]
 * @returns {Promise<BigCommerceAnswer | null>} */
export function bigcommerceJson(request, connection, method, path, body = undefined) {
  return /** @type {Promise<BigCommerceAnswer | null>} @description BigCommerce answers JSON objects, read defensively. */ (
    json(
      request,
      `https://api.bigcommerce.com/stores/${connection.meta.storeHash}${path}`,
      {
        method,
        headers: {
          accept: "application/json",
          "x-auth-token": connection.credentials.token,
          ...(body === undefined ? {} : { "content-type": "application/json" })
        },
        body: body === undefined ? undefined : JSON.stringify(body)
      },
      "BigCommerce"
    )
  );
}

/** @type {Record<string, { list: string, item: string, title: string, description: string, url: (item: BigCommerceRow) => string | undefined }>} */
const BC_KINDS = {
  product: {
    list: "/v3/catalog/products?include_fields=id,name,custom_url,page_title,meta_description&limit=250",
    item: "/v3/catalog/products/",
    title: "page_title",
    description: "meta_description",
    url: (item) => item.custom_url?.url
  },
  category: {
    list: "/v3/catalog/categories?include_fields=id,name,custom_url,page_title,meta_description&limit=250",
    item: "/v3/catalog/categories/",
    title: "page_title",
    description: "meta_description",
    url: (item) => item.custom_url?.url
  },
  page: {
    list: "/v3/content/pages?limit=250",
    item: "/v3/content/pages/",
    title: "meta_title",
    description: "meta_description",
    url: (item) => item.url
  }
};

const ROUTE_QUERY = `query Route($path: String!) { site { route(path: $path) { node { __typename
  ... on Product { entityId name } ... on Category { entityId name }
  ... on NormalPage { entityId name } ... on RawWebPage { entityId name } ... on ContactPage { entityId name } } } } }`;
/** @type {Record<string, string>} */
const ROUTE_KINDS = {
  Product: "product",
  Category: "category",
  NormalPage: "page",
  RawWebPage: "page",
  ContactPage: "page"
};
const TOKEN_LIFETIME_S = 3600;

/** @param {string} storeHash
 * @param {number} [channelId] */
export const bigcommerceStorefrontHost = (storeHash, channelId = 1) =>
  channelId > 1 ? `store-${storeHash}-${channelId}.mybigcommerce.com` : `store-${storeHash}.mybigcommerce.com`;

/** @description A key the engine passes is one supportedKeys listed, so title or description.
 * @param {string} key */
const bcField = (key) => /** @type {"title" | "description"} */ (key);

/** @param {{ request: FetchLike, now?: () => number }} options */
export function createBigCommerceAdapter({ request, now = () => Date.now() }) {
  /** @param {BigCommerceConnection} connection
   * @param {CommerceTarget} target
   * @returns {Promise<BigCommerceRow>} */
  const item = async (connection, target) =>
    /** @type {BigCommerceAnswer<BigCommerceRow> | null} */ (
      await bigcommerceJson(request, connection, "GET", `${BC_KINDS[target.kind].item}${target.id}`)
    )?.data || {};
  /** @type {Map<string, Promise<{ token: string, channelId: number }>>} */
  const tokens = new Map();
  /** @type {Map<string, { index: Map<string, CommerceTarget>, kinds: string[], page: number }>} */
  const scans = new Map();

  /** @param {BigCommerceConnection} connection */
  async function storefrontChannel(connection) {
    const sites = /** @type {BigCommerceAnswer<BigCommerceSite[]> | null} */ (
      await bigcommerceJson(request, connection, "GET", "/v3/sites").catch(() => null)
    );
    const host = comparableHost(connection.siteHost || "");
    const found = (sites?.data || []).find((site) => host && comparableHost(site?.url || "") === host);
    return Number(found?.channel_id) || 1;
  }

  /** @param {BigCommerceConnection} connection
   * @returns {Promise<{ token: string, channelId: number }>} */
  async function storefrontToken(connection) {
    const hash = connection.meta.storeHash;
    if (!tokens.has(hash))
      tokens.set(
        hash,
        storefrontChannel(connection).then((channelId) =>
          bigcommerceJson(request, connection, "POST", "/v3/storefront/api-token-private", {
            channel_id: channelId,
            expires_at: Math.floor(now() / 1000) + TOKEN_LIFETIME_S,
            scopes: ["Unauthenticated"]
          })
            .then((data) => ({
              token: String(/** @type {BigCommerceAnswer<{ token?: string }> | null} */ (data)?.data?.token || ""),
              channelId
            }))
            .catch(() => ({ token: "", channelId }))
        )
      );
    return /** @type {Promise<{ token: string, channelId: number }>} @description set just above when missing. */ (
      tokens.get(hash)
    );
  }

  /** @param {BigCommerceConnection} connection
   * @param {string} path
   * @returns {Promise<CommerceTarget | null | undefined>} */
  async function routeTarget(connection, path) {
    const { token, channelId } = await storefrontToken(connection);
    if (!token) return undefined;
    const response = await request(
      `https://${bigcommerceStorefrontHost(connection.meta.storeHash, channelId)}/graphql`,
      {
        method: "POST",
        headers: { accept: "application/json", "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ query: ROUTE_QUERY, variables: { path } })
      }
    ).catch(() => null);
    const data = /** @type {BigCommerceRouteAnswer | null} @description parsed JSON, read defensively. */ (
      response?.ok ? await response.json().catch(() => null) : null
    );
    if (!data?.data?.site) return undefined;
    const node = data.data.site.route?.node;
    const kind = ROUTE_KINDS[String(node?.__typename)];
    if (!kind || !node?.entityId) return null;
    return { id: String(node.entityId), kind, label: String(node.name || path).slice(0, 200), adminUrl: "" };
  }

  /** @param {BigCommerceConnection} connection
   * @param {string} path */
  async function scanFor(connection, path) {
    const hash = connection.meta.storeHash;
    if (!scans.has(hash)) scans.set(hash, { index: new Map(), kinds: Object.keys(BC_KINDS), page: 1 });
    const scan =
      /** @type {{ index: Map<string, CommerceTarget>, kinds: string[], page: number }} @description set just above when missing. */ (
        scans.get(hash)
      );
    while (!scan.index.has(path) && scan.kinds.length) {
      const kind = scan.kinds[0];
      const spec = BC_KINDS[kind];
      const data = /** @type {BigCommerceAnswer<BigCommerceRow[]> | null} */ (
        await bigcommerceJson(request, connection, "GET", `${spec.list}&page=${scan.page}`)
      );
      for (const row of data?.data || []) {
        const key = pathOf(`https://x${spec.url(row) || ""}`);
        if (key && !scan.index.has(key))
          scan.index.set(key, { id: String(row.id), kind, label: String(row.name || key).slice(0, 200), adminUrl: "" });
      }
      if (!(data?.data || []).length || Number(data?.meta?.pagination?.total_pages || 1) <= scan.page) {
        scan.kinds.shift();
        scan.page = 1;
      } else scan.page += 1;
    }
    return scan.index.get(path);
  }

  return {
    provider: "bigcommerce",
    label: "BigCommerce",
    supportedKeys: () => ["title", "description"],
    /** @param {BigCommerceConnection} connection
     * @param {string} pageUrl
     * @returns {Promise<Resolved<CommerceTarget>>} */
    async resolve(connection, pageUrl) {
      const path = pathOf(pageUrl);
      const routed = path ? await routeTarget(connection, new URL(pageUrl).pathname) : undefined;
      const target = routed || (path ? await scanFor(connection, path) : undefined);
      if (target) return { ok: true, target };
      return {
        ok: false,
        reason:
          "We couldn't match this URL to a BigCommerce product, category or web page, so it can't be changed here."
      };
    },
    /** @param {BigCommerceConnection} connection
     * @param {CommerceTarget} target
     * @param {string[]} keys
     * @returns {Promise<FieldValues>} */
    async read(connection, target, keys) {
      const row = await item(connection, target);
      return Object.fromEntries(keys.map((key) => [key, nullable(row[BC_KINDS[target.kind][bcField(key)]])]));
    },
    /** @param {BigCommerceConnection} connection
     * @param {CommerceTarget} target
     * @param {FieldValues} values */
    async write(connection, target, values) {
      /** @type {Record<string, string>} */
      const update = {};
      for (const [key, value] of Object.entries(values)) update[BC_KINDS[target.kind][bcField(key)]] = value ?? "";
      await bigcommerceJson(request, connection, "PUT", `${BC_KINDS[target.kind].item}${target.id}`, update);
    }
  };
}

/** @param {FetchLike} request
 * @param {BigCommerceConnection} connection */
export async function bigcommerceStoreHost(request, connection) {
  const store = await bigcommerceJson(request, connection, "GET", "/v2/store");
  return comparableHost(store?.secure_url || store?.domain || "");
}

/** @param {FetchLike} request
 * @param {MagentoConnection} connection
 * @param {string} method
 * @param {string} path
 * @param {unknown} [body]
 * @returns {Promise<MagentoAnswer | null>} */
export function magentoJson(request, connection, method, path, body = undefined) {
  return /** @type {Promise<MagentoAnswer | null>} @description Magento answers JSON records or lists, read defensively. */ (
    json(
      request,
      `${connection.meta.baseUrl}/rest/V1${path}`,
      {
        method,
        headers: {
          accept: "application/json",
          authorization: `Bearer ${connection.credentials.token}`,
          ...(body === undefined ? {} : { "content-type": "application/json" })
        },
        body: body === undefined ? undefined : JSON.stringify(body)
      },
      "Magento"
    )
  );
}

/** @param {string} field
 * @param {string} value */
const search = (field, value) =>
  new URLSearchParams({
    "searchCriteria[filter_groups][0][filters][0][field]": field,
    "searchCriteria[filter_groups][0][filters][0][value]": value,
    "searchCriteria[pageSize]": "2"
  }).toString();
/** @param {MagentoRecord | null | undefined} row
 * @param {string} code */
const attribute = (row, code) => (row?.custom_attributes || []).find((item) => item.attribute_code === code)?.value;

/** @type {Map<string | number, { at: number, value: MagentoStores }>} */
const STORE_CACHE = new Map();
const STORE_TTL_MS = 10 * 60 * 1000;

/** @param {FetchLike} request
 * @param {MagentoConnection} connection
 * @returns {Promise<MagentoStores | null>} */
async function magentoStores(request, connection) {
  const cached = connection.id == null ? undefined : STORE_CACHE.get(connection.id);
  if (cached && Date.now() - cached.at < STORE_TTL_MS) return cached.value;
  try {
    const [configs, groups, websites] = await Promise.all([
      magentoJson(request, connection, "GET", "/store/storeConfigs"),
      magentoJson(request, connection, "GET", "/store/storeGroups"),
      magentoJson(request, connection, "GET", "/store/websites")
    ]);
    const views = /** @type {MagentoStoreView[]} @description kept only the views with a code. */ (
      (Array.isArray(configs) ? configs : []).filter((item) => item.code && item.code !== "admin")
    );
    const sites = (Array.isArray(websites) ? websites : []).filter((site) => Number(site.id) > 0);
    const website =
      sites.find((site) => site.code === "base") || [...sites].sort((a, b) => Number(a.id) - Number(b.id))[0];
    const group = (Array.isArray(groups) ? groups : []).find((item) => item.id === website?.default_group_id);
    const main = views.find((item) => item.id === group?.default_store_id)?.code;
    if (!main) return null;
    const value = { views, main };
    if (connection.id != null) {
      if (STORE_CACHE.size > 500) STORE_CACHE.clear();
      STORE_CACHE.set(connection.id, { at: Date.now(), value });
    }
    return value;
  } catch {
    return null;
  }
}

/** @param {string | undefined} url */
const baseOf = (url) => {
  try {
    const parsed = new URL(/** @type {string} @description new URL(undefined) throws, as a bad URL does. */ (url));
    return { host: comparableHost(parsed.href), path: `${parsed.pathname.replace(/\/+$/, "")}/` };
  } catch {
    return null;
  }
};

/** @param {MagentoStores} stores
 * @param {string} pageUrl
 * @returns {MagentoStoreView | null} */
export function magentoStoreViewFor({ views, main }, pageUrl) {
  const page = baseOf(pageUrl);
  if (!page) return null;
  const pagePath = page.path.toLowerCase();
  /** @typedef {{ view: MagentoStoreView, base: { host: string, path: string } }} ViewBase */
  /** @param {"base_url" | "base_link_url"} field */
  const matches = (field) =>
    views
      .flatMap((view) =>
        [view[/** @type {const} */ (`secure_${field}`)], view[field]].map((url) => ({ view, base: baseOf(url) }))
      )
      .filter(
        /** @returns {entry is ViewBase} */
        (entry) =>
          Boolean(entry.base && entry.base.host === page.host && pagePath.startsWith(entry.base.path.toLowerCase()))
      );
  /** @param {ViewBase[]} found */
  const longest = (found) => {
    const depth = Math.max(...found.map(({ base }) => base.path.length));
    return [...new Set(found.filter(({ base }) => base.path.length === depth).map(({ view }) => view))];
  };
  const linked = matches("base_link_url");
  const folder = pagePath.split("/").filter(Boolean)[0] || "";
  const coded = views.filter((view) => view.code.toLowerCase() === folder);
  if (
    coded.length === 1 &&
    page.host &&
    views.some((view) => baseOf(view.secure_base_url || view.base_url)?.host === page.host)
  )
    return coded[0];
  for (const found of [linked, matches("base_url")]) {
    if (!found.length) continue;
    const best = longest(found);
    if (best.length === 1) return best[0];
    const preferred = best.find((view) => view.code === main);
    return preferred || null;
  }
  return null;
}

/** @param {{ request: FetchLike }} options */
export function createMagentoAdapter({ request }) {
  /** @param {MagentoConnection} connection
   * @param {CommerceTarget} target
   * @returns {Promise<MagentoRecord | null>} */
  async function load(connection, target) {
    const path =
      target.kind === "page"
        ? `/cmsPage/${target.id}`
        : target.kind === "category"
          ? `/categories/${target.id}`
          : `/products/${encodeURIComponent(target.id)}`;
    return /** @type {MagentoRecord | null} @description these paths answer one record. */ (
      await magentoJson(request, connection, "GET", path)
    );
  }
  /** @param {MagentoRecord | null} row
   * @param {CommerceTarget} target
   * @param {string} key */
  const value = (row, target, key) => {
    const code = key === "title" ? "meta_title" : "meta_description";
    return target.kind === "page" ? row?.[code] : attribute(row, code);
  };
  return {
    provider: "magento",
    label: "Magento",
    supportedKeys: () => ["title", "description"],
    /** @param {MagentoConnection} connection
     * @param {string} pageUrl
     * @returns {Promise<Resolved<CommerceTarget>>} */
    async resolve(connection, pageUrl) {
      const stores = await magentoStores(request, connection);
      const view = stores && magentoStoreViewFor(stores, pageUrl);
      if (!stores || !view)
        return {
          ok: false,
          reason:
            "We couldn't tell which Magento store view serves this address, so nothing was changed. Change it in the right store view's scope in the Magento admin."
        };
      if (view.code !== stores.main)
        return {
          ok: false,
          reason: `This page belongs to the "${view.code}" store view${view.locale ? ` (${languageName(String(view.locale).replace("_", "-"))})` : ""}. Applying it here would overwrite the default store view's SEO, so change it in that store view's scope in the Magento admin.`
        };
      const slug = lastPathSegment(pageUrl).replace(/\.html$/, "") || "home";
      /** @type {[string, string, (row: MagentoRecord) => unknown][]} */
      const attempts = [
        ["product", `/products?${search("url_key", slug)}`, (row) => row.sku],
        ["category", `/categories/list?${search("url_key", slug)}`, (row) => row.id],
        ["page", `/cmsPage/search?${search("identifier", slug)}`, (row) => row.id]
      ];
      const home = [view.secure_base_link_url, view.base_link_url, view.secure_base_url, view.base_url].some(
        (url) => baseOf(url)?.path === baseOf(pageUrl)?.path
      );
      for (const [kind, path, idOf] of home ? attempts.slice(2) : attempts) {
        const items =
          /** @type {MagentoRecord | null} @description search paths answer a record with items. */ (
            await magentoJson(request, connection, "GET", path)
          )?.items || [];
        if (items.length > 1)
          return {
            ok: false,
            reason: `More than one Magento ${kind === "page" ? "CMS page" : kind} has the URL key "${slug}", so it isn't clear which one this page is. Change it in the Magento admin.`
          };
        const row = items[0];
        if (row)
          return {
            ok: true,
            target: {
              id: String(idOf(row)),
              kind,
              label: String(row.name || row.title || slug).slice(0, 200),
              adminUrl: ""
            }
          };
      }
      return { ok: false, reason: `Magento has no product, category or CMS page with the URL key "${slug}".` };
    },
    /** @param {MagentoConnection} connection
     * @param {CommerceTarget} target
     * @param {string[]} keys
     * @returns {Promise<FieldValues>} */
    async read(connection, target, keys) {
      const row = await load(connection, target);
      return Object.fromEntries(keys.map((key) => [key, nullable(value(row, target, key))]));
    },
    /** @param {MagentoConnection} connection
     * @param {CommerceTarget} target
     * @param {FieldValues} values */
    async write(connection, target, values) {
      const codes = Object.entries(values).map(([key, next]) => ({
        attribute_code: key === "title" ? "meta_title" : "meta_description",
        value: next ?? ""
      }));
      if (target.kind === "page") {
        const page = Object.fromEntries(codes.map((item) => [item.attribute_code, item.value]));
        await magentoJson(request, connection, "PUT", `/cmsPage/${target.id}`, {
          page: { id: Number(target.id), ...page }
        });
      } else if (target.kind === "category") {
        await magentoJson(request, connection, "PUT", `/categories/${target.id}`, {
          category: { id: Number(target.id), custom_attributes: codes }
        });
      } else {
        await magentoJson(request, connection, "PUT", `/products/${encodeURIComponent(target.id)}`, {
          product: { sku: target.id, custom_attributes: codes }
        });
      }
    }
  };
}
