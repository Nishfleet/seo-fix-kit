import { lastPathSegment, nullable } from "./head-html.js";
import { translatedRefusal } from "./locale.js";
import { comparableHost } from "./ops.js";

const pathOf = (url = "") => {
  try {
    return new URL(url).pathname.replace(/\/+$/, "") || "/";
  } catch {
    return "";
  }
};

async function json(request, url, init, label) {
  const response = await request(url, init);
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const message = data?.title || data?.message || data?.errors?.[0]?.message || `HTTP ${response.status}`;
    const error = new Error(`${label}: ${String(message).slice(0, 300)}`);
    error.status = response.status;
    throw error;
  }
  return data;
}

export const BIGCOMMERCE_HASH = /^[a-z0-9]{5,20}$/;

export function bigcommerceJson(request, connection, method, path, body = undefined) {
  return json(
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
  );
}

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
const ROUTE_KINDS = {
  Product: "product",
  Category: "category",
  NormalPage: "page",
  RawWebPage: "page",
  ContactPage: "page"
};
const TOKEN_LIFETIME_S = 3600;

export const bigcommerceStorefrontHost = (storeHash) => `store-${storeHash}.mybigcommerce.com`;

export function createBigCommerceAdapter({ request, now = () => Date.now() }) {
  const item = async (connection, target) =>
    (await bigcommerceJson(request, connection, "GET", `${BC_KINDS[target.kind].item}${target.id}`))?.data || {};
  const tokens = new Map();
  const indexes = new Map();

  async function storefrontToken(connection) {
    const hash = connection.meta.storeHash;
    if (!tokens.has(hash))
      tokens.set(
        hash,
        bigcommerceJson(request, connection, "POST", "/v3/storefront/api-token", {
          channel_id: 1,
          expires_at: Math.floor(now() / 1000) + TOKEN_LIFETIME_S,
          allowed_cors_origins: []
        })
          .then((data) => String(data?.data?.token || ""))
          .catch(() => "")
      );
    return tokens.get(hash);
  }

  async function routeTarget(connection, path) {
    const token = await storefrontToken(connection);
    if (!token) return undefined;
    const response = await request(`https://${bigcommerceStorefrontHost(connection.meta.storeHash)}/graphql`, {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ query: ROUTE_QUERY, variables: { path } })
    }).catch(() => null);
    const data = response?.ok ? await response.json().catch(() => null) : null;
    if (!data?.data?.site) return undefined;
    const node = data.data.site.route?.node;
    const kind = ROUTE_KINDS[node?.__typename];
    if (!kind || !node.entityId) return null;
    return { id: String(node.entityId), kind, label: String(node.name || path).slice(0, 200), adminUrl: "" };
  }

  async function scanIndex(connection) {
    const hash = connection.meta.storeHash;
    if (!indexes.has(hash))
      indexes.set(
        hash,
        (async () => {
          const index = new Map();
          for (const [kind, spec] of Object.entries(BC_KINDS))
            for (let page = 1; ; page += 1) {
              const data = await bigcommerceJson(request, connection, "GET", `${spec.list}&page=${page}`);
              for (const row of data?.data || []) {
                const key = pathOf(`https://x${spec.url(row) || ""}`);
                if (key && !index.has(key))
                  index.set(key, {
                    id: String(row.id),
                    kind,
                    label: String(row.name || key).slice(0, 200),
                    adminUrl: ""
                  });
              }
              if (!(data?.data || []).length || Number(data?.meta?.pagination?.total_pages || 1) <= page) break;
            }
          return index;
        })()
      );
    try {
      return await indexes.get(hash);
    } catch (error) {
      indexes.delete(hash);
      throw error;
    }
  }

  return {
    provider: "bigcommerce",
    label: "BigCommerce",
    supportedKeys: () => ["title", "description"],
    async resolve(connection, pageUrl) {
      const path = pathOf(pageUrl);
      const routed = path ? await routeTarget(connection, new URL(pageUrl).pathname) : undefined;
      const target = routed || (path ? (await scanIndex(connection)).get(path) : undefined);
      if (target) return { ok: true, target };
      return {
        ok: false,
        reason:
          "We couldn't match this URL to a BigCommerce product, category or web page, so it can't be changed here."
      };
    },
    async read(connection, target, keys) {
      const row = await item(connection, target);
      return Object.fromEntries(keys.map((key) => [key, nullable(row[BC_KINDS[target.kind][key]])]));
    },
    async write(connection, target, values) {
      const update = {};
      for (const [key, value] of Object.entries(values)) update[BC_KINDS[target.kind][key]] = value ?? "";
      await bigcommerceJson(request, connection, "PUT", `${BC_KINDS[target.kind].item}${target.id}`, update);
    }
  };
}

export async function bigcommerceStoreHost(request, connection) {
  const store = await bigcommerceJson(request, connection, "GET", "/v2/store");
  return comparableHost(store?.secure_url || store?.domain || "");
}

export function magentoJson(request, connection, method, path, body = undefined) {
  return json(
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
  );
}

const search = (field, value) =>
  new URLSearchParams({
    "searchCriteria[filter_groups][0][filters][0][field]": field,
    "searchCriteria[filter_groups][0][filters][0][value]": value,
    "searchCriteria[pageSize]": "2"
  }).toString();
const attribute = (row, code) => (row?.custom_attributes || []).find((item) => item.attribute_code === code)?.value;

export function createMagentoAdapter({ request }) {
  async function load(connection, target) {
    if (target.kind === "page") return magentoJson(request, connection, "GET", `/cmsPage/${target.id}`);
    if (target.kind === "category") return magentoJson(request, connection, "GET", `/categories/${target.id}`);
    return magentoJson(request, connection, "GET", `/products/${encodeURIComponent(target.id)}`);
  }
  const value = (row, target, key) => {
    const code = key === "title" ? "meta_title" : "meta_description";
    return target.kind === "page" ? row?.[code] : attribute(row, code);
  };
  return {
    provider: "magento",
    label: "Magento",
    supportedKeys: () => ["title", "description"],
    async resolve(connection, pageUrl) {
      const translated = translatedRefusal(
        pageUrl,
        "Magento",
        "that store view's scope in the Magento admin",
        connection.meta.locale
      );
      if (translated) return translated;
      const slug = lastPathSegment(pageUrl).replace(/\.html$/, "") || "home";
      const attempts = [
        ["product", `/products?${search("url_key", slug)}`, (row) => row.sku],
        ["category", `/categories/list?${search("url_key", slug)}`, (row) => row.id],
        ["page", `/cmsPage/search?${search("identifier", slug)}`, (row) => row.id]
      ];
      for (const [kind, path, idOf] of attempts) {
        const row = (await magentoJson(request, connection, "GET", path))?.items?.[0];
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
    async read(connection, target, keys) {
      const row = await load(connection, target);
      return Object.fromEntries(keys.map((key) => [key, nullable(value(row, target, key))]));
    },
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
