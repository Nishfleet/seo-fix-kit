import { base64UrlDecode, tokenKeyBytes } from "./google-config.js";

const KEY_INFO = new TextEncoder().encode("seofixkit google tokens v1");

/** @param {Uint8Array} bytes */
function base64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** @type {Map<string, Promise<CryptoKey>>} */
const aesKeyCache = new Map();

/** @param {Uint8Array} bytes @returns {Promise<CryptoKey>} */
async function aesKeyFrom(bytes) {
  const cacheKey = base64Url(bytes);
  if (!aesKeyCache.has(cacheKey)) {
    aesKeyCache.set(
      cacheKey,
      crypto.subtle
        .importKey("raw", bytes, "HKDF", false, ["deriveKey"])
        .then((base) =>
          crypto.subtle.deriveKey(
            { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: KEY_INFO },
            base,
            { name: "AES-GCM", length: 256 },
            false,
            ["encrypt", "decrypt"]
          )
        )
    );
  }
  return /** @type {Promise<CryptoKey>} set just above when missing */ (aesKeyCache.get(cacheKey));
}

/** @param {Env} env */
function aesKey(env) {
  return aesKeyFrom(tokenKeyBytes(env));
}

/** @param {Env} env */
function previousAesKey(env) {
  const bytes = tokenKeyBytes(env, "GOOGLE_TOKEN_KEY_PREVIOUS");
  return bytes.length >= 32 ? aesKeyFrom(bytes) : null;
}

/** @param {Env} env @param {unknown} plaintext @param {string} context */
export async function sealSecret(env, plaintext, context) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(context) },
    await aesKey(env),
    new TextEncoder().encode(String(plaintext))
  );
  return `v1.${base64Url(iv)}.${base64Url(new Uint8Array(sealed))}`;
}

/** @param {Promise<CryptoKey>} key @param {string[]} parts @param {string} context */
async function openWith(key, parts, context) {
  try {
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64UrlDecode(parts[1]), additionalData: new TextEncoder().encode(context) },
      await key,
      base64UrlDecode(parts[2])
    );
    return new TextDecoder().decode(plain);
  } catch {
    return null;
  }
}

/** @param {Env} env @param {unknown} sealed @param {string} context
 * @returns {Promise<{ plain: string | null, previousKey: boolean }>} */
export async function openSecretWithKey(env, sealed, context) {
  const parts = String(sealed || "").split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return { plain: null, previousKey: false };
  const plain = await openWith(aesKey(env), parts, context);
  if (plain !== null) return { plain, previousKey: false };
  const previous = previousAesKey(env);
  const old = previous ? await openWith(previous, parts, context) : null;
  return { plain: old, previousKey: old !== null };
}

/** @param {Env} env @param {unknown} sealed @param {string} context */
export async function openSecret(env, sealed, context) {
  return (await openSecretWithKey(env, sealed, context)).plain;
}

/** @param {string} ownerEmail */
export const tokenContext = (ownerEmail) => `google-refresh-token:${ownerEmail.toLowerCase()}`;

export function stateContext() {
  return "google-oauth-state";
}

export async function pkcePair() {
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return { verifier, challenge: base64Url(new Uint8Array(digest)) };
}

export function randomState() {
  return base64Url(crypto.getRandomValues(new Uint8Array(24)));
}

const CANARY_NAME = "google-token-key";
const CANARY_CONTEXT = "sealing-canary";
const CANARY_TEXT = "seo-fix-kit sealing canary";

/** @param {Env} env */
export async function sealingKeyMatches(env) {
  const row = /** @type {{ sealed: string } | null} */ (
    await env.WAITLIST_DB.prepare(`SELECT sealed FROM sealing_canaries WHERE name = ?`)
      .bind(CANARY_NAME)
      .first()
      .catch(() => null)
  );
  if (row) {
    const { plain, previousKey } = await openSecretWithKey(env, row.sealed, CANARY_CONTEXT);
    if (plain !== CANARY_TEXT) return false;
    if (previousKey) {
      await env.WAITLIST_DB.prepare(`UPDATE sealing_canaries SET sealed = ? WHERE name = ?`)
        .bind(await sealSecret(env, CANARY_TEXT, CANARY_CONTEXT), CANARY_NAME)
        .run()
        .catch(() => {});
    }
    return true;
  }
  await env.WAITLIST_DB.prepare(`INSERT OR IGNORE INTO sealing_canaries (name, sealed, created_at) VALUES (?, ?, ?)`)
    .bind(CANARY_NAME, await sealSecret(env, CANARY_TEXT, CANARY_CONTEXT), new Date().toISOString())
    .run()
    .catch(() => {});
  return true;
}
