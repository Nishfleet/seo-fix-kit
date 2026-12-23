import { seoPluginIdsIn } from "../platform-seo-audit.js";
import { linkTextTo, setContentLinks } from "./content-links.js";
import {
  ALT_KEYS,
  FIELD_KEYS,
  SITE_KEYS,
  LINK_KEYS,
  altSource,
  fieldLabel,
  isAltKey,
  isLinkKey,
  linkTarget,
  stripTags
} from "./ops.js";

export const WORDPRESS_APP_ID = "2f6c3c9e-5b1a-4f0e-9a51-5e0f1c7a9d42";
export const WORDPRESS_PLUGIN_NAMESPACE = "seofixkit/v1";

const authHeader = (credentials = {}) => `Basic ${btoa(`${credentials.userLogin}:${credentials.appPassword}`)}`;

function endpoint(restRoot, route, query = {}) {
  const root = String(restRoot || "");
  const params = new URLSearchParams(
    Object.entries(query).flatMap(([key, value]) =>
      Array.isArray(value) ? value.map((item) => [`${key}[]`, item]) : [[key, value]]
    )
  );
  if (root.includes("?rest_route=")) {
    const url = new URL(root);
    url.searchParams.set("rest_route", `/${route}`);
    for (const [key, value] of params) url.searchParams.append(key, value);
    return url.href;
  }
  const url = new URL(route, root.endsWith("/") ? root : `${root}/`);
  for (const [key, value] of params) url.searchParams.append(key, value);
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
    const error = new Error(stripTags(message).slice(0, 300));
    error.status = response.status;
    error.code = data?.code || "";
    throw error;
  }
  return data;
}

const SITE_KIND = "site";
const HAND_EDIT_SEO_PLUGINS = { slimseo: "Slim SEO", squirrly: "Squirrly SEO", smartcrawl: "SmartCrawl" };
const SEO_PLUGINS_SINCE_1_12 = { tsf: "The SEO Framework", ...HAND_EDIT_SEO_PLUGINS };
const OLD_CONNECTOR_KEYS = ["description", "canonical", "og:title", "og:description", "og:image", "robots"];
export const CONNECTOR_SEO_PLUGIN_VERSION = "1.12.0";

export function connectorOlderThan(version = "", wanted = CONNECTOR_SEO_PLUGIN_VERSION) {
  const have = String(version)
    .split(".")
    .map((part) => parseInt(part, 10) || 0);
  const need = String(wanted)
    .split(".")
    .map((part) => parseInt(part, 10) || 0);
  for (let index = 0; index < 3; index += 1) {
    if ((have[index] || 0) !== (need[index] || 0)) return (have[index] || 0) < (need[index] || 0);
  }
  return false;
}

async function headSeoPlugin(request, pageUrl) {
  try {
    const response = await request(pageUrl, { headers: { accept: "text/html" } });
    if (!response.ok) return "";
    const html = await response.text();
    const head = html.slice(0, Math.max(html.search(/<\/head>/i), 0) || 200_000);
    return seoPluginIdsIn(head).find((id) => SEO_PLUGINS_SINCE_1_12[id]) || "";
  } catch {
    return "";
  }
}

function redirectPath(pageUrl = "") {
  const url = new URL(pageUrl);
  return url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : "/";
}

const siteTarget = (pageUrl) => ({
  id: "site",
  kind: SITE_KIND,
  label: redirectPath(pageUrl) === "/robots.txt" ? "Site settings" : redirectPath(pageUrl),
  adminUrl: "",
  pageUrl
});

