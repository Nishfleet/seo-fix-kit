import { headWithJsonLd, jsonLdFromHead, lastPathSegment, nullable } from "./head-html.js";
import { ALT_KEYS, altSource, comparableHost, imageSrcKey, isAltKey } from "./ops.js";

const FIELDS = {
  title: "meta_title",
  description: "meta_description",
  canonical: "canonical_url",
  "og:title": "og_title",
  "og:description": "og_description",
  "og:image": "og_image"
};
const KEYS = [...Object.keys(FIELDS), "jsonLd", ALT_KEYS];

const base64Url = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const textBytes = (text) => new TextEncoder().encode(text);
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
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(`Ghost: ${String(data?.errors?.[0]?.message || `HTTP ${response.status}`).slice(0, 300)}`);
    error.status = response.status;
    throw error;
  }
  return data;
}

export function ghostSiteHost(site = {}) {
  return comparableHost(site?.url || "");
}

export function createGhostAdapter({ request }) {
  const readItem = async (connection, target) =>
    (await ghostJson(request, connection, "GET", `/${target.kind}s/${encodeURIComponent(target.id)}/`))?.[
      `${target.kind}s`
    ]?.[0] || null;
  return {
    provider: "ghost",
    label: "Ghost",
    supportedKeys: () => KEYS,
    async resolve(connection, pageUrl) {
      const slug = lastPathSegment(pageUrl);
      if (!slug)
        return { ok: false, reason: "Set the home page's title and description in Ghost under Settings, General." };
      for (const kind of ["post", "page"]) {
        try {
          const data = await ghostJson(request, connection, "GET", `/${kind}s/slug/${encodeURIComponent(slug)}/`);
          const item = data?.[`${kind}s`]?.[0];
          if (item?.id)
            return {
              ok: true,
              target: {
                id: String(item.id),
                kind,
                label: String(item.title || slug).slice(0, 200),
                adminUrl: `${connection.meta.adminUrl}/ghost/#/editor/${kind}/${item.id}`
              }
            };
        } catch (error) {
          if (error.status !== 404) throw error;
        }
      }
      return { ok: false, reason: `Ghost has no post or page with the slug "${slug}".` };
    },
    async read(connection, target, keys) {
      const item = await readItem(connection, target);
      return Object.fromEntries(
        keys.map((key) => {
          if (key === "jsonLd") return [key, jsonLdFromHead(item?.codeinjection_head)];
          if (isAltKey(key)) {
            const isFeature = item?.feature_image && imageSrcKey(item.feature_image) === imageSrcKey(altSource(key));
            if (!isFeature)
              throw new Error("Ghost can set alt text on the feature image only. Use the edge for others.");
            return [key, nullable(item.feature_image_alt)];
          }
          return [key, nullable(item?.[FIELDS[key]])];
        })
      );
    },
    async write(connection, target, values) {
      const item = await readItem(connection, target);
      if (!item) throw new Error("Ghost could not find that item any more.");
      const update = { updated_at: item.updated_at };
      for (const [key, value] of Object.entries(values)) {
        if (key === "jsonLd") update.codeinjection_head = headWithJsonLd(item.codeinjection_head, value);
        else if (isAltKey(key)) update.feature_image_alt = value ?? null;
        else update[FIELDS[key]] = value ?? null;
      }
      await ghostJson(request, connection, "PUT", `/${target.kind}s/${encodeURIComponent(target.id)}/`, {
        [`${target.kind}s`]: [update]
      });
    }
  };
}
