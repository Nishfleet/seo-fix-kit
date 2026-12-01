export const SHOPIFY_API_VERSION = "2026-10";
export const SHOPIFY_SCOPES = [
  "read_products",
  "write_products",
  "read_content",
  "write_content",
  "read_online_store_pages",
  "write_online_store_pages"
];
export const SHOPIFY_EMBED_HANDLE = "json-ld";

const SHOP_DOMAIN = /^[a-z0-9][a-z0-9-]{0,60}\.myshopify\.com$/;

const METAFIELDS = {
  title: { namespace: "global", key: "title_tag", type: "single_line_text_field" },
  description: { namespace: "global", key: "description_tag", type: "single_line_text_field" },
  jsonLd: { namespace: "seofixkit", key: "json_ld", type: "multi_line_text_field" }
};

const RESOURCE_QUERIES = {
  product: `query($handle: String!) { item: productByIdentifier(identifier: { handle: $handle }) { id title } }`,
  collection: `query($handle: String!) { item: collectionByIdentifier(identifier: { handle: $handle }) { id title } }`,
  page: `query($query: String!) { items: pages(first: 1, query: $query) { nodes { id title handle } } }`,
  article: `query($query: String!) { items: articles(first: 5, query: $query) { nodes { id title handle blog { handle } } } }`
};

const ADMIN_PATHS = { product: "products", collection: "collections", page: "pages", article: "articles" };

export function scriptSafeJson(value) {
  return String(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
}

export function normalizeShopDomain(value = "") {
  const text = String(value || "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "");
  const shop = text.endsWith(".myshopify.com") ? text : `${text}.myshopify.com`;
  return SHOP_DOMAIN.test(shop) ? shop : "";
}

export function shopifyPathTarget(pageUrl = "") {
  let path;
  try {
    path = decodeURIComponent(new URL(pageUrl).pathname);
  } catch {
    return null;
  }
  const parts = path.split("/").filter(Boolean);
  if (parts.length && /^[a-z]{2}(-[a-z]{2,4})?$/i.test(parts[0]) && parts.length > 1) parts.shift();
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

function searchValue(handle) {
  return `handle:'${String(handle).replace(/['\\]/g, "")}'`;
}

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
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.errors?.length) {
    const message = data?.errors?.[0]?.message || data?.errors || `HTTP ${response.status}`;
    const error = new Error(`Shopify: ${String(message).slice(0, 300)}`);
    error.status = response.status;
    throw error;
  }
  return data.data;
}

function throwUserErrors(errors) {
  if (errors?.length)
    throw new Error(
      `Shopify: ${errors
        .map((item) => item.message)
        .join("; ")
        .slice(0, 300)}`
    );
}

export function createShopifyAdapter({ request }) {
  const types = new WeakMap();
  return {
    provider: "shopify",
    label: "Shopify",
    supportedKeys: (connection, target) => (target?.kind === "home" ? [] : Object.keys(METAFIELDS)),
    async resolve(connection, pageUrl) {
      const parsed = shopifyPathTarget(pageUrl);
      if (!parsed) return { ok: false, reason: "This URL is not a Shopify product, collection, page or blog post." };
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
      let node;
      if (parsed.kind === "product" || parsed.kind === "collection") {
        const data = await shopifyGraphql(request, connection, RESOURCE_QUERIES[parsed.kind], {
          handle: parsed.handle
        });
        node = data?.item || null;
      } else {
        const data = await shopifyGraphql(request, connection, RESOURCE_QUERIES[parsed.kind], {
          query: searchValue(parsed.handle)
        });
        const nodes = data?.items?.nodes || [];
        node =
          nodes.find((item) => item.handle === parsed.handle && (!parsed.blog || item.blog?.handle === parsed.blog)) ||
          null;
      }
      if (!node?.id) return { ok: false, reason: `Shopify has no ${parsed.kind} with the handle "${parsed.handle}".` };
      const numericId = String(node.id).split("/").pop();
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
    async read(connection, target, keys) {
      const wanted = keys.filter((key) => METAFIELDS[key]);
      const selections = wanted
        .map(
          (key, index) =>
            `f${index}: metafield(namespace: "${METAFIELDS[key].namespace}", key: "${METAFIELDS[key].key}") { value type }`
        )
        .join(" ");
      const data = await shopifyGraphql(
        request,
        connection,
        `query($id: ID!) { node(id: $id) { ... on HasMetafields { ${selections} } } }`,
        { id: target.id }
      );
      const known = types.get(target) || {};
      const values = {};
      wanted.forEach((key, index) => {
        const field = data?.node?.[`f${index}`];
        if (field?.type) known[key] = field.type;
        values[key] = field?.value ? String(field.value) : null;
      });
      types.set(target, known);
      return values;
    },
    async write(connection, target, values) {
      const known = types.get(target) || {};
      const set = [];
      const remove = [];
      for (const [key, value] of Object.entries(values)) {
        const field = METAFIELDS[key];
        if (!field) throw new Error(`Shopify cannot set ${key}.`);
        if (value === null) remove.push({ ownerId: target.id, namespace: field.namespace, key: field.key });
        else
          set.push({
            ownerId: target.id,
            namespace: field.namespace,
            key: field.key,
            type: known[key] || field.type,
            value: key === "jsonLd" ? scriptSafeJson(value) : String(value)
          });
      }
      if (set.length) {
        const data = await shopifyGraphql(
          request,
          connection,
          `mutation($metafields: [MetafieldsSetInput!]!) { metafieldsSet(metafields: $metafields) { userErrors { field message } } }`,
          { metafields: set }
        );
        throwUserErrors(data?.metafieldsSet?.userErrors);
      }
      if (remove.length) {
        const data = await shopifyGraphql(
          request,
          connection,
          `mutation($metafields: [MetafieldIdentifierInput!]!) { metafieldsDelete(metafields: $metafields) { userErrors { field message } } }`,
          { metafields: remove }
        );
        throwUserErrors(data?.metafieldsDelete?.userErrors);
      }
    }
  };
}

export async function shopifyShopInfo(request, connection) {
  const data = await shopifyGraphql(
    request,
    connection,
    `query { shop { name myshopifyDomain primaryDomain { host } } }`
  );
  return {
    name: String(data?.shop?.name || ""),
    myshopifyDomain: String(data?.shop?.myshopifyDomain || ""),
    primaryHost: String(data?.shop?.primaryDomain?.host || "")
  };
}

export function shopifyEmbedActivationUrl(shop, apiKey) {
  return `https://${shop}/admin/themes/current/editor?context=apps&activateAppId=${encodeURIComponent(apiKey)}/${SHOPIFY_EMBED_HANDLE}`;
}

export function shopifyOAuthHmacMessage(query) {
  return [...new URLSearchParams(query)]
    .filter(([key]) => key !== "hmac" && key !== "signature")
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join("&");
}
