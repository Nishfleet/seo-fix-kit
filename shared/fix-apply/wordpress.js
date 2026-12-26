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
  stripTags,
  versionConflict
} from "./ops.js";

/** @typedef {import("./types").FixRequest} FixRequest */
/** @typedef {import("./types").FieldValues} FieldValues */
/** @typedef {import("./types").StatusError & { code?: unknown }} WordPressError */
/** @typedef {{ userLogin: string, appPassword: string, uuid?: string, revokeUuid?: string }} WordPressCredentials */
/** @typedef {import("./types").FixConnection<{ restRoot: string }, WordPressCredentials>} WordPressConnection */
/** @typedef {Pick<WordPressConnection, "meta" | "credentials">} WordPressAuth */
/** @typedef {import("./types").FixTarget & { id: string, kind: string, pageUrl: string, seoPlugin?: string, connectorVersion?: string, outdatedConnector?: boolean }} WordPressTarget */
/** @typedef {{ [field: string]: unknown, message?: unknown, code?: unknown, rest_base?: unknown, rest_namespace?: unknown, content?: { raw?: unknown }, id?: string | number, version?: unknown, seoPlugin?: unknown, type?: unknown, title?: unknown, editLink?: unknown, fields?: Record<string, unknown>, alts?: unknown, uuid?: unknown, password?: unknown, items?: unknown, redirects?: unknown, jsonLd?: unknown }} WordPressData @description what the WordPress REST API and the connector plugin answer */
/** @typedef {{ from: string, to: string, expect?: unknown }} WordPressRedirect */
/** @typedef {{ robotsTxt?: string, indexNowKey?: string, contentSignal?: string, crawlCleanup?: string[], physicalRobots?: boolean, autoRedirects?: boolean, dashboard?: boolean, ga4Id?: string, ga4Elsewhere?: boolean }} WordPressSiteSettings */

export const WORDPRESS_APP_ID = "2f6c3c9e-5b1a-4f0e-9a51-5e0f1c7a9d42";
export const WORDPRESS_PLUGIN_NAMESPACE = "seofixkit/v1";

/** @param {Partial<WordPressCredentials>} [credentials] */
const authHeader = (credentials = {}) => `Basic ${btoa(`${credentials.userLogin}:${credentials.appPassword}`)}`;

/** @param {string} restRoot
 * @param {string} route
 * @param {Record<string, unknown>} [query] */
