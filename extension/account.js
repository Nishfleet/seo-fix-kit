export const APP_ORIGIN = "https://seofixkit.com";
export const EXTENSION_SCOPE = "extension";
export const CLIENT_NAME = "SEO Fix Kit for Chrome";

const base64Url = (bytes) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

export function randomVerifier(random = (bytes) => crypto.getRandomValues(bytes)) {
  return base64Url(random(new Uint8Array(48)));
}

export async function challengeFor(verifier) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64Url(new Uint8Array(digest));
}

export function authorizeUrl({ clientId, redirectUri, state, challenge, origin = APP_ORIGIN }) {
  const url = new URL("/oauth/authorize", origin);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    scope: EXTENSION_SCOPE
  }).toString();
  return url.toString();
}

export function codeFromRedirect(redirected, state) {
  const url = new URL(redirected);
  if (url.searchParams.get("state") !== state) throw new Error("The sign-in didn't match. Try again.");
  if (url.searchParams.get("error")) throw new Error("Sign-in was cancelled.");
  const code = url.searchParams.get("code");
  if (!code) throw new Error("SEO Fix Kit didn't send a sign-in code. Try again.");
  return code;
}

export function compactNumber(value) {
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(Number(value) || 0);
}

export function shortDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : new Intl.DateTimeFormat("en", { month: "short", day: "numeric" }).format(date);
}

export function clicksLine(clicks) {
  if (clicks?.status === "ready") return `${compactNumber(clicks.clicks)} clicks in 28 days`;
  if (clicks?.status === "connect") return "Connect Search Console to see clicks";
  if (clicks?.status === "no_property") return "No Search Console property covers this site";
  if (clicks?.status === "plan") return "Clicks come with a paid plan";
  return "";
}

export function assigneeLine(assignee) {
  if (!assignee) return "Nobody assigned";
  return `Assigned to ${assignee.name || assignee.email.split("@")[0]}`;
}
