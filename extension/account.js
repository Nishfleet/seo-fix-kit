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

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Same format as the app (src/lib/look-date.js): "22 Dec", with the year only when it isn't this year.
export function shortDate(value, now = new Date()) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return "";
  const day = `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;
  return date.getUTCFullYear() === now.getUTCFullYear() ? day : `${day} ${date.getUTCFullYear()}`;
}

// Cuts long text at a word, with an ellipsis, so a detail line never ends mid-word.
export function clip(text, max = 200) {
  const value = String(text ?? "");
  if (value.length <= max) return value;
  const cut = value.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.(]+$/, "")}…`;
}

// What the popup says when the account call fails: never a raw browser error such as "Failed to fetch".
export function accountErrorMessage(error, online = true) {
  if (!online || !error?.status) return "Can't reach SEO Fix Kit. Check your connection, then try again.";
  if (error.status === 429) return "Too many checks in a short time. Wait a minute, then try again.";
  if (error.status >= 500) return "SEO Fix Kit didn't answer. Try again in a minute.";
  return error.message || "Something went wrong. Try again.";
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
