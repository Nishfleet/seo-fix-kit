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
    supportedKeys: () => [...Object.keys(FIELDS), "jsonLd"],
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
      return { ok: false, reason: "HubSpot has no page or blog post at this URL." };
    },
    async read(connection, target, keys) {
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