function endpoint(restRoot, route, query = {}) {
  const root = String(restRoot || "");
  const params = new URLSearchParams(
    Object.entries(query).flatMap(([key, value]) =>
      Array.isArray(value) ? value.map((item) => [`${key}[]`, String(item)]) : [[key, String(value)]]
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

/** @param {FixRequest} request
 * @param {WordPressAuth} connection
 * @param {string} method
 * @param {string} route
 * @param {Record<string, unknown>} [query]
 * @param {unknown} [body]
 * @returns {Promise<WordPressData | null>} */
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
  /** @type {WordPressData | null} */
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!response.ok) {
    const message = data?.message || `HTTP ${response.status}`;
    const error = /** @type {WordPressError} */ (new Error(stripTags(message).slice(0, 300)));
    error.status = response.status;
    error.code = data?.code || "";
    throw error;
  }
  if (method === "GET" && (data === null || typeof data !== "object"))
    throw new Error(
      "WordPress sent an answer we could not read. Check the site for PHP warnings or a security plugin."
    );
  return data;
}

const SITE_KIND = "site";
/** @type {Record<string, string>} */
const HAND_EDIT_SEO_PLUGINS = { slimseo: "Slim SEO", squirrly: "Squirrly SEO", smartcrawl: "SmartCrawl" };
/** @type {Record<string, string>} */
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

/** @param {FixRequest} request
 * @param {string} pageUrl */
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

/** @param {string} pageUrl
 * @returns {WordPressTarget} */
const siteTarget = (pageUrl) => ({
  id: "site",
  kind: SITE_KIND,
  label: redirectPath(pageUrl) === "/robots.txt" ? "Site settings" : redirectPath(pageUrl),
  adminUrl: "",
  pageUrl
});

/** @param {unknown} error */
const wpError = (error) => /** @type {WordPressError} @description wpJson throws WordPressError */ (error);

/** @param {{ request: FixRequest }} deps
 * @returns {import("./types").FixAdapter<WordPressConnection, WordPressTarget>} */
export function createWordPressAdapter({ request }) {
  /** @type {WeakMap<WordPressTarget, Record<string, { value: unknown }>>} what read saw, per target and key */
  const seen = new WeakMap();
  /** @type {Map<string, Set<{ value: unknown }>>} the same records by post and key, as two addresses can be one post */
  const held = new Map();
  /** @param {WordPressTarget} target
   * @param {string} key */
  const storedAs = (target, key) =>
    key === "redirect"
      ? `redirect|${redirectPath(target.pageUrl)}`
      : `${SITE_KEYS.includes(key) ? "site" : target.id}|${key}`;
  /** @param {WordPressTarget} target
   * @param {string} key
   * @param {unknown} value as the plugin sent it, which is what it compares with */
  const remember = (target, key, value) => {
    if (value === undefined) return;
    const records = seen.get(target) || {};
    records[key] ||= { value };
    records[key].value = value;
    seen.set(target, records);
    const name = storedAs(target, key);
    held.set(name, (held.get(name) || new Set()).add(records[key]));
  };
  /** @param {WordPressTarget} target
   * @param {string[]} keys
   * @returns {Record<string, unknown>} */
  const lastRead = (target, keys) => {
    const records = seen.get(target) || {};
    return Object.fromEntries(keys.filter((key) => records[key]).map((key) => [key, records[key].value]));
  };
  /** @description Our own write moved this value, so every target that read the old one now expects the new one.
   * @param {WordPressTarget} target
   * @param {string} key
   * @param {Record<string, unknown>} read what was expected
   * @param {unknown} to what WordPress stored */
  const moved = (target, key, read, to) => {
    if (!(key in read) || to === undefined) return;
    const from = JSON.stringify(read[key]);
    for (const record of held.get(storedAs(target, key)) || [])
      if (JSON.stringify(record.value) === from) record.value = to;
  };
  /** @param {WordPressConnection} connection
   * @param {WordPressTarget} target */
  async function contentRoute(connection, target) {
    const type = await wpJson(request, connection, "GET", `wp/v2/types/${encodeURIComponent(target.kind)}`, {
      context: "edit"
    });
    const base = String(type?.rest_base || "");
    if (!/^[\w-]+$/.test(base)) throw new Error("WordPress does not expose this kind of page to its REST API.");
    return `${String(type?.rest_namespace || "wp/v2").replace(/[^\w/-]/g, "")}/${base}/${encodeURIComponent(target.id)}`;
  }
  /** @param {WordPressConnection} connection
   * @param {WordPressTarget} target */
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
        : HAND_EDIT_SEO_PLUGINS[target?.seoPlugin || ""]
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
            reason: `Update the SEO Fix Kit Connector to ${CONNECTOR_SEO_PLUGIN_VERSION} or later first. The version on this site (${target.connectorVersion || "an older one"}) would print a second ${fieldLabel(op.key)} next to ${SEO_PLUGINS_SINCE_1_12[target.seoPlugin || ""]}'s. Until then, change it in ${SEO_PLUGINS_SINCE_1_12[target.seoPlugin || ""]}'s settings for this page.`,
            ...(typeof op.value === "string" ? { copyText: op.value } : {}),
            editUrl: target.adminUrl
          }
        : HAND_EDIT_SEO_PLUGINS[target?.seoPlugin || ""]
          ? {
              reason: `${HAND_EDIT_SEO_PLUGINS[target.seoPlugin || ""]} prints this page's ${fieldLabel(op.key)}. Change it in ${HAND_EDIT_SEO_PLUGINS[target.seoPlugin || ""]}'s settings for this page, so the page doesn't end up with two.`,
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
      } catch (caught) {
        const error = wpError(caught);
        if (error.status === 404 && /rest_no_route/.test(String(error.code))) {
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
        for (const key of keys) remember(target, key, /** @type {Record<string, unknown>} */ (settings)[key]);
        return Object.fromEntries(
          keys.map((key) => [
            key,
            key === "robotsTxt"
              ? emptyToNull(settings.robotsTxt)
              : key === "indexNowKey"
                ? emptyToNull(settings.indexNowKey)
                : key === "contentSignal"
                  ? emptyToNull(settings.contentSignal)
                  : settings.crawlCleanup?.length
                    ? settings.crawlCleanup.join(", ")
                    : null
          ])
        );
      }
      /** @type {FieldValues} */
      const redirect = {};
      if (keys.includes("redirect")) {
        const path = redirectPath(target.pageUrl);
        const rule = (await wordpressRedirects(request, connection)).find((item) => item.from === path);
        redirect.redirect = rule?.to || null;
        remember(target, "redirect", rule?.to ?? null);
        keys = keys.filter((key) => key !== "redirect");
        if (!keys.length) return redirect;
      }
      const linkKeys = keys.filter(isLinkKey);
      /** @type {FieldValues} */
      const links = {};
      if (linkKeys.length) {
        const { raw } = await rawContent(connection, target);
        for (const key of linkKeys) {
          links[key] = linkTextTo(raw, linkTarget(key), target.pageUrl);
          remember(target, key, links[key]);
        }
      }
      keys = keys.filter((key) => !isLinkKey(key));
      if (!keys.length) return { ...redirect, ...links };
      const altKeys = keys.filter(isAltKey);
      const data = await wpJson(request, connection, "GET", `${WORDPRESS_PLUGIN_NAMESPACE}/fields`, {
        id: target.id,
        ...(altKeys.length ? { alts: altKeys.map(altSource) } : {})
      });
      const fields = data?.fields || {};
      const alts =
        /** @type {({ found?: boolean, alt?: unknown } | null)[]} @description the connector answers one { found, alt } per asked image */ (
          Array.isArray(data?.alts) ? data.alts : []
        );
      if (altKeys.length && alts.length !== altKeys.length) {
        throw new Error("Update the SEO Fix Kit Connector plugin to its latest version to set image alt text.");
      }
      return Object.fromEntries([
        ...Object.entries(redirect),
        ...Object.entries(links),
        ...keys.map((key) => {
          if (!isAltKey(key)) {
            remember(target, key, fields[key]);
            return [key, emptyToNull(fields[key])];
          }
          const alt = alts[altKeys.indexOf(key)];
          if (!alt?.found) throw new Error("WordPress can't find that image in the page or the media library.");
          const text = typeof alt.alt === "string" ? alt.alt : null;
          remember(target, key, text);
          return [key, text];
        })
      ]);
    },
    async write(connection, target, values) {
      let wrote = false;
      /** @description The plugin refuses a whole request when a value moved. That is a version conflict only while nothing of this
       * page is saved yet; after that it is a failed write, so the engine puts the saved part back.
       * @param {unknown} error */
      const refused = (error) => {
        const { code, message } = wpError(error);
        if (code !== "seofixkit_changed") return error;
        return wrote ? Object.assign(/** @type {Error} */ (error), { customerEdit: true }) : versionConflict(message);
      };
      /** @template Result
       * @param {() => Promise<Result>} work
       * @returns {Promise<Result>} */
      const save = async (work) => {
        try {
          const result = await work();
          wrote = true;
          return result;
        } catch (error) {
          throw refused(error);
        }
      };
      if (target.kind === SITE_KIND && SITE_KEYS.some((key) => key in values)) {
        /** @type {Record<string, unknown>} */
        const body = {};
        if ("robotsTxt" in values) body.robotsTxt = values.robotsTxt ?? "";
        if ("indexNowKey" in values) body.indexNowKey = values.indexNowKey ?? "";
        if ("contentSignal" in values) body.contentSignal = values.contentSignal ?? "";
        if ("crawlCleanup" in values)
          body.crawlCleanup = values.crawlCleanup ? values.crawlCleanup.split(/,\s*/).filter(Boolean) : [];
        const keys = Object.keys(body);
        const read = lastRead(target, keys);
        const stored = /** @type {Record<string, unknown>} @description the settings as saved */ (
          await save(() => wordpressSiteSettings(request, connection, { ...body, expected: read }))
        );
        for (const key of keys) moved(target, key, read, stored?.[key]);
        return;
      }
      if ("redirect" in values) {
        const from = redirectPath(target.pageUrl);
        const read = lastRead(target, ["redirect"]);
        const rules = await save(() =>
          wordpressRedirects(request, connection, [
            { from, to: values.redirect ?? "", ...("redirect" in read && { expect: read.redirect }) }
          ])
        );
        moved(target, "redirect", read, rules.find((item) => item.from === from)?.to ?? null);
        values = Object.fromEntries(Object.entries(values).filter(([key]) => key !== "redirect"));
        if (!Object.keys(values).length) return;
      }
      const linkKeys = Object.keys(values).filter(isLinkKey);
      if (linkKeys.length) {
        const { route, raw } = await rawContent(connection, target);
        const read = lastRead(target, linkKeys);
        if (Object.entries(read).some(([key, text]) => linkTextTo(raw, linkTarget(key), target.pageUrl) !== text))
          throw refused(
            Object.assign(new Error("The links on this page were changed in WordPress after we read them."), {
              code: "seofixkit_changed"
            })
          );
        const next = setContentLinks(
          raw,
          target.pageUrl,
          Object.fromEntries(linkKeys.map((key) => [linkTarget(key), values[key]]))
        );
        if (next !== raw) {
          const body = { content: next, seofixkit_content_sha256: await sha256(raw) };
          const saved = await save(() => wpJson(request, connection, "POST", route, {}, body));
          const stored = saved?.content?.raw;
          if (typeof stored === "string")
            for (const key of linkKeys) moved(target, key, read, linkTextTo(stored, linkTarget(key), target.pageUrl));
        }
      }
      values = Object.fromEntries(Object.entries(values).filter(([key]) => !isLinkKey(key)));
      const keys = Object.keys(values);
      if (!keys.length) return;
      const altKeys = keys.filter(isAltKey);
      const read = lastRead(target, keys);
      const data = await save(() =>
        wpJson(
          request,
          connection,
          "POST",
          `${WORDPRESS_PLUGIN_NAMESPACE}/fields`,
          {},
          { id: target.id, fields: values, expected: read, ...(altKeys.length && { alts: altKeys.map(altSource) }) }
        )
      );
      const alts = /** @type {{ alt?: unknown }[]} @description one per asked image */ (
        Array.isArray(data?.alts) ? data.alts : []
      );
      for (const key of keys) {
        if (!isAltKey(key)) moved(target, key, read, data?.fields?.[key]);
        else if (alts.length === altKeys.length) {
          const text = alts[altKeys.indexOf(key)]?.alt;
          moved(target, key, read, typeof text === "string" ? text : null);
        }
      }
    }
  };
}