export function createWordPressAdapter({ request }) {
  async function contentRoute(connection, target) {
    const type = await wpJson(request, connection, "GET", `wp/v2/types/${encodeURIComponent(target.kind)}`, {
      context: "edit"
    });
    const base = String(type?.rest_base || "");
    if (!/^[\w-]+$/.test(base)) throw new Error("WordPress does not expose this kind of page to its REST API.");
    return `${String(type?.rest_namespace || "wp/v2").replace(/[^\w/-]/g, "")}/${base}/${encodeURIComponent(target.id)}`;
  }
  async function rawContent(connection, target) {
    const route = await contentRoute(connection, target);
    const post = await wpJson(request, connection, "GET", route, { context: "edit", _fields: "content" });
    if (typeof post?.content?.raw !== "string")
      throw new Error("WordPress did not return this page's editable content.");
    return { route, raw: post.content.raw };
  }
  return {
    provider: "wordpress",
    label: "WordPress",
    supportedKeys: (connection, target) =>
      target?.kind === SITE_KIND
        ? redirectPath(target.pageUrl) === "/robots.txt"
          ? SITE_KEYS
          : ["redirect"]
        : HAND_EDIT_SEO_PLUGINS[target?.seoPlugin]
          ? ["jsonLd", ALT_KEYS, LINK_KEYS]
          : [
              ...FIELD_KEYS.filter(
                (key) => !SITE_KEYS.includes(key) && !(target?.outdatedConnector && OLD_CONNECTOR_KEYS.includes(key))
              ),
              ALT_KEYS,
              LINK_KEYS
            ],
    handEdit: (op, target) =>
      target?.outdatedConnector && OLD_CONNECTOR_KEYS.includes(op.key)
        ? {
            reason: `Update the SEO Fix Kit Connector to ${CONNECTOR_SEO_PLUGIN_VERSION} or later first. The version on this site (${target.connectorVersion || "an older one"}) would print a second ${fieldLabel(op.key)} next to ${SEO_PLUGINS_SINCE_1_12[target.seoPlugin]}'s. Until then, change it in ${SEO_PLUGINS_SINCE_1_12[target.seoPlugin]}'s settings for this page.`,
            ...(typeof op.value === "string" ? { copyText: op.value } : {}),
            editUrl: target.adminUrl
          }
        : HAND_EDIT_SEO_PLUGINS[target?.seoPlugin]
          ? {
              reason: `${HAND_EDIT_SEO_PLUGINS[target.seoPlugin]} prints this page's ${fieldLabel(op.key)}. Change it in ${HAND_EDIT_SEO_PLUGINS[target.seoPlugin]}'s settings for this page, so the page doesn't end up with two.`,
              ...(typeof op.value === "string" ? { copyText: op.value } : {}),
              editUrl: target.adminUrl
            }
          : null,
    async resolve(connection, pageUrl) {
      try {
        const data = await wpJson(request, connection, "GET", `${WORDPRESS_PLUGIN_NAMESPACE}/resolve`, {
          url: pageUrl
        });
        if (!data?.id) return { ok: true, target: siteTarget(pageUrl) };
        const connectorVersion = String(data.version || "");
        const outdated = connectorOlderThan(connectorVersion);
        const reported = String(data.seoPlugin || "");
        const seenInHead = !reported && outdated ? await headSeoPlugin(request, pageUrl) : "";
        const seoPlugin = reported || seenInHead;
        return {
          ok: true,
          target: {
            id: String(data.id),
            kind: String(data.type || "post"),
            label: String(data.title || pageUrl).slice(0, 200),
            adminUrl: String(data.editLink || ""),
            seoPlugin,
            connectorVersion,
            ...(seenInHead ? { outdatedConnector: true } : {}),
            pageUrl
          }
        };
      } catch (error) {
        if (error.status === 404 && /rest_no_route/.test(error.code)) {
          return {
            ok: false,
            reason: "Install and activate the SEO Fix Kit Connector plugin on this WordPress site, then try again."
          };
        }
        if (error.status === 404) return { ok: true, target: siteTarget(pageUrl) };
        throw error;
      }
    },
    async read(connection, target, keys) {
      if (target.kind === SITE_KIND && keys.some((key) => SITE_KEYS.includes(key))) {
        const settings = await wordpressSiteSettings(request, connection);
        if (keys.includes("robotsTxt") && settings.physicalRobots)
          throw new Error(
            "This site has a robots.txt file on the server, which WordPress can't replace. Remove or rename that file first."
          );
        return Object.fromEntries(
          keys.map((key) => [
            key,
            key === "robotsTxt"
              ? emptyToNull(settings.robotsTxt)
              : key === "indexNowKey"
                ? emptyToNull(settings.indexNowKey)
                : key === "contentSignal"
                  ? emptyToNull(settings.contentSignal)
                  : (settings.crawlCleanup || []).length
                    ? settings.crawlCleanup.join(", ")
                    : null
          ])
        );
      }
      const redirect = {};
      if (keys.includes("redirect")) {
        const path = redirectPath(target.pageUrl);
        const rule = (await wordpressRedirects(request, connection)).find((item) => item.from === path);
        redirect.redirect = rule?.to || null;
        keys = keys.filter((key) => key !== "redirect");
        if (!keys.length) return redirect;
      }
      const linkKeys = keys.filter(isLinkKey);
      const links = {};
      if (linkKeys.length) {
        const { raw } = await rawContent(connection, target);
        for (const key of linkKeys) links[key] = linkTextTo(raw, linkTarget(key), target.pageUrl);
      }
      keys = keys.filter((key) => !isLinkKey(key));
      if (!keys.length) return { ...redirect, ...links };
      const altKeys = keys.filter(isAltKey);
      const data = await wpJson(request, connection, "GET", `${WORDPRESS_PLUGIN_NAMESPACE}/fields`, {
        id: target.id,
        ...(altKeys.length ? { alts: altKeys.map(altSource) } : {})
      });
      const fields = data?.fields || {};
      const alts = Array.isArray(data?.alts) ? data.alts : [];
      if (altKeys.length && alts.length !== altKeys.length) {
        throw new Error("Update the SEO Fix Kit Connector plugin to its latest version to set image alt text.");
      }
      return Object.fromEntries([
        ...Object.entries(redirect),
        ...Object.entries(links),
        ...keys.map((key) => {
          if (!isAltKey(key)) return [key, emptyToNull(fields[key])];
          const alt = alts[altKeys.indexOf(key)];
          if (!alt?.found) throw new Error("WordPress can't find that image in the page or the media library.");
          return [key, typeof alt.alt === "string" ? alt.alt : null];
        })
      ]);
    },
    async write(connection, target, values) {
      if (target.kind === SITE_KIND && SITE_KEYS.some((key) => key in values)) {
        const body = {};
        if ("robotsTxt" in values) body.robotsTxt = values.robotsTxt ?? "";
        if ("indexNowKey" in values) body.indexNowKey = values.indexNowKey ?? "";
        if ("contentSignal" in values) body.contentSignal = values.contentSignal ?? "";
        if ("crawlCleanup" in values)
          body.crawlCleanup = values.crawlCleanup ? values.crawlCleanup.split(/,\s*/).filter(Boolean) : [];
        await wordpressSiteSettings(request, connection, body);
        return;
      }
      if ("redirect" in values) {
        await wordpressRedirects(request, connection, [
          { from: redirectPath(target.pageUrl), to: values.redirect ?? "" }
        ]);
        values = Object.fromEntries(Object.entries(values).filter(([key]) => key !== "redirect"));
        if (!Object.keys(values).length) return;
      }
      const linkValues = Object.fromEntries(
        Object.entries(values)
          .filter(([key]) => isLinkKey(key))
          .map(([key, value]) => [linkTarget(key), value])
      );
      if (Object.keys(linkValues).length) {
        const { route, raw } = await rawContent(connection, target);
        const next = setContentLinks(raw, target.pageUrl, linkValues);
        if (next !== raw) await wpJson(request, connection, "POST", route, {}, { content: next });
      }
      values = Object.fromEntries(Object.entries(values).filter(([key]) => !isLinkKey(key)));
      if (!Object.keys(values).length) return;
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

const emptyToNull = (value) => (value === undefined || value === null || value === "" ? null : String(value));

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

/** @param {(url: string, init?: RequestInit) => Promise<Response>} request @param {{ meta: { restRoot: string }, credentials: { userLogin: string, appPassword: string } }} connection @returns {Promise<string>} */
export async function wordpressPasswordInUse(request, connection) {
  const item = await wpJson(request, connection, "GET", "wp/v2/users/me/application-passwords/introspect");
  if (!item?.uuid) throw new Error("WordPress did not say which application password is in use.");
  return String(item.uuid);
}

/** @param {(url: string, init?: RequestInit) => Promise<Response>} request @param {{ meta: { restRoot: string }, credentials: { userLogin: string, appPassword: string } }} connection @param {string} uuid */
export async function deleteWordPressAppPassword(request, connection, uuid) {
  try {
    await wpJson(request, connection, "DELETE", `wp/v2/users/me/application-passwords/${encodeURIComponent(uuid)}`);
  } catch (error) {
    if (error?.status !== 404) throw error;
  }
}

/** @param {(url: string, init?: RequestInit) => Promise<Response>} request @param {{ meta: { restRoot: string }, credentials: { userLogin: string, appPassword: string } }} connection @param {Date} [now] */
export async function replaceWordPressAppPassword(request, connection, now = new Date()) {
  const previousUuid = await wordpressPasswordInUse(request, connection);
  const created = await wpJson(
    request,
    connection,
    "POST",
    "wp/v2/users/me/application-passwords",
    {},
    { name: `SEO Fix Kit (${now.toISOString().slice(0, 19).replace("T", " ")} UTC)`, app_id: WORDPRESS_APP_ID }
  );
  if (!created?.uuid || !created?.password) throw new Error("WordPress did not return a new application password.");
  const credentials = {
    userLogin: connection.credentials.userLogin,
    appPassword: String(created.password),
    uuid: String(created.uuid)
  };
  try {
    if ((await wordpressPasswordInUse(request, { ...connection, credentials })) !== credentials.uuid)
      throw new Error("WordPress did not accept the new application password.");
  } catch (error) {
    await deleteWordPressAppPassword(request, connection, credentials.uuid).catch(() => {});
    throw error;
  }
  return { credentials, previousUuid };
}

export async function revokeWordPressAppPassword(request, connection) {
  const passwords = await wpJson(request, connection, "GET", "wp/v2/users/me/application-passwords");
  const own = connection.credentials?.uuid || (await wordpressPasswordInUse(request, connection).catch(() => ""));
  const ours = (Array.isArray(passwords) ? passwords : [])
    .filter((item) => item.app_id === WORDPRESS_APP_ID)
    .sort((a, b) => Number(a.uuid === own) - Number(b.uuid === own));
  for (const item of ours) {
    await wpJson(request, connection, "DELETE", `wp/v2/users/me/application-passwords/${item.uuid}`);
  }
  return ours.length;
}

export async function wordpressNotFound(request, connection) {
  const data = await wpJson(request, connection, "GET", `${WORDPRESS_PLUGIN_NAMESPACE}/404s`);
  return Array.isArray(data?.items) ? data.items : [];
}

export async function wordpressRedirects(request, connection, redirects = undefined) {
  const data =
    redirects === undefined
      ? await wpJson(request, connection, "GET", `${WORDPRESS_PLUGIN_NAMESPACE}/redirects`)
      : await wpJson(request, connection, "POST", `${WORDPRESS_PLUGIN_NAMESPACE}/redirects`, {}, { redirects });
  return Array.isArray(data?.redirects) ? data.redirects : [];
}

export async function wordpressSiteSchema(request, connection, jsonLd = undefined) {
  const data =
    jsonLd === undefined
      ? await wpJson(request, connection, "GET", `${WORDPRESS_PLUGIN_NAMESPACE}/site-schema`)
      : await wpJson(request, connection, "POST", `${WORDPRESS_PLUGIN_NAMESPACE}/site-schema`, {}, { jsonLd });
  return String(data?.jsonLd || "");
}

export async function wordpressSiteSettings(request, connection, body = undefined) {
  try {
    return body === undefined
      ? await wpJson(request, connection, "GET", `${WORDPRESS_PLUGIN_NAMESPACE}/site-settings`)
      : await wpJson(request, connection, "POST", `${WORDPRESS_PLUGIN_NAMESPACE}/site-settings`, {}, body);
  } catch (error) {
    if (error.status === 404 && /rest_no_route/.test(error.code))
      throw new Error(
        "Update the SEO Fix Kit Connector plugin to its latest version to change robots.txt or crawl cleanup.",
        { cause: error }
      );
    throw error;
  }
}
