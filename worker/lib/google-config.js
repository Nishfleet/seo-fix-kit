export function googleConfigured(/** @type {Env} */ env) {
  return Boolean(env.GOOGLE_OAUTH_CLIENT_ID && env.GOOGLE_OAUTH_CLIENT_SECRET && sealingConfigured(env));
}

export function sealingConfigured(/** @type {Partial<Env>} */ env) {
  return tokenKeyBytes(env).length >= 32;
}

export function tokenKeyBytes(/** @type {Partial<Env>} */ env, name = "GOOGLE_TOKEN_KEY") {
  try {
    return base64UrlDecode(String(/** @type {Record<string, unknown>} */ (/** @type {unknown} */ (env))[name] || ""));
  } catch {
    return new Uint8Array();
  }
}

export function base64UrlDecode(/** @type {string} */ value) {
  const padded = value.trim().replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