/** @param {string} text
 * @returns {Promise<string>} lowercase hex, as PHP's hash() writes it */
const sha256 = async (text) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");

/** @param {unknown} value
 * @returns {string | null} */
const emptyToNull = (value) => (value === undefined || value === null || value === "" ? null : String(value));

/** @param {FixRequest} request
 * @param {string} restRoot */
export async function wordpressSiteInfo(request, restRoot) {
  const response = await request(restRoot, { headers: { accept: "application/json" } });
  if (!response.ok) throw new Error(`The WordPress REST API answered HTTP ${response.status}.`);
  const index =
    /** @type {{ name?: unknown, home?: unknown, url?: unknown, namespaces?: unknown, authentication?: { "application-passwords"?: { endpoints?: { authorization?: unknown } } } } | null} @description the REST API index is a JSON object */ (
      await response.json()
    );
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

/** @param {FixRequest} request
 * @param {WordPressAuth} connection
 * @returns {Promise<{ capabilities?: Record<string, boolean>, [field: string]: unknown } | null>} */
export async function wordpressCurrentUser(request, connection) {
  return wpJson(request, connection, "GET", "wp/v2/users/me", { context: "edit" });
}

/** @param {FixRequest} request @param {WordPressAuth} connection @returns {Promise<string>} */
export async function wordpressPasswordInUse(request, connection) {
  const item = await wpJson(request, connection, "GET", "wp/v2/users/me/application-passwords/introspect");
  if (!item?.uuid) throw new Error("WordPress did not say which application password is in use.");
  return String(item.uuid);
}

/** @param {FixRequest} request @param {WordPressAuth} connection @param {string} uuid */
export async function deleteWordPressAppPassword(request, connection, uuid) {
  try {
    await wpJson(request, connection, "DELETE", `wp/v2/users/me/application-passwords/${encodeURIComponent(uuid)}`);
  } catch (error) {
    if (wpError(error)?.status !== 404) throw error;
  }
}

/** @param {FixRequest} request @param {WordPressAuth} connection @param {Date} [now] */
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

/** @param {FixRequest} request
 * @param {WordPressAuth} connection */
export async function revokeWordPressAppPassword(request, connection) {
  const passwords = await wpJson(request, connection, "GET", "wp/v2/users/me/application-passwords");
  const own = connection.credentials?.uuid || (await wordpressPasswordInUse(request, connection).catch(() => ""));
  const list = /** @type {{ uuid?: string, app_id?: string }[]} @description the application-passwords list */ (
    Array.isArray(passwords) ? passwords : []
  );
  const ours = list
    .filter((item) => item.app_id === WORDPRESS_APP_ID)
    .sort((a, b) => Number(a.uuid === own) - Number(b.uuid === own));
  for (const item of ours) {
    await wpJson(request, connection, "DELETE", `wp/v2/users/me/application-passwords/${item.uuid}`);
  }
  return ours.length;
}

/** @param {FixRequest} request
 * @param {WordPressAuth} connection
 * @returns {Promise<{ path: string, [field: string]: unknown }[]>} */
export async function wordpressNotFound(request, connection) {
  const data = await wpJson(request, connection, "GET", `${WORDPRESS_PLUGIN_NAMESPACE}/404s`);
  return Array.isArray(data?.items) ? data.items : [];
}

/** @param {FixRequest} request
 * @param {WordPressAuth} connection
 * @param {WordPressRedirect[]} [redirects] the full list to save; leave out to read
 * @returns {Promise<WordPressRedirect[]>} */
export async function wordpressRedirects(request, connection, redirects = undefined) {
  const data =
    redirects === undefined
      ? await wpJson(request, connection, "GET", `${WORDPRESS_PLUGIN_NAMESPACE}/redirects`)
      : await wpJson(request, connection, "POST", `${WORDPRESS_PLUGIN_NAMESPACE}/redirects`, {}, { redirects });
  return Array.isArray(data?.redirects) ? data.redirects : [];
}

/** @param {FixRequest} request
 * @param {WordPressAuth} connection
 * @param {string} [jsonLd]
 * @param {string} [expected] the schema the person was shown; the plugin refuses the write if the site has another */
export async function wordpressSiteSchema(request, connection, jsonLd = undefined, expected = undefined) {
  const data =
    jsonLd === undefined
      ? await wpJson(request, connection, "GET", `${WORDPRESS_PLUGIN_NAMESPACE}/site-schema`)
      : await wpJson(
          request,
          connection,
          "POST",
          `${WORDPRESS_PLUGIN_NAMESPACE}/site-schema`,
          {},
          { jsonLd, expected }
        );
  return String(data?.jsonLd || "");
}

/** @param {FixRequest} request
 * @param {WordPressAuth} connection
 * @param {Record<string, unknown>} [body] settings to change; leave out to read
 * @returns {Promise<WordPressSiteSettings>} */
export async function wordpressSiteSettings(request, connection, body = undefined) {
  try {
    return /** @type {WordPressSiteSettings} @description the connector answers site-settings with a JSON object */ (
      body === undefined
        ? await wpJson(request, connection, "GET", `${WORDPRESS_PLUGIN_NAMESPACE}/site-settings`)
        : await wpJson(request, connection, "POST", `${WORDPRESS_PLUGIN_NAMESPACE}/site-settings`, {}, body)
    );
  } catch (caught) {
    const error = wpError(caught);
    if (error.status === 404 && /rest_no_route/.test(String(error.code)))
      throw new Error(
        "Update the SEO Fix Kit Connector plugin to its latest version to change robots.txt or crawl cleanup.",
        { cause: caught }
      );
    throw caught;
  }
}
