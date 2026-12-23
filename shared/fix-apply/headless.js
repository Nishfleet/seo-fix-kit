import { lastPathSegment, nullable } from "./head-html.js";
import { translatedRefusalFor } from "./locale.js";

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

export function createStrapiAdapter({ request, fetchPage }) {
  const load = async (connection, target) =>
    (await strapiJson(request, connection, "GET", `/${target.kind}/${encodeURIComponent(target.id)}?populate=seo`))
      ?.data || {};
  return {
    provider: "strapi",
    label: "Strapi",
    supportedKeys: (connection, target) => Object.keys(target?.fields || {}),
    async resolve(connection, pageUrl) {
      const translated = await translatedRefusalFor(
        pageUrl,
        connection,
        "Strapi",
        "that locale's version of the entry in Strapi",
        async () => {
          const list = await strapiJson(request, connection, "GET", "/i18n/locales");
          const rows = Array.isArray(list) ? list : list?.data || [];
          return { locales: rows.map((row) => row.code), defaultLocale: rows.find((row) => row.isDefault)?.code || "" };
        },
        fetchPage
      );
      if (translated) return translated;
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
    async precheck(connection, options = {}) {
      if (!options.publish || options.publishAll) return { ok: true };
      // upstream: https://developer.duda.co/reference/sites-get-site - modification_date is the latest change to the site, API calls included; Duda has no unpublished-changes flag.
      const site = await dudaJson(request, connection, "GET", "");
      if (site?.publish_status !== "PUBLISHED") {
        return {
          ok: false,
          code: "DUDA_UNPUBLISHED_CHANGES",
          error:
            "This Duda site isn't live yet, so publishing would put the whole site live. Apply without publishing, or confirm you want everything published."
        };
      }
      const modified = Date.parse(site?.modification_date || "");
      const published = Date.parse(site?.last_published_date || "");
      if (!Number.isFinite(modified) || !Number.isFinite(published) || modified > published + 1000) {
        return {
          ok: false,
          code: "DUDA_UNPUBLISHED_CHANGES",
          error:
            "This Duda site has other unpublished changes. Publishing would push them live too. Apply without publishing, or confirm you want everything published."
        };
      }
      return { ok: true };
    },
    async afterApply(connection, targets, options = {}) {
      if (!options.publish) return { ok: true, published: false };
      await dudaJson(request, connection, "POST", "/publish", {});
      return { ok: true, published: true };
    }
  };
}

export function payloadJson(request, connection, method, path, body = undefined) {
  return json(
    request,
    `${connection.meta.baseUrl}/api${path}`,
    {
      method,
      headers: {
        accept: "application/json",
        authorization: `${connection.meta.authCollection || "users"} API-Key ${connection.credentials.token}`,
        ...(body === undefined ? {} : { "content-type": "application/json" })
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    },
    "Payload"
  );
}

const payloadSeo = (doc = {}) =>
  doc.meta && typeof doc.meta === "object" && !Array.isArray(doc.meta)
    ? { holder: "meta", map: { title: "title", description: "description", ...seoObjectKeys(doc.meta) } }
    : { holder: "", map: seoObjectKeys(doc) };

export function createPayloadAdapter({ request, fetchPage }) {
  const load = (connection, target) =>
    payloadJson(request, connection, "GET", `/${target.kind}/${encodeURIComponent(target.id)}?depth=0`);
  const holderOf = (doc, target) => (target.holder ? doc[target.holder] || {} : doc);
  return {
    provider: "payload",
    label: "Payload",
    supportedKeys: (connection, target) => Object.keys(target?.fields || {}),
    async resolve(connection, pageUrl) {
      const translated = await translatedRefusalFor(
        pageUrl,
        connection,
        "Payload",
        "the document's fields for that locale in the Payload admin",
        () => null,
        fetchPage
      );
      if (translated) return translated;
      const slug = lastPathSegment(pageUrl);
      for (const collection of connection.meta.collections || []) {
        const query = new URLSearchParams({ "where[slug][equals]": slug, limit: "1", depth: "0" });
        const doc = (await payloadJson(request, connection, "GET", `/${collection}?${query}`))?.docs?.[0];
        if (doc?.id !== undefined) {
          const seo = payloadSeo(doc);
          return {
            ok: true,
            target: {
              id: String(doc.id),
              kind: collection,
              label: String(doc.title || slug).slice(0, 200),
              adminUrl: `${connection.meta.baseUrl}/admin/collections/${collection}/${encodeURIComponent(doc.id)}`,
              holder: seo.holder,
              fields: seo.map
            }
          };
        }
      }
      return {
        ok: false,
        reason: `No Payload document in ${(connection.meta.collections || []).join(", ") || "your collections"} has the slug "${slug}".`
      };
    },
    async read(connection, target, keys) {
      const seo = holderOf(await load(connection, target), target);
      return Object.fromEntries(keys.map((key) => [key, seoValue(seo[target.fields[key]], key)]));
    },
    async write(connection, target, values) {
      const doc = await load(connection, target);
      const seo = { ...holderOf(doc, target) };
      for (const [key, value] of Object.entries(values)) seo[target.fields[key]] = seoInput(value, key);
      const patch = target.holder ? { [target.holder]: seo } : seo;
      const draft = doc._status === "draft";
      await payloadJson(
        request,
        connection,
        "PATCH",
        `/${target.kind}/${encodeURIComponent(target.id)}?depth=0${draft ? "&draft=true" : ""}`,
        doc._status ? { ...patch, _status: doc._status } : patch
      );
    }
  };
}

export const DATOCMS_HOST = "site-api.datocms.com";

export function datoJson(request, connection, method, path, body = undefined) {
  return json(
    request,
    `https://${DATOCMS_HOST}${path}`,
    {
      method,
      headers: {
        accept: "application/json",
        authorization: `Bearer ${connection.credentials.token}`,
        "x-api-version": "3",
        ...(body === undefined ? {} : { "content-type": "application/vnd.api+json" })
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    },
    "DatoCMS"
  );
}

export async function datoModels(request, connection) {
  const types = (await datoJson(request, connection, "GET", "/item-types"))?.data || [];
  const models = [];
  for (const type of types.slice(0, 40)) {
    const fields = (await datoJson(request, connection, "GET", `/item-types/${type.id}/fields`))?.data || [];
    const slug = fields.find((field) => field.attributes?.field_type === "slug");
    const seo = fields.find((field) => field.attributes?.field_type === "seo");
    if (slug && seo)
      models.push({
        id: String(type.id),
        name: String(type.attributes?.name || type.attributes?.api_key || type.id).slice(0, 80),
        slug: slug.attributes.api_key,
        seo: seo.attributes.api_key,
        localized: Boolean(seo.attributes.localized)
      });
    if (models.length >= 20) break;
  }
  return models;
}

const DATO_FIELDS = { title: "title", description: "description" };

export function createDatoCmsAdapter({ request }) {
  const load = async (connection, id) => (await datoJson(request, connection, "GET", `/items/${id}`))?.data || {};
  const seoOf = (item, target) => {
    const value = item.attributes?.[target.seoField];
    const seo = target.locale ? value?.[target.locale] : value;
    return seo && typeof seo === "object" ? seo : {};
  };
  return {
    provider: "datocms",
    label: "DatoCMS",
    supportedKeys: () => Object.keys(DATO_FIELDS),
    async resolve(connection, pageUrl) {
      const translated = await translatedRefusalFor(
        pageUrl,
        connection,
        "DatoCMS",
        "the record's SEO field for that locale in DatoCMS",
        async () => {
          const locales = (await datoJson(request, connection, "GET", "/site"))?.data?.attributes?.locales || [];
          return { locales, defaultLocale: locales[0] || "" };
        }
      );
      if (translated) return translated;
      const slug = lastPathSegment(pageUrl);
      for (const model of connection.meta.models || []) {
        const query = new URLSearchParams({
          "filter[type]": model.id,
          [`filter[fields][${model.slug}][eq]`]: slug,
          "page[limit]": "1"
        });
        const item = (await datoJson(request, connection, "GET", `/items?${query}`))?.data?.[0];
        if (item?.id)
          return {
            ok: true,
            target: {
              id: String(item.id),
              kind: model.id,
              label: `${model.name}: ${slug}`.slice(0, 200),
              adminUrl: "",
              seoField: model.seo,
              locale: model.localized ? connection.meta.locale || "en" : ""
            }
          };
      }
      return { ok: false, reason: `No DatoCMS record with an SEO field has the slug "${slug}".` };
    },
    async read(connection, target, keys) {
      const seo = seoOf(await load(connection, target.id), target);
      return Object.fromEntries(keys.map((key) => [key, nullable(seo[DATO_FIELDS[key]])]));
    },
    async write(connection, target, values) {
      const item = await load(connection, target.id);
      const seo = { ...seoOf(item, target) };
      for (const [key, value] of Object.entries(values)) seo[DATO_FIELDS[key]] = value ?? null;
      const current = item.attributes?.[target.seoField];
      const next = target.locale ? { ...(current || {}), [target.locale]: seo } : seo;
      await datoJson(request, connection, "PUT", `/items/${target.id}`, {
        data: { type: "item", id: target.id, attributes: { [target.seoField]: next } }
      });
      if (item.meta?.status === "published")
        await datoJson(request, connection, "PUT", `/items/${target.id}/publish`, undefined);
    }
  };
}
