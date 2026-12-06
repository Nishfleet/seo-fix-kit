const MICROSOFT_CONSUMER_TENANT = "9188040d-6c67-4c5b-b112-36a304b66dad";
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CLOCK_SKEW_SECONDS = 120;
const JWKS_TTL_MS = 60 * 60 * 1000;
const SSO_TIMEOUT_MS = 10_000;

const PUBLIC_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "msn.com",
  "yahoo.com",
  "icloud.com",
  "me.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "gmx.com",
  "yandex.com",
  "zoho.com"
]);

const microsoftTenant = (env) => {
  const tenant = String(env.MICROSOFT_SSO_TENANT || "organizations").trim();
  return tenant === "common" || tenant === "organizations" || GUID.test(tenant) ? tenant : "organizations";
};

const SSO_PROVIDERS = {
  google: {
    name: "Google",
    clientId: (env) => String(env.GOOGLE_SSO_CLIENT_ID || ""),
    clientSecret: (env) => String(env.GOOGLE_SSO_CLIENT_SECRET || ""),
    authorizeUrl: () => "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: () => "https://oauth2.googleapis.com/token",
    jwksUrl: () => "https://www.googleapis.com/oauth2/v3/certs",
    scope: "openid email",
    extraParams: { prompt: "select_account" }
  },
  microsoft: {
    name: "Microsoft",
    clientId: (env) => String(env.MICROSOFT_SSO_CLIENT_ID || ""),
    clientSecret: (env) => String(env.MICROSOFT_SSO_CLIENT_SECRET || ""),
    authorizeUrl: (env) => `https://login.microsoftonline.com/${microsoftTenant(env)}/oauth2/v2.0/authorize`,
    tokenUrl: (env) => `https://login.microsoftonline.com/${microsoftTenant(env)}/oauth2/v2.0/token`,
    jwksUrl: (env) => `https://login.microsoftonline.com/${microsoftTenant(env)}/discovery/v2.0/keys`,
    scope: "openid email profile",
    extraParams: { prompt: "select_account" }
  }
};

function ssoProvider(env, id) {
  const provider = SSO_PROVIDERS[id];
  if (!provider || !provider.clientId(env) || !provider.clientSecret(env)) return null;
  return { id, ...provider };
}

const ssoProviders = (env) => Object.keys(SSO_PROVIDERS).filter((id) => ssoProvider(env, id));

function base64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlBytes(value) {
  const padded = String(value || "")
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const binary = atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

const randomUrlToken = (size = 32) => base64Url(crypto.getRandomValues(new Uint8Array(size)));

async function pkceChallenge(verifier) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64Url(new Uint8Array(digest));
}

function authorizationUrl(env, provider, { redirectUri, state, nonce, challenge, loginHint = "" }) {
  const url = new URL(provider.authorizeUrl(env));
  url.search = new URLSearchParams({
    client_id: provider.clientId(env),
    redirect_uri: redirectUri,
    response_type: "code",
    scope: provider.scope,
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: "S256",
    ...provider.extraParams,
    ...(loginHint ? { login_hint: loginHint } : {})
  }).toString();
  return url.toString();
}

async function exchangeCode(env, provider, { code, verifier, redirectUri }) {
  // eslint-disable-next-line no-restricted-globals -- fixed Google and Microsoft token endpoints
  const response = await fetch(provider.tokenUrl(env), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      code_verifier: verifier,
      redirect_uri: redirectUri,
      client_id: provider.clientId(env),
      client_secret: provider.clientSecret(env)
    }),
    signal: AbortSignal.timeout(SSO_TIMEOUT_MS)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || typeof payload.id_token !== "string") throw new Error("SSO code exchange failed");
  return payload.id_token;
}

const jwksCache = new Map();

async function signingKeys(url, { refresh = false } = {}) {
  const cached = jwksCache.get(url);
  if (cached && !refresh && cached.expiresAt > Date.now()) return cached.keys;
  // eslint-disable-next-line no-restricted-globals -- fixed Google and Microsoft key set endpoints
  const response = await fetch(url, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(SSO_TIMEOUT_MS)
  });
  if (!response.ok) throw new Error("SSO signing keys did not load");
  const payload = await response.json();
  const keys = Array.isArray(payload?.keys) ? payload.keys : [];
  jwksCache.set(url, { keys, expiresAt: Date.now() + JWKS_TTL_MS });
  return keys;
}

