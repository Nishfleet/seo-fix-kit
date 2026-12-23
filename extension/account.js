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

function assigneeKey(assignee) {
  return String(assignee?.email || "")
    .trim()
    .toLowerCase();
}

function localPart(assignee) {
  return String(assignee?.email || "").split("@")[0];
}

/**
 * One display name per person across the page: a name sent by the API wins, in its own case; a person with only an
 * email shows its local part, unless that matches a known name case-insensitively, so "dana" and "Dana" become one.
 * @param {Array<{ email?: string, name?: string } | null | undefined>} assignees
 * @returns {(assignee: { email?: string, name?: string } | null | undefined) => string}
 */
export function assigneeNamer(assignees) {
  const byEmail = new Map();
  const byName = new Map();
  for (const assignee of assignees) {
    const name = String(assignee?.name || "").trim();
    if (!name) continue;
    const key = assigneeKey(assignee);
    if (key && !byEmail.has(key)) byEmail.set(key, name);
    if (!byName.has(name.toLowerCase())) byName.set(name.toLowerCase(), name);
  }
  return (assignee) => {
    const own = String(assignee?.name || "").trim();
    const known = own || byEmail.get(assigneeKey(assignee)) || localPart(assignee);
    return byName.get(known.toLowerCase()) || known;
  };
}

/**
 * @param {{ email?: string, name?: string } | null | undefined} assignee
 * @param {(assignee: { email?: string, name?: string }) => string} [nameOf]
 */
export function assigneeLine(assignee, nameOf = assigneeNamer([assignee])) {
  if (!assignee) return "Nobody assigned";
  const name = nameOf(assignee);
  return name ? `Assigned to ${name}` : "Assigned";
}

const trimCut = (text) => text.replace(/[\s.\-_+]+$/, "");

/**
 * A long email cut in the middle with one ellipsis and no gap after it, so it still reads as one address:
 * "dana.okonkwo-har…@northwind-digital-agency.co". The domain is only cut once the name is down to `localChars`,
 * and then it keeps its last label and ends on a whole word where one is close: "@northwind-digital….co".
 * @param {string} email
 * @param {number} localChars characters of the name to keep
 * @param {number} [domainChars] characters of the domain (after the @) to keep
 */
export function shortEmail(email, localChars, domainChars = Infinity) {
  const value = String(email || "");
  const at = value.lastIndexOf("@");
  if (at <= 0) return value.length > localChars ? `${trimCut(value.slice(0, Math.max(1, localChars)))}…` : value;
  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  const name = local.length > localChars ? `${trimCut(local.slice(0, Math.max(1, localChars)))}…` : local;
  if (domain.length <= domainChars) return `${name}@${domain}`;
  const dot = domain.lastIndexOf(".");
  const tail = dot > 0 ? domain.slice(dot) : "";
  const cut = domain.slice(0, Math.max(1, domainChars - tail.length));
  const word = Math.max(cut.lastIndexOf("-"), cut.lastIndexOf("."));
  const head = trimCut(/[-.]/.test(domain[cut.length] || "") || word < cut.length * 0.6 ? cut : cut.slice(0, word));
  return `${name}@${head}…${tail}`;
}

/**
 * The longest `shortEmail` that fits, given a test for whether a candidate fits. The name gives way first, down to
 * `minLocal` characters, so the @domain that tells accounts apart stays whole; then the domain's middle, keeping its
 * TLD, so a long domain never leaves the person only a few letters of their name; and only then the name again.
 * @param {string} email
 * @param {(text: string) => boolean} fits
 * @param {number} [minLocal]
 */
export function fitEmail(email, fits, minLocal = 12) {
  const value = String(email || "");
  if (fits(value)) return value;
  const at = value.lastIndexOf("@");
  const local = at > 0 ? value.slice(0, at).length : value.length;
  const domain = at > 0 ? value.slice(at + 1).length : 0;
  for (let keep = local - 1; keep >= Math.min(minLocal, local); keep--) {
    const text = shortEmail(value, keep);
    if (fits(text)) return text;
  }
  const name = Math.min(minLocal, local);
  for (let keep = domain - 1; keep >= 6; keep--) {
    const text = shortEmail(value, name, keep);
    if (fits(text)) return text;
  }
  for (let keep = name - 1; keep >= 1; keep--) {
    const text = shortEmail(value, keep, 6);
    if (fits(text)) return text;
  }
  return shortEmail(value, 1, 6);
}
