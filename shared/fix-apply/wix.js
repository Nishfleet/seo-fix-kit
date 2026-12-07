import { lastPathSegment } from "./head-html.js";
import { LOCALE_SEGMENT, translatedPageReason } from "./locale.js";

const API = "https://www.wixapis.com";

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
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(`Wix: ${String(data?.message || `HTTP ${response.status}`).slice(0, 300)}`);
    error.status = response.status;
    throw error;
  }
  return data;
}

export function wixSeoValues(seoData = {}) {
  const tags = seoData?.tags || [];
  const title = tags.find((tag) => tag.type === "title")?.children;
  const description = tags.find((tag) => tag.type === "meta" && tag.props?.name === "description")?.props?.content;
  return { title: title || null, description: description || null };
}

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

const pathParts = (pageUrl) => {
  try {
    return new URL(pageUrl).pathname.split("/").filter(Boolean);
  } catch {
    return [];
  }
};

export function createWixAdapter({ request }) {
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
    const data = await wixJson(request, connection, "GET", `/stores/v1/products/${encodeURIComponent(target.id)}`);
    return data?.product?.seoData || {};
  }
  return {
    provider: "wix",
    label: "Wix",
    supportedKeys: () => ["title", "description"],
    async resolve(connection, pageUrl) {
      const parts = pathParts(pageUrl);
      const slug = lastPathSegment(pageUrl);
      const anchor = parts.findIndex((part) => part === "post" || part === "product-page");
      if (anchor > 0 && LOCALE_SEGMENT.test(parts[anchor - 1]))
        return {
          ok: false,
          reason: translatedPageReason("Wix", parts[anchor - 1].toLowerCase(), "Wix Multilingual's Translation Manager")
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
        const data = await wixJson(request, connection, "POST", "/stores/v1/products/query", {
          query: { filter: JSON.stringify({ slug }), paging: { limit: 1 } }
        });
        const product = data?.products?.[0];
        if (product?.id)
          return { ok: true, target: { id: product.id, kind: "product", label: product.name || slug, adminUrl: "" } };
      }
      return {
        ok: false,
        reason:
          "Wix lets apps change SEO on blog posts and store products only. For other pages, follow the steps shown."
      };
    },
    async read(connection, target, keys) {
      const values = wixSeoValues(await load(connection, target));
      return Object.fromEntries(keys.map((key) => [key, values[key] ?? null]));
    },
    async write(connection, target, values) {
      const seoData = wixSeoData(await load(connection, target), values);
      if (target.kind === "post") {
        await wixJson(request, connection, "PATCH", `/blog/v3/draft-posts/${encodeURIComponent(target.id)}`, {
          draftPost: { id: target.id, seoData }
        });
        await wixJson(request, connection, "POST", `/blog/v3/draft-posts/${encodeURIComponent(target.id)}/publish`, {});
      } else {
        await wixJson(request, connection, "PATCH", `/stores/v1/products/${encodeURIComponent(target.id)}`, {
          product: { seoData }
        });
      }
    }
  };
}
