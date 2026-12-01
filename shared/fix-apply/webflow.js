import { comparableHost } from "./ops.js";

export const WEBFLOW_SCOPES = ["sites:read", "sites:write", "pages:read", "pages:write"];
const API = "https://api.webflow.com/v2";
const KEYS = ["title", "description", "og:title", "og:description"];

export async function webflowJson(request, connection, method, path, body = undefined) {
  const response = await request(`${API}${path}`, {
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

function nullable(value) {
  return value === undefined || value === null || value === "" ? null : String(value);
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

  async function readPage(connection, target) {
    return webflowJson(request, connection, "GET", `/pages/${encodeURIComponent(target.id)}`);
  }

  return {
    provider: "webflow",
    label: "Webflow",
    supportedKeys: (connection, target) => (target?.kind === "static" ? KEYS : []),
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
            adminUrl: `https://webflow.com/dashboard/sites/${encodeURIComponent(connection.meta.shortName || "")}/general`
          }
        };
      }
      return {
        ok: false,
        reason:
          "This URL is a CMS collection item or is not a Webflow page. Edit CMS item SEO fields in the Webflow Editor."
      };
    },
    async read(connection, target, keys) {
      const page = await readPage(connection, target);
      const values = {
        title: nullable(page?.seo?.title),
        description: nullable(page?.seo?.description),
        "og:title": page?.openGraph?.titleCopied ? null : nullable(page?.openGraph?.title),
        "og:description": page?.openGraph?.descriptionCopied ? null : nullable(page?.openGraph?.description)
      };
      return Object.fromEntries(keys.map((key) => [key, values[key] ?? null]));
    },
    async write(connection, target, values) {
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
      await webflowJson(request, connection, "PUT", `/pages/${encodeURIComponent(target.id)}`, { seo, openGraph });
    },
    async precheck(connection, options = {}) {
      if (!options.publish || options.publishAll) return { ok: true };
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
    async afterApply(connection, targets, options = {}) {
      if (!options.publish) return { ok: true, published: false };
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
