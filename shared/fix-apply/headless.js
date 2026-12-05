import { lastPathSegment, nullable } from "./head-html.js";

async function json(request, url, init, label) {
  const response = await request(url, init);
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const message = data?.error?.message || data?.error || data?.message || `HTTP ${response.status}`;
    const error = new Error(
      `${label}: ${String(typeof message === "string" ? message : JSON.stringify(message)).slice(0, 300)}`
    );
    error.status = response.status;
    throw error;
  }
  return data;
}

const SEO_KEYS = {
  title: ["metaTitle", "title", "meta_title", "seoTitle"],
  description: ["metaDescription", "description", "meta_description", "seoDescription"],
  canonical: ["canonicalURL", "canonical", "canonicalUrl"],
  jsonLd: ["structuredData", "jsonLd"]
};

export function seoObjectKeys(seo = {}) {
  const map = {};
  for (const [key, names] of Object.entries(SEO_KEYS)) {
    const found = names.find((name) => Object.hasOwn(seo || {}, name));
    if (found) map[key] = found;
  }
  return map;
}

const seoValue = (value, key) =>
  key === "jsonLd" && value && typeof value === "object" ? JSON.stringify(value) : nullable(value);
const seoInput = (value, key) => (key === "jsonLd" && value ? JSON.parse(value) : (value ?? ""));

