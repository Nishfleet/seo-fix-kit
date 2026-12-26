import { lastPathSegment } from "./head-html.js";
import { LOCALE_SEGMENT, translatedPageReason } from "./locale.js";

/** @typedef {import("./types").FixRequest} FixRequest */
/** @typedef {import("./types").StatusError} StatusError */
/** @typedef {import("./types").FieldValues} FieldValues */
/** @typedef {import("./types").FixConnection<Record<string, unknown>, { accessToken: string }>} WixConnection */
/** @typedef {import("./types").FixTarget & { id: string, kind: string }} WixTarget */
/** @typedef {{ type?: string, children?: string | null, props?: { name?: string, content?: string | null }, custom?: boolean, disabled?: boolean }} WixTag */
/** @typedef {{ tags?: WixTag[], [field: string]: unknown }} WixSeoData */
/** @typedef {{ id?: string, name?: string, revision?: unknown, seoData?: WixSeoData }} WixProduct */
/** @typedef {{ message?: unknown, catalogVersion?: unknown, product?: WixProduct, products?: WixProduct[], draftPost?: { seoData?: WixSeoData }, post?: { id?: string, title?: string }, site?: { url?: string, siteDisplayName?: string }, instance?: { instanceId?: unknown } }} WixResponse */

const API = "https://www.wixapis.com";

/** @param {FixRequest} request
 * @param {Pick<WixConnection, "credentials">} connection
 * @param {string} method
 * @param {string} path
 * @param {unknown} [body]
 * @returns {Promise<WixResponse | null>} */
