import { headWithJsonLd, jsonLdFromHead, nullable } from "./head-html.js";
import { ALT_PREFIX, altSource, comparableHost, imageSrcKey, isAltKey, versionConflict } from "./ops.js";

/** @typedef {import("./types").FixRequest} FixRequest */
/** @typedef {import("./types").StatusError} StatusError */
/** @typedef {import("./types").FixConnection<{ adminUrl: string }, { adminKey: string }>} GhostConnection */
/** @typedef {import("./types").FixTarget & { id: string, kind: string, featureImage?: string | null, updatedAt?: string }} GhostTarget @description updatedAt: "kind:id@updated_at" as last read */
/** @typedef {{ id?: string | number, title?: unknown, name?: unknown, updated_at?: unknown, codeinjection_head?: string, feature_image?: string, feature_image_alt?: unknown, [field: string]: unknown }} GhostItem */
/** @typedef {{ [field: string]: unknown, errors?: { message?: unknown }[], site?: { url?: string, title?: string } }} GhostResponse */
/** @typedef {{ kind: "none", slug?: undefined } | { kind: "paged", page: number, slug?: undefined } | { kind: "tag" | "author" | "content", slug: string }} GhostRoute */

/** @type {Record<string, string>} */
const FIELDS = {
  title: "meta_title",
  description: "meta_description",
  canonical: "canonical_url",
  "og:title": "og_title",
  "og:description": "og_description",
  "og:image": "og_image"
};
const TAG_KEYS = [...Object.keys(FIELDS), "jsonLd"];

/** @param {string} [pageUrl]
 * @returns {GhostRoute} */
export function ghostRoute(pageUrl = "") {
  let parts;
  try {
    parts = new URL(pageUrl).pathname.split("/").filter(Boolean).map(decodeURIComponent);
  } catch {
    return { kind: "none" };
  }
  const paged = parts.length >= 2 && parts.at(-2) === "page" && /^\d+$/.test(parts.at(-1) || "");
  if (paged) return { kind: "paged", page: Number(parts.at(-1)) };
  const at = parts.findIndex((part) => part === "tag" || part === "author");
  if (at >= 0 && parts.length === at + 2)
    return {
      kind: /** @type {"tag" | "author"} @description findIndex matched one of these two words */ (parts[at]),
      slug: parts[at + 1]
    };
  return { kind: "content", slug: parts.at(-1) || "" };
}

/** @param {ArrayBuffer | Uint8Array} bytes */
const base64Url = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
/** @param {string} text */
const textBytes = (text) => new TextEncoder().encode(text);
/** @param {string} hex */
const hexBytes = (hex) => Uint8Array.from(hex.match(/../g) || [], (pair) => parseInt(pair, 16));

export function parseGhostAdminKey(value = "") {
  const match = String(value)
    .trim()
    .match(/^([a-f0-9]{24}):([a-f0-9]{64})$/i);
  return match ? { id: match[1], secret: match[2] } : null;
}

export function normalizeGhostUrl(value = "") {
  try {
    const url = new URL(
      String(value).trim().includes("://") ? String(value).trim() : `https://${String(value).trim()}`
    );
    if (url.protocol !== "https:") return "";
    return url.origin;
  } catch {
    return "";
  }
}

/** @param {string} adminKey
 * @param {number} [now] */