export function strapiJson(request, connection, method, path, body = undefined) {
  return json(
    request,
    `${connection.meta.baseUrl}/api${path}`,
    {
      method,
      headers: {
        accept: "application/json",
        authorization: `Bearer ${connection.credentials.token}`,
        ...(body === undefined ? {} : { "content-type": "application/json" })
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    },
    "Strapi"
  );
}

export function createStrapiAdapter({ request }) {
  const load = async (connection, target) =>
    (await strapiJson(request, connection, "GET", `/${target.kind}/${encodeURIComponent(target.id)}?populate=seo`))
      ?.data || {};
  return {
    provider: "strapi",
    label: "Strapi",
    supportedKeys: (connection, target) => Object.keys(target?.fields || {}),
    async resolve(connection, pageUrl) {
      const slug = lastPathSegment(pageUrl);
      for (const collection of connection.meta.collections || []) {
        const query = new URLSearchParams({ "filters[slug][$eq]": slug, populate: "seo", "pagination[pageSize]": "1" });
        const row = (await strapiJson(request, connection, "GET", `/${collection}?${query}`))?.data?.[0];
        if (row?.documentId)
          return {
            ok: true,
            target: {
              id: row.documentId,
              kind: collection,
              label: String(row.title || slug).slice(0, 200),
              adminUrl: "",
              fields: seoObjectKeys(row.seo || {})
            }
          };
      }
      return {
        ok: false,
        reason: `No Strapi entry in ${(connection.meta.collections || []).join(", ") || "your collections"} has the slug "${slug}".`
      };
    },
    async read(connection, target, keys) {
      const seo = (await load(connection, target)).seo || {};
      return Object.fromEntries(keys.map((key) => [key, seoValue(seo[target.fields[key]], key)]));
    },
    async write(connection, target, values) {
      const seo = Object.fromEntries(
        Object.entries((await load(connection, target)).seo || {}).filter(([name]) => name !== "id")
      );
      for (const [key, value] of Object.entries(values)) seo[target.fields[key]] = seoInput(value, key);
      await strapiJson(request, connection, "PUT", `/${target.kind}/${encodeURIComponent(target.id)}`, {
        data: { seo }
      });
    }
  };
}

export const STORYBLOK_HOSTS = {
  eu: "mapi.storyblok.com",
  us: "api-us.storyblok.com",
  ca: "api-ca.storyblok.com",
  ap: "api-ap.storyblok.com"
};

export function storyblokJson(request, connection, method, path, body = undefined) {
  const host = STORYBLOK_HOSTS[connection.meta.region] || STORYBLOK_HOSTS.eu;
  return json(
    request,
    `https://${host}/v1/spaces/${connection.meta.spaceId}${path}`,
    {
      method,
      headers: {
        accept: "application/json",
        authorization: connection.credentials.token,
        ...(body === undefined ? {} : { "content-type": "application/json" })
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    },
    "Storyblok"
  );
}

const storySeo = (content = {}) =>
  content.seo && typeof content.seo === "object"
    ? { holder: "seo", map: seoObjectKeys(content.seo) }
    : { holder: "", map: seoObjectKeys(content) };

export function createStoryblokAdapter({ request }) {
  const load = async (connection, id) => (await storyblokJson(request, connection, "GET", `/stories/${id}`))?.story;
  return {
    provider: "storyblok",
    label: "Storyblok",
    supportedKeys: (connection, target) => Object.keys(target?.fields || {}),
    async resolve(connection, pageUrl) {
      let path;
      try {
        path = decodeURIComponent(new URL(pageUrl).pathname).replace(/^\/+|\/+$/g, "") || "home";
      } catch {
        path = "";
      }
      const found = (await storyblokJson(request, connection, "GET", `/stories?with_slug=${encodeURIComponent(path)}`))
        ?.stories?.[0];
      if (!found?.id) return { ok: false, reason: `Storyblok has no story at "${path}".` };
      const story = await load(connection, found.id);
      return {
        ok: true,
        target: {
          id: String(found.id),
          kind: "story",
          label: String(found.name || path).slice(0, 200),
          adminUrl: `https://app.storyblok.com/#/me/spaces/${connection.meta.spaceId}/stories/0/0/${found.id}`,
          fields: storySeo(story?.content).map
        }
      };
    },
    async read(connection, target, keys) {
      const content = (await load(connection, target.id))?.content || {};
      const { holder } = storySeo(content);
      const seo = holder ? content[holder] : content;
      return Object.fromEntries(keys.map((key) => [key, seoValue(seo[target.fields[key]], key)]));
    },
    async write(connection, target, values) {
      const story = await load(connection, target.id);
      const content = structuredClone(story.content || {});
      const { holder } = storySeo(content);
      const seo = holder ? content[holder] : content;
      for (const [key, value] of Object.entries(values)) seo[target.fields[key]] = seoInput(value, key);
      const publish = Boolean(story.published) && !story.unpublished_changes;
      await storyblokJson(request, connection, "PUT", `/stories/${target.id}`, {
        story: { content },
        ...(publish ? { publish: 1 } : {})
      });
    }
  };
}

export function dudaJson(request, connection, method, path, body = undefined) {
  return json(
    request,
    `https://api.duda.co/api/sites/multiscreen/${encodeURIComponent(connection.meta.siteName)}${path}`,
    {
      method,
      headers: {
        accept: "application/json",
        authorization: `Basic ${btoa(`${connection.credentials.user}:${connection.credentials.password}`)}`,
        ...(body === undefined ? {} : { "content-type": "application/json" })
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    },
    "Duda"
  );
}

export function createDudaAdapter({ request }) {
  return {
    provider: "duda",
    label: "Duda",
    supportedKeys: () => ["title", "description"],
    async resolve(connection, pageUrl) {
      let path;
      try {
        path = new URL(pageUrl).pathname.replace(/^\/+|\/+$/g, "");
      } catch {
        path = "";
      }
      const pages = (await dudaJson(request, connection, "GET", "/pages"))?.results || [];
      const page = pages.find(
        (item) => String(item.path || "").replace(/^\/+|\/+$/g, "") === path || (path === "" && item.path === "home")
      );
      if (!page) return { ok: false, reason: `Duda has no page at "/${path}".` };
      return {
        ok: true,
        target: { id: String(page.uuid), kind: "page", label: String(page.title || path).slice(0, 200), adminUrl: "" }
      };
    },
    async read(connection, target, keys) {
      const page = await dudaJson(request, connection, "GET", `/pages/${encodeURIComponent(target.id)}`);
      return Object.fromEntries(keys.map((key) => [key, nullable(page?.seo?.[key])]));
    },
    async write(connection, target, values) {
      const page = await dudaJson(request, connection, "GET", `/pages/${encodeURIComponent(target.id)}`);
      const seo = { ...(page?.seo || {}) };
      for (const [key, value] of Object.entries(values)) seo[key] = value ?? "";
      await dudaJson(request, connection, "PATCH", `/pages/${encodeURIComponent(target.id)}`, { seo });
    },
    async afterApply(connection, targets, options = {}) {
      if (!options.publish) return { ok: true, published: false };
      await dudaJson(request, connection, "POST", "/publish", {});
      return { ok: true, published: true };
    }
  };
}
