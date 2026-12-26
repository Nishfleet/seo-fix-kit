const encoder = new TextEncoder();
const decoder = new TextDecoder();
const SEAL_VERSION = "v1";
/** @typedef {{ seal: CryptoKey, sign: CryptoKey }} DerivedKeys */
/** @typedef {"FIX_APPLY_ENCRYPTION_KEY" | "FIX_APPLY_ENCRYPTION_KEY_PREVIOUS"} SecretName */
/** @typedef {Pick<Env, SecretName>} SecretEnv */

/** @type {Map<string, DerivedKeys>} */
const keyCache = new Map();

/** @param {ArrayBuffer | Uint8Array} bytes */
function base64UrlEncode(bytes) {
  let binary = "";
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** @param {string} [text] */
function base64UrlDecode(text = "") {
  const normalized = String(text).replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized + "=".repeat((4 - (normalized.length % 4)) % 4));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

/** @param {SecretEnv} env @param {SecretName} [name] */
function secretBytes(env, name = "FIX_APPLY_ENCRYPTION_KEY") {
  const raw = String(env[name] || "").trim();
  if (!raw) return null;
  try {
    const bytes = base64UrlDecode(raw);
    return bytes.length >= 32 ? bytes : null;
  } catch {
    return null;
  }
}

/** @param {SecretEnv} env */
export function secretBoxConfigured(env) {
  return Boolean(secretBytes(env));
}

/** @param {SecretEnv} env @param {SecretName} [name] @returns {Promise<DerivedKeys>} */
async function derivedKeys(env, name = "FIX_APPLY_ENCRYPTION_KEY") {
  const bytes = secretBytes(env, name);
  if (!bytes) throw new Error(`${name} is not set to 32 random bytes (base64).`);
  const cacheKey = base64UrlEncode(bytes);
  const cached = keyCache.get(cacheKey);
  if (cached) return cached;
  const base = await crypto.subtle.importKey("raw", bytes, "HKDF", false, ["deriveKey"]);
  /** @param {string} info @param {SubtleCryptoImportKeyAlgorithm} algorithm @param {string[]} usages */
  const derive = (info, algorithm, usages) =>
    crypto.subtle.deriveKey(
      { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: encoder.encode(info) },
      base,
      algorithm,
      false,
      usages
    );
  const keys = {
    seal: await derive("seofixkit fix-apply credentials v1", { name: "AES-GCM", length: 256 }, ["encrypt", "decrypt"]),
    sign: await derive("seofixkit fix-apply oauth state v1", { name: "HMAC", hash: "SHA-256", length: 256 }, [
      "sign",
      "verify"
    ])
  };
  keyCache.set(cacheKey, keys);
  return keys;
}

/** @param {SecretEnv} env @param {unknown} value @param {unknown} associatedData */
export async function sealJson(env, value, associatedData) {
  const { seal } = await derivedKeys(env);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(String(associatedData)) },
    seal,
    encoder.encode(JSON.stringify(value))
  );
  return `${SEAL_VERSION}.${base64UrlEncode(iv)}.${base64UrlEncode(ciphertext)}`;
}

/** @param {SecretEnv} env @param {unknown} sealed @param {unknown} associatedData @returns {Promise<any>} the sealed JSON value, whatever shape the caller stored */
export async function openJson(env, sealed, associatedData) {
  const [version, iv, ciphertext] = String(sealed || "").split(".");
  if (version !== SEAL_VERSION || !iv || !ciphertext) throw new Error("Stored credentials are unreadable.");
  /** @param {SecretName} name */
  const decrypt = async (name) => {
    const { seal } = await derivedKeys(env, name);
    return crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64UrlDecode(iv), additionalData: encoder.encode(String(associatedData)) },
      seal,
      base64UrlDecode(ciphertext)
    );
  };
  let plaintext;
  try {
    plaintext = await decrypt("FIX_APPLY_ENCRYPTION_KEY");
  } catch (error) {
    if (!secretBytes(env, "FIX_APPLY_ENCRYPTION_KEY_PREVIOUS")) throw error;
    plaintext = await decrypt("FIX_APPLY_ENCRYPTION_KEY_PREVIOUS");
  }
  return JSON.parse(decoder.decode(plaintext));
}

/** @param {SecretEnv} env @param {Record<string, unknown>} payload @param {number} [ttlSeconds] @param {number} [now] */
export async function signState(env, payload, ttlSeconds = 900, now = Date.now()) {
  const { sign } = await derivedKeys(env);
  const body = base64UrlEncode(
    encoder.encode(
      JSON.stringify({
        ...payload,
        exp: Math.floor(now / 1000) + ttlSeconds,
        nonce: base64UrlEncode(crypto.getRandomValues(new Uint8Array(12)))
      })
    )
  );
  const signature = await crypto.subtle.sign("HMAC", sign, encoder.encode(body));
  return `${body}.${base64UrlEncode(signature)}`;
}

/** @param {SecretEnv} env @param {unknown} token @param {number} [now] @returns {Promise<any>} the signed payload, as the caller passed it to signState */
export async function verifyState(env, token, now = Date.now()) {
  const [body, signature] = String(token || "").split(".");
  if (!body || !signature) return null;
  const { sign } = await derivedKeys(env);
  let valid;
  try {
    valid = await crypto.subtle.verify("HMAC", sign, base64UrlDecode(signature), encoder.encode(body));
  } catch {
    return null;
  }
  if (!valid) return null;
  let payload;
  try {
    payload = JSON.parse(decoder.decode(base64UrlDecode(body)));
  } catch {
    return null;
  }
  if (!payload || Number(payload.exp || 0) < Math.floor(now / 1000)) return null;
  return payload;
}

/** @param {unknown} secret @param {unknown} message */
export async function hmacSha256Hex(secret, message) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(String(secret)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(String(message)));
  return [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** @param {unknown} secret @param {unknown} message */
export async function hmacSha256Base64(secret, message) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(String(secret)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(String(message))));
  let binary = "";
  for (const byte of signature) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** @param {unknown} [a] @param {unknown} [b] */
export function timingSafeEqualText(a = "", b = "") {
  const left = encoder.encode(String(a));
  const right = encoder.encode(String(b));
  let diff = left.length ^ right.length;
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    diff |= (left[index] || 0) ^ (right[index] || 0);
  }
  return diff === 0;
}
