import { FIELD_KEYS } from "./ops.js";

export const WORDPRESS_APP_ID = "2f6c3c9e-5b1a-4f0e-9a51-5e0f1c7a9d42";
export const WORDPRESS_PLUGIN_NAMESPACE = "seofixkit/v1";

function authHeader(credentials = {}) {
  return `Basic ${btoa(`${credentials.userLogin}:${credentials.appPassword}`)}`;
}

function endpoint(restRoot, route, query = {}) {
  const root = String(restRoot || "");
  const params = new URLSearchParams(query);
  if (root.includes("?rest_route=")) {
    const url = new URL(root);
    url.searchParams.set("rest_route", `/${route}`);
    for (const [key, value] of params) url.searchParams.set(key, value);
    return url.href;
  }
  const url = new URL(route, root.endsWith("/") ? root : `${root}/`);
  for (const [key, value] of params) url.searchParams.set(key, value);
  return url.href;
}

async function wpJson(request, connection, method, route, query = {}, body = undefined) {
  const response = await request(endpoint(connection.meta.restRoot, route, query), {
    method,
    headers: {
      accept: "application/json",
      authorization: authHeader(connection.credentials),
      ...(body === undefined ? {} : { "content-type": "application/json" })
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!response.ok) {
    const message = data?.message || `HTTP ${response.status}`;
    const error = new Error(
      String(message)
        .replace(/<[^>]*>/g, "")
        .replace(/[<>]/g, "")
        .slice(0, 300)
    );
    error.status = response.status;
    error.code = data?.code || "";
    throw error;
  }
  return data;
}

export function createWordPressAdapter({ request }) {
  return {
    provider: "wordpress",
    label: "WordPress",
    supportedKeys: () => FIELD_KEYS,
    async resolve(connection, pageUrl) {
      try {
        const data = await wpJson(request, connection, "GET", `${WORDPRESS_PLUGIN_NAMESPACE}/resolve`, {
          url: pageUrl
        });
        if (!data?.id) return { ok: false, reason: "WordPress could not find a post or page at this URL." };
        return {
          ok: true,
          target: {
            id: String(data.id),
            kind: String(data.type || "post"),
            label: String(data.title || pageUrl).slice(0, 200),
            adminUrl: String(data.editLink || ""),
            seoPlugin: String(data.seoPlugin || "")
          }
        };
      } catch (error) {
        if (error.status === 404 && /rest_no_route/.test(error.code)) {
          return {
            ok: false,
            reason: "Install and activate the SEO Fix Kit Connector plugin on this WordPress site, then try again."
          };
        }
        if (error.status === 404) return { ok: false, reason: "WordPress could not find a post or page at this URL." };
        throw error;
      }
    },
    async read(connection, target, keys) {
      const data = await wpJson(request, connection, "GET", `${WORDPRESS_PLUGIN_NAMESPACE}/fields`, { id: target.id });
      const fields = data?.fields || {};
      return Object.fromEntries(keys.map((key) => [key, emptyToNull(fields[key])]));
    },
    async write(connection, target, values) {
      await wpJson(
        request,
        connection,
        "POST",
        `${WORDPRESS_PLUGIN_NAMESPACE}/fields`,
        {},
        { id: target.id, fields: values }
      );
    }
  };
}

function emptyToNull(value) {
  return value === undefined || value === null || value === "" ? null : String(value);
}

export async function wordpressSiteInfo(request, restRoot) {
  const response = await request(restRoot, { headers: { accept: "application/json" } });
  if (!response.ok) throw new Error(`The WordPress REST API answered HTTP ${response.status}.`);
  const index = await response.json();
  const authorize = index?.authentication?.["application-passwords"]?.endpoints?.authorization || "";
  return {
    name: String(index?.name || "").slice(0, 200),
    home: String(index?.home || index?.url || ""),
    authorizeUrl: String(authorize),
    pluginInstalled: Array.isArray(index?.namespaces) && index.namespaces.includes(WORDPRESS_PLUGIN_NAMESPACE)
  };
}

export function restRootFromLinkHeader(linkHeader = "", siteUrl = "") {
  const match = String(linkHeader).match(/<([^>]+)>\s*;\s*rel="https:\/\/api\.w\.org\/"/);
  if (match) return match[1];
  return new URL("/wp-json/", siteUrl).href;
}

export async function wordpressCurrentUser(request, connection) {
  return wpJson(request, connection, "GET", "wp/v2/users/me", { context: "edit" });
}

export async function revokeWordPressAppPassword(request, connection) {
  const passwords = await wpJson(request, connection, "GET", "wp/v2/users/me/application-passwords");
  const ours = (Array.isArray(passwords) ? passwords : []).filter((item) => item.app_id === WORDPRESS_APP_ID);
  for (const item of ours) {
    await wpJson(request, connection, "DELETE", `wp/v2/users/me/application-passwords/${item.uuid}`);
  }
  return ours.length;
}
