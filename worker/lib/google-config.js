export function googleConfigured(env) {
  return Boolean(env.GOOGLE_OAUTH_CLIENT_ID && env.GOOGLE_OAUTH_CLIENT_SECRET && sealingConfigured(env));
}

export function sealingConfigured(env) {
  return tokenKeyBytes(env).length >= 32;
}

export function tokenKeyBytes(env, name = "GOOGLE_TOKEN_KEY") {
  try {
    return base64UrlDecode(env[name] || "");
  } catch {
    return new Uint8Array();
  }
}

export function base64UrlDecode(value) {
  const padded = value.trim().replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