function decodeJwt(token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) return null;
  try {
    const decoder = new TextDecoder();
    return {
      header: JSON.parse(decoder.decode(base64UrlBytes(parts[0]))),
      claims: JSON.parse(decoder.decode(base64UrlBytes(parts[1]))),
      signed: new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
      signature: base64UrlBytes(parts[2])
    };
  } catch {
    return null;
  }
}

async function verifySignature(jwksUrl, decoded) {
  if (decoded.header?.alg !== "RS256" || !decoded.header.kid) return false;
  let keys = await signingKeys(jwksUrl);
  let jwk = keys.find((key) => key.kid === decoded.header.kid);
  if (!jwk) {
    keys = await signingKeys(jwksUrl, { refresh: true });
    jwk = keys.find((key) => key.kid === decoded.header.kid);
  }
  if (!jwk || jwk.kty !== "RSA" || (jwk.use && jwk.use !== "sig")) return false;
  const key = await crypto.subtle.importKey(
    "jwk",
    { kty: "RSA", n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"]
  );
  return crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, decoded.signature, decoded.signed);
}

const isTrue = (value) => value === true || value === "true" || value === 1 || value === "1";

function verifiedIdentity(providerId, claims) {
  const email = String(claims.email || "")
    .trim()
    .toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  if (providerId === "google") {
    if (!isTrue(claims.email_verified)) return null;
    return { email, hostedDomain: String(claims.hd || "").toLowerCase(), subject: String(claims.sub || "") };
  }
  if (!isTrue(claims.xms_edov)) return null;
  return { email, hostedDomain: email.split("@")[1], subject: `${claims.tid}:${claims.oid || claims.sub}` };
}

function validIssuer(env, providerId, claims) {
  if (providerId === "google") return ["https://accounts.google.com", "accounts.google.com"].includes(claims.iss);
  const tid = String(claims.tid || "");
  if (!GUID.test(tid) || tid === MICROSOFT_CONSUMER_TENANT) return false;
  const tenant = microsoftTenant(env);
  if (GUID.test(tenant) && tenant.toLowerCase() !== tid.toLowerCase()) return false;
  return claims.iss === `https://login.microsoftonline.com/${tid}/v2.0`;
}

async function verifyIdToken(env, provider, idToken, { nonce, now = Date.now() } = {}) {
  const decoded = decodeJwt(idToken);
  if (!decoded) return { ok: false, reason: "malformed" };
  if (!(await verifySignature(provider.jwksUrl(env), decoded))) return { ok: false, reason: "signature" };
  const { claims } = decoded;
  const seconds = Math.floor(now / 1000);
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!audience.includes(provider.clientId(env))) return { ok: false, reason: "audience" };
  if (audience.length > 1 && claims.azp !== provider.clientId(env)) return { ok: false, reason: "audience" };
  if (!validIssuer(env, provider.id, claims)) return { ok: false, reason: "issuer" };
  if (!(Number(claims.exp) > seconds - CLOCK_SKEW_SECONDS)) return { ok: false, reason: "expired" };
  if (Number(claims.iat) > seconds + CLOCK_SKEW_SECONDS) return { ok: false, reason: "issued-in-future" };
  if (!nonce || claims.nonce !== nonce) return { ok: false, reason: "nonce" };
  const identity = verifiedIdentity(provider.id, claims);
  if (!identity) return { ok: false, reason: "unverified-email" };
  return { ok: true, identity };
}

const emailDomain = (email) =>
  String(email || "")
    .toLowerCase()
    .split("@")[1] || "";

const isPublicEmailDomain = (domain) => PUBLIC_EMAIL_DOMAINS.has(String(domain || "").toLowerCase());

export {
  authorizationUrl,
  emailDomain,
  exchangeCode,
  isPublicEmailDomain,
  pkceChallenge,
  randomUrlToken,
  ssoProvider,
  ssoProviders,
  verifyIdToken
};