export async function ghostToken(adminKey, now = Date.now()) {
  const key = parseGhostAdminKey(adminKey);
  if (!key) throw new Error("That Ghost Admin API key is not in the id:secret form.");
  const header = base64Url(textBytes(JSON.stringify({ alg: "HS256", typ: "JWT", kid: key.id })));
  const iat = Math.floor(now / 1000);
  const payload = base64Url(textBytes(JSON.stringify({ iat, exp: iat + 300, aud: "/admin/" })));
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    hexBytes(key.secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", cryptoKey, textBytes(`${header}.${payload}`));
  return `${header}.${payload}.${base64Url(signature)}`;
}

/** @param {FixRequest} request
 * @param {Pick<GhostConnection, "meta" | "credentials">} connection
 * @param {string} method
 * @param {string} path
 * @param {unknown} [body]
 * @returns {Promise<GhostResponse | null>} */
export async function ghostJson(request, connection, method, path, body = undefined) {
  const response = await request(`${connection.meta.adminUrl}/ghost/api/admin${path}`, {
    method,
    headers: {
      accept: "application/json",
      "accept-version": "v5.0",
      authorization: `Ghost ${await ghostToken(connection.credentials.adminKey)}`,
      ...(body === undefined ? {} : { "content-type": "application/json" })
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const data = /** @type {GhostResponse | null} @description the Ghost Admin API answers JSON objects */ (
    await response.json().catch(() => null)
  );
  if (!response.ok) {
    const error = /** @type {StatusError} */ (
      new Error(`Ghost: ${String(data?.errors?.[0]?.message || `HTTP ${response.status}`).slice(0, 300)}`)
    );
    error.status = response.status;
    throw error;
  }
  return data;
}

/** @param {{ url?: string } | null} [site] */
export function ghostSiteHost(site = {}) {
  return comparableHost(site?.url || "");
}

/** @param {GhostResponse | null} data
 * @param {string} plural posts, pages or tags
 * @returns {GhostItem | undefined} */
const firstItem = (data, plural) =>
  /** @type {GhostItem[] | undefined} @description Ghost answers { posts | pages | tags: [item] } */ (
    data?.[plural]
  )?.[0];

/** @param {unknown} error */
const statusOf = (error) => /** @type {StatusError} @description ghostJson throws StatusError */ (error).status;

/** @param {{ request: FixRequest }} deps
 * @returns {import("./types").FixAdapter<GhostConnection, GhostTarget>} */
export function createGhostAdapter({ request }) {
  /** @param {GhostConnection} connection
   * @param {GhostTarget} target */
  const readItem = async (connection, target) =>
    firstItem(
      await ghostJson(request, connection, "GET", `/${target.kind}s/${encodeURIComponent(target.id)}/`),
      `${target.kind}s`
    ) || null;
  /** @description Versions our own writes replaced, so two addresses of one item don't refuse each other.
   * @type {Map<string, string>} */
  const ours = new Map();
  /** @param {GhostTarget} target
   * @param {GhostItem | null | undefined} item */
  const versionOf = (target, item) => `${target.kind}:${target.id}@${String(item?.updated_at)}`;
  return {
    provider: "ghost",
    label: "Ghost",
    supportedKeys: (connection, target) => {
      if (target?.kind === "tag") return TAG_KEYS;
      return target?.featureImage ? [...TAG_KEYS, `${ALT_PREFIX}${target.featureImage}`] : TAG_KEYS;
    },
    handEdit: (op) =>
      isAltKey(op.key)
        ? { reason: "Ghost can set alt text on the feature image only. Use the edge for others." }
        : null,
    async resolve(connection, pageUrl) {
      const route = ghostRoute(pageUrl);
      if (route.kind === "paged")
        return {
          ok: false,
          reason: `This is page ${route.page} of a Ghost list. Fix the list's first page instead; later pages share its SEO.`
        };
      if (route.kind === "author")
        return {
          ok: false,
          reason: `Set this author's meta title and description in Ghost under Settings, Staff, ${route.slug}. Ghost doesn't let integrations edit staff profiles.`
        };
      if (route.kind === "tag") {
        try {
          const data = await ghostJson(request, connection, "GET", `/tags/slug/${encodeURIComponent(route.slug)}/`);
          const tag = firstItem(data, "tags");
          if (tag?.id)
            return {
              ok: true,
              target: {
                id: String(tag.id),
                kind: "tag",
                label: `Tag: ${String(tag.name || route.slug).slice(0, 190)}`,
                adminUrl: `${connection.meta.adminUrl}/ghost/#/tags/${encodeURIComponent(route.slug)}`
              }
            };
        } catch (error) {
          if (statusOf(error) !== 404) throw error;
        }
        return { ok: false, reason: `Ghost has no tag with the slug "${route.slug}".` };
      }
      const slug = route.slug || "";
      if (!slug)
        return { ok: false, reason: "Set the home page's title and description in Ghost under Settings, General." };
      for (const kind of ["post", "page"]) {
        try {
          const data = await ghostJson(request, connection, "GET", `/${kind}s/slug/${encodeURIComponent(slug)}/`);
          const item = firstItem(data, `${kind}s`);
          if (item?.id)
            return {
              ok: true,
              target: {
                id: String(item.id),
                kind,
                featureImage: item.feature_image || null,
                label: String(item.title || slug).slice(0, 200),
                adminUrl: `${connection.meta.adminUrl}/ghost/#/editor/${kind}/${item.id}`
              }
            };
        } catch (error) {
          if (statusOf(error) !== 404) throw error;
        }
      }
      return { ok: false, reason: `Ghost has no post or page with the slug "${slug}".` };
    },
    async read(connection, target, keys) {
      const item = await readItem(connection, target);
      target.updatedAt = versionOf(target, item);
      return Object.fromEntries(
        keys.map((key) => {
          if (key === "jsonLd") return [key, jsonLdFromHead(item?.codeinjection_head)];
          if (isAltKey(key)) {
            const isFeature = item?.feature_image && imageSrcKey(item.feature_image) === imageSrcKey(altSource(key));
            /** @description A swapped feature image reads as no alt text, so undo still restores the page's other fields. */
            return [key, isFeature ? nullable(item.feature_image_alt) : null];
          }
          return [key, nullable(item?.[FIELDS[key]])];
        })
      );
    },
    async write(connection, target, values) {
      const item = await readItem(connection, target);
      if (!item) throw new Error("Ghost could not find that item any more.");
      const current = versionOf(target, item);
      let seen = target.updatedAt;
      while (seen && ours.has(seen)) seen = ours.get(seen);
      const moved = `This Ghost ${target.kind} changed since we read it.`;
      if (seen && seen !== current) throw versionConflict(moved);
      /** @type {Record<string, unknown>} */
      const update = target.kind === "tag" ? {} : { updated_at: item.updated_at };
      for (const [key, value] of Object.entries(values)) {
        if (key === "jsonLd") update.codeinjection_head = headWithJsonLd(item.codeinjection_head, value) || null;
        else if (isAltKey(key) && target.kind === "tag") throw new Error("Ghost tags have no image alt text.");
        else if (isAltKey(key)) {
          if (!item.feature_image || imageSrcKey(item.feature_image) !== imageSrcKey(altSource(key)))
            throw new Error("Ghost can set alt text on the feature image only. Use the edge for others.");
          update.feature_image_alt = value ?? null;
        } else update[FIELDS[key]] = value ?? null;
      }
      try {
        const saved = await ghostJson(
          request,
          connection,
          "PUT",
          `/${target.kind}s/${encodeURIComponent(target.id)}/`,
          {
            [`${target.kind}s`]: [update]
          }
        );
        const next = versionOf(target, firstItem(saved, `${target.kind}s`));
        if (next !== current) ours.set(current, next);
      } catch (error) {
        if (statusOf(error) === 409) throw versionConflict(moved);
        throw error;
      }
    }
  };
}
