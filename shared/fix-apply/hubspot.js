import { headWithJsonLd, jsonLdFromHead, nullable } from "./head-html.js";
import { comparableHost } from "./ops.js";

export const HUBSPOT_SCOPES = ["content", "oauth"];
const API = "https://api.hubapi.com";
const FIELDS = { title: "htmlTitle", description: "metaDescription", canonical: "linkRelCanonicalUrl" };
const KINDS = {
  "site-page": "/cms/v3/pages/site-pages",
  "landing-page": "/cms/v3/pages/landing-pages",
  post: "/cms/v3/blogs/posts"
};

export async function hubspotJson(request, connection, method, path, body = undefined) {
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
    const error = new Error(`HubSpot: ${String(data?.message || `HTTP ${response.status}`).slice(0, 300)}`);
    error.status = response.status;
    throw error;
  }
  return data;
}

const REDIRECTS = "/cms/v3/url-redirects";
const SITE_KIND = "site";
const REDIRECT_PAGES = 20;

const routeOf = (value = "") => {
  const text = String(value || "").trim();
  const path = text.startsWith("/") ? text : text.includes("/") ? text.slice(text.indexOf("/")) : `/${text}`;
  return (path.split(/[?#]/)[0].replace(/\/+$/, "") || "/").toLowerCase();
};

export async function hubspotRedirectFor(request, connection, pageUrl) {
  const route = routeOf(new URL(pageUrl).pathname);
  let after = "";
  for (let page = 0; page < REDIRECT_PAGES; page += 1) {
    const data = await hubspotJson(
      request,
      connection,
      "GET",
      `${REDIRECTS}?limit=100${after ? `&after=${encodeURIComponent(after)}` : ""}`
    );
    const found = (data?.results || []).find((item) => routeOf(item?.routePrefix) === route);
    if (found) return found;
    after = String(data?.paging?.next?.after || "");
    if (!after) return null;
  }
  return null;
}

const pathOf = (url = "") => {
  try {
    return new URL(url).pathname.replace(/\/+$/, "") || "/";
  } catch {
    return "";
  }
};

export function createHubSpotAdapter({ request }) {
  return {
    provider: "hubspot",
    label: "HubSpot",
    supportedKeys: (connection, target) =>
      target?.kind === SITE_KIND ? ["redirect"] : [...Object.keys(FIELDS), "jsonLd"],
    async resolve(connection, pageUrl) {
      const host = comparableHost(pageUrl);
      const path = pathOf(pageUrl);
      const slug = path === "/" ? "" : path.slice(1);
      for (const [kind, base] of Object.entries(KINDS)) {
        const data = await hubspotJson(request, connection, "GET", `${base}?slug=${encodeURIComponent(slug)}&limit=10`);
        const item = (data?.results || []).find(
          (result) => comparableHost(result.url) === host && pathOf(result.url) === path
        );
        if (item)
          return {
            ok: true,
            target: {
              id: String(item.id),
              kind,
              label: String(item.name || item.htmlTitle || path).slice(0, 200),
              adminUrl: `https://app.hubspot.com/pages/${connection.meta.portalId}/editor/${item.id}`
            }
          };
      }
      return {
        ok: true,
        target: {
          id: "site",
          kind: SITE_KIND,
          label: path,
          adminUrl: `https://app.hubspot.com/content-settings/${connection.meta.portalId}/redirects`,
          pageUrl
        }
      };
    },
    async read(connection, target, keys) {
      if (target.kind === SITE_KIND) {
        if (!keys.includes("redirect")) return {};
        const found = await hubspotRedirectFor(request, connection, target.pageUrl);
        return { redirect: found?.destination ? new URL(found.destination, target.pageUrl).href : null };
      }
      const item = await hubspotJson(
        request,
        connection,
        "GET",
        `${KINDS[target.kind]}/${encodeURIComponent(target.id)}`
      );
      return Object.fromEntries(
        keys.map((key) => [key, key === "jsonLd" ? jsonLdFromHead(item?.headHtml) : nullable(item?.[FIELDS[key]])])
      );
    },
    async write(connection, target, values) {
      if (target.kind === SITE_KIND) {
        for (const key of Object.keys(values)) if (key !== "redirect") throw new Error(`HubSpot cannot set ${key}.`);
        if (!("redirect" in values)) return;
        const found = await hubspotRedirectFor(request, connection, target.pageUrl);
        if (!values.redirect) {
          if (found?.id)
            await hubspotJson(request, connection, "DELETE", `${REDIRECTS}/${encodeURIComponent(found.id)}`);
          return;
        }
        if (found?.id)
          await hubspotJson(request, connection, "PATCH", `${REDIRECTS}/${encodeURIComponent(found.id)}`, {
            destination: values.redirect,
            redirectStyle: 301
          });
        else
          await hubspotJson(request, connection, "POST", REDIRECTS, {
            routePrefix: pathOf(target.pageUrl),
            destination: values.redirect,
            redirectStyle: 301
          });
        return;
      }
      const update = {};
      if ("jsonLd" in values) {
        const item = await hubspotJson(
          request,
          connection,
          "GET",
          `${KINDS[target.kind]}/${encodeURIComponent(target.id)}`
        );
        update.headHtml = headWithJsonLd(item?.headHtml, values.jsonLd);
      }
      for (const [key, value] of Object.entries(values)) if (FIELDS[key]) update[FIELDS[key]] = value ?? "";
      await hubspotJson(request, connection, "PATCH", `${KINDS[target.kind]}/${encodeURIComponent(target.id)}`, update);
    }
  };
}