export async function wixJson(request, connection, method, path, body = undefined) {
  const response = await request(`${API}${path}`, {
    method,
    headers: {
      accept: "application/json",
      authorization: connection.credentials.accessToken,
      ...(body === undefined ? {} : { "content-type": "application/json" })
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const data = /** @type {WixResponse | null} @description Wix answers JSON objects */ (
    await response.json().catch(() => null)
  );
  if (!response.ok) {
    const error = /** @type {StatusError} */ (
      new Error(`Wix: ${String(data?.message || `HTTP ${response.status}`).slice(0, 300)}`)
    );
    error.status = response.status;
    throw error;
  }
  return data;
}

/** @param {WixSeoData | null} [seoData] */
export function wixSeoValues(seoData = {}) {
  const tags = seoData?.tags || [];
  const title = tags.find((tag) => tag.type === "title")?.children;
  const description = tags.find((tag) => tag.type === "meta" && tag.props?.name === "description")?.props?.content;
  return { title: title || null, description: description || null };
}

/** @param {WixSeoData | null} [seoData]
 * @param {FieldValues} [values] */
export function wixSeoData(seoData = {}, values = {}) {
  let tags = [...(seoData?.tags || [])];
  if ("title" in values) {
    tags = tags.filter((tag) => tag.type !== "title");
    if (values.title !== null) tags.push({ type: "title", children: values.title, custom: true, disabled: false });
  }
  if ("description" in values) {
    tags = tags.filter((tag) => !(tag.type === "meta" && tag.props?.name === "description"));
    if (values.description !== null)
      tags.push({
        type: "meta",
        props: { name: "description", content: values.description },
        custom: true,
        disabled: false
      });
  }
  return { ...seoData, tags };
}

/** @param {string} pageUrl */
const queryLanguage = (pageUrl) => {
  try {
    const lang = new URL(pageUrl).searchParams.get("lang") || "";
    return LOCALE_SEGMENT.test(lang) ? lang.toLowerCase() : "";
  } catch {
    return "";
  }
};

/** @param {string} pageUrl */
const pathParts = (pageUrl) => {
  try {
    return new URL(pageUrl).pathname.split("/").filter(Boolean);
  } catch {
    return [];
  }
};

export const WIX_CATALOG_V3 = "V3_CATALOG";

/** @param {string | undefined} version
 * @param {string} [id] */
const productPath = (version, id = "") =>
  `/stores/${version === WIX_CATALOG_V3 ? "v3" : "v1"}/products${id ? `/${encodeURIComponent(id)}` : ""}`;

/** @param {{ request: FixRequest }} deps
 * @returns {import("./types").FixAdapter<WixConnection, WixTarget>} */
export function createWixAdapter({ request }) {
  /** @type {Map<string, Promise<string>>} */
  const versions = new Map();

  /** @param {WixConnection} connection */
  function catalogVersion(connection) {
    const key = String(connection.credentials.accessToken || "");
    if (!versions.has(key))
      versions.set(
        key,
        wixJson(request, connection, "GET", "/stores/v3/provision/version")
          .then((data) => String(data?.catalogVersion || ""))
          .catch(() => "")
      );
    return versions.get(key);
  }

  /** @param {WixConnection} connection
   * @param {string} id
   * @returns {Promise<WixProduct>} */
  async function product(connection, id) {
    const version = await catalogVersion(connection);
    return (await wixJson(request, connection, "GET", productPath(version, id)))?.product || {};
  }

  /** @param {WixConnection} connection
   * @param {WixTarget} target
   * @returns {Promise<WixSeoData>} */
  async function load(connection, target) {
    if (target.kind === "post") {
      const data = await wixJson(
        request,
        connection,
        "GET",
        `/blog/v3/draft-posts/${encodeURIComponent(target.id)}?fieldsets=SEO`
      );
      return data?.draftPost?.seoData || {};
    }
    return (await product(connection, target.id)).seoData || {};
  }

  /** @param {WixConnection} connection
   * @param {string} slug */
  async function findProduct(connection, slug) {
    const version = await catalogVersion(connection);
    if (version === WIX_CATALOG_V3) {
      const data = await wixJson(request, connection, "POST", "/stores/v3/products/query", {
        query: { filter: { slug: { $eq: slug } }, cursorPaging: { limit: 1 } }
      });
      return data?.products?.[0];
    }
    const data = await wixJson(request, connection, "POST", "/stores/v1/products/query", {
      query: { filter: JSON.stringify({ slug }), paging: { limit: 1 } }
    });
    return data?.products?.[0];
  }

  return {
    provider: "wix",
    label: "Wix",
    supportedKeys: () => ["title", "description"],
    async resolve(connection, pageUrl) {
      const parts = pathParts(pageUrl);
      const slug = lastPathSegment(pageUrl);
      const anchor = parts.findIndex((part) => part === "post" || part === "product-page");
      const lang = queryLanguage(pageUrl);
      const locale = anchor > 0 && LOCALE_SEGMENT.test(parts[anchor - 1]) ? parts[anchor - 1].toLowerCase() : lang;
      if (locale)
        return {
          ok: false,
          reason: translatedPageReason("Wix", locale, "Wix Multilingual's Translation Manager")
        };
      if (parts.includes("post") && slug) {
        const data = await wixJson(
          request,
          connection,
          "GET",
          `/blog/v3/posts/slugs/${encodeURIComponent(slug)}`
        ).catch((error) => (error.status === 404 ? null : Promise.reject(error)));
        if (data?.post?.id)
          return { ok: true, target: { id: data.post.id, kind: "post", label: data.post.title || slug, adminUrl: "" } };
      }
      if (parts.includes("product-page") && slug) {
        const found = await findProduct(connection, slug);
        if (found?.id)
          return { ok: true, target: { id: found.id, kind: "product", label: found.name || slug, adminUrl: "" } };
      }
      return {
        ok: false,
        reason:
          "Wix lets apps change SEO on blog posts and store products only. For other pages, follow the steps shown."
      };
    },
    async read(connection, target, keys) {
      /** @type {FieldValues} */
      const values = wixSeoValues(await load(connection, target));
      return Object.fromEntries(keys.map((key) => [key, values[key] ?? null]));
    },
    async write(connection, target, values) {
      if (target.kind === "post") {
        const seoData = wixSeoData(await load(connection, target), values);
        await wixJson(request, connection, "PATCH", `/blog/v3/draft-posts/${encodeURIComponent(target.id)}`, {
          draftPost: { id: target.id, seoData }
        });
        await wixJson(request, connection, "POST", `/blog/v3/draft-posts/${encodeURIComponent(target.id)}/publish`, {});
        return;
      }
      const version = await catalogVersion(connection);
      const current = await product(connection, target.id);
      const seoData = wixSeoData(current.seoData || {}, values);
      await wixJson(
        request,
        connection,
        "PATCH",
        productPath(version, target.id),
        version === WIX_CATALOG_V3
          ? { product: { id: target.id, revision: current.revision, seoData } }
          : { product: { seoData } }
      );
    }
  };
}
