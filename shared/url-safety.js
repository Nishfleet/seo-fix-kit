import { unquoted } from "./quoted-value.js";
import { VENDOR_HOSTS } from "./vendor-hosts.js";

const DEFAULT_MAX_REDIRECTS = 5;
const MAX_REDIRECTS = 10;
const WEB_PORTS = ["", "80", "443", "8080", "8443"];
const WEB_PORTS_TEXT = "80, 443, 8080 or 8443";

export function webPortError(port = "") {
  return WEB_PORTS.includes(port) ? "" : `Use a website on a standard web port (${WEB_PORTS_TEXT}), not port ${port}.`;
}

/** @param {unknown} [input]
 * @returns {string}
 */
export function normalizeHttpUrl(input = "") {
  try {
    const trimmed = unquoted(input || "");
    if (!trimmed) return "";
    const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const url = new URL(withProtocol);
    if (!["http:", "https:"].includes(url.protocol)) return "";
    url.hash = "";
    return url.href;
  } catch {
    return "";
  }
}

/** @param {unknown} [value]
 * @returns {{ ok: true, url: string } | { ok: false, error: string }}
 */
export function publicUrlStatus(value = "") {
  return httpUrlStatus(value, { allowPrivate: false });
}

/** @param {unknown} [value]
 * @param {{ allowPrivate?: boolean }} [options]
 * @returns {{ ok: true, url: string } | { ok: false, error: string, port?: string }}
 */
function httpUrlStatus(value = "", options = {}) {
  const normalized = normalizeHttpUrl(value);
  if (!normalized) return { ok: false, error: "Enter a valid public website URL." };
  const url = new URL(normalized);
  if (!options.allowPrivate && isPrivateHostname(url.hostname)) {
    return { ok: false, error: "Use a public website URL, not a private or local address." };
  }
  const portError = options.allowPrivate ? "" : webPortError(url.port);
  if (portError) return { ok: false, error: portError, port: url.port };
  return { ok: true, url: normalized };
}

/** @param {unknown} [value]
 * @returns {boolean}
 */
export function isPrivateHost(value = "") {
  const normalized = normalizeHttpUrl(value);
  if (!normalized) return true;
  return isPrivateHostname(new URL(normalized).hostname);
}

/** @param {(input: string, init?: RequestInit) => Promise<Response> | Response} fetcher
 * @param {string} url
 * @param {RequestInit} [init]
 * @param {{ maxRedirects?: number, allowPrivate?: boolean, privateAddressResolver?: ((hostname: string) => boolean | Promise<boolean>) | null, stopRedirect?: ((target: string) => boolean) | null }} [options]
 * @returns {Promise<{ response: Response, finalUrl: string, redirectChain: { status: number, from: string, to: string }[], stoppedAt?: string }>}
 */
export async function fetchPublicUrl(fetcher = globalThis.fetch, url, init = {}, options = {}) {
  const maxRedirects = Math.min(Math.max(Number(options.maxRedirects ?? DEFAULT_MAX_REDIRECTS), 0), MAX_REDIRECTS);
  const allowPrivate = Boolean(options.allowPrivate);
  const privateAddressResolver =
    !allowPrivate && typeof options.privateAddressResolver === "function" ? options.privateAddressResolver : null;
  let currentUrl = url;
  /** @type {Array<{ status: number, from: string, to: string }>} */
  const redirectChain = [];

  for (let redirectCount = 0; redirectCount <= maxRedirects; redirectCount += 1) {
    const currentStatus = httpUrlStatus(currentUrl, { allowPrivate });
    if (currentStatus.ok === false) throw new Error(currentStatus.error);
    if (privateAddressResolver && (await privateAddressResolver(new URL(currentStatus.url).hostname))) {
      throw new Error("This URL points at a private or internal address and cannot be audited.");
    }

    const response = await withPublicApproval(currentStatus.url, () =>
      fetcher(currentStatus.url, { ...init, redirect: "manual" })
    );

    if (![301, 302, 303, 307, 308].includes(Number(response.status || 0))) {
      return { response, finalUrl: currentStatus.url, redirectChain };
    }

    const location = response.headers?.get?.("location") || "";
    if (!location) return { response, finalUrl: currentStatus.url, redirectChain };

    const nextUrl = absoluteUrl(location, currentStatus.url);
    const nextScheme = nextUrl ? new URL(nextUrl).protocol : "";
    if (nextScheme && !["http:", "https:"].includes(nextScheme))
      throw new Error(`Redirects to a non-web address (${nextScheme}).`);
    const nextStatus = httpUrlStatus(nextUrl, { allowPrivate });
    if (nextStatus.ok === false)
      throw new Error(
        nextStatus.port
          ? `Redirects to port ${nextStatus.port}. We only follow ports ${WEB_PORTS_TEXT}.`
          : "Redirect target must be a public website URL."
      );
    if (options.stopRedirect?.(nextStatus.url))
      return { response, finalUrl: currentStatus.url, redirectChain, stoppedAt: nextStatus.url };
    if (nextStatus.url === currentStatus.url || redirectChain.some((step) => step.from === nextStatus.url))
      throw new Error(`Redirect loop: ${nextStatus.url} redirects back to a URL earlier in the chain.`);
    redirectChain.push({ status: response.status, from: currentStatus.url, to: nextStatus.url });
    currentUrl = nextStatus.url;
  }

  throw new Error("Too many redirects before reaching a public URL.");
}

/** @param {string} url
 * @param {RequestInit} [init]
 * @param {{ fetcher?: (input: string, init?: RequestInit) => Promise<Response>, privateAddressResolver?: (hostname: string) => boolean | Promise<boolean> }} [options]
 * @returns {Promise<Response>}
 */
export async function fetchPublicOnce(url, init = {}, { fetcher = safeFetch, privateAddressResolver } = {}) {
  const { response } = await fetchPublicUrl(fetcher, url, init, { stopRedirect: () => true, privateAddressResolver });
  return response;
}

const approvedPublicUrls = new Map();

/** @template T
 * @param {string} url
 * @param {() => Promise<T> | T} call
 * @returns {Promise<T>}
 */
async function withPublicApproval(url, call) {
  approvedPublicUrls.set(url, (approvedPublicUrls.get(url) || 0) + 1);
  try {
    return await call();
  } finally {
    const left = approvedPublicUrls.get(url) - 1;
    if (left) approvedPublicUrls.set(url, left);
    else approvedPublicUrls.delete(url);
  }
}

const hostRule = (/** @type {string} */ rule) => {
  const host = rule.toLowerCase();
  if (!host.startsWith("*.")) return (/** @type {string} */ name) => name === host;
  const suffix = host.slice(1);
  return (/** @type {string} */ name) => name.endsWith(suffix) && name.length > suffix.length;
};
const VENDOR_RULES = VENDOR_HOSTS.map(hostRule);

/** @param {string} hostname
 * @returns {boolean}
 */
export function isVendorHost(hostname) {
  const name = String(hostname || "").toLowerCase();
  return VENDOR_RULES.some((allows) => allows(name));
}

/** @param {string | URL | Request} input
 * @param {RequestInit} [init]
 * @returns {Promise<Response>}
 */
export function safeFetch(input, init) {
  let url;
  try {
    url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
  } catch {
    return Promise.reject(new TypeError("Refusing to call an invalid URL."));
  }
  const vendor = url.protocol === "https:" && isVendorHost(url.hostname);
  if (!vendor && !approvedPublicUrls.has(url.href)) {
    return Promise.reject(
      new TypeError(
        `Refusing to call ${url.protocol}//${url.hostname}: add it to shared/vendor-hosts.js, or call it through fetchPublicUrl.`
      )
    );
  }
  return globalThis.fetch(input, init);
}

function absoluteUrl(value = "", baseUrl = "") {
  try {
    return new URL(value, baseUrl).href;
  } catch {
    return "";
  }
}

/** @param {unknown} [input]
 * @returns {boolean}
 */
export function isPrivateHostname(input = "") {
  const host = normalizeHostname(input);
  if (!host) return true;
  if (
    host === "localhost" ||
    host === "metadata" ||
    host === "metadata.google.internal" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".invalid") ||
    host.endsWith(".home.arpa") ||
    host.endsWith(".cluster.local")
  )
    return true;

  const ipv4 = parseIpv4(host);
  if (ipv4) return isPrivateIpv4(ipv4);

  if (host.includes(":")) {
    const words = parseIpv6(host);
    return !words || isPrivateIpv6(words);
  }

  return false;
}

/** @param {unknown} hostname
 * @param {(input: string | URL, init?: RequestInit) => Promise<Response>} [fetcher]
 * @returns {Promise<boolean>}
 */
export async function resolvesToPrivateAddress(hostname, fetcher = globalThis.fetch) {
  return (await lookupHost(hostname, fetcher)).private;
}

/** @param {unknown} hostname
 * @param {(input: string | URL, init?: RequestInit) => Promise<Response>} [fetcher]
 * @returns {Promise<{ private: boolean, missing: boolean, lookupFailed?: true }>}
 */
export async function lookupHost(hostname, fetcher = globalThis.fetch) {
  const host = normalizeHostname(hostname);
  if (!host) return { private: true, missing: false };
  if (parseIpv4(host) || host.includes(":")) return { private: isPrivateHostname(host), missing: false };

  const lookups = ["A", "AAAA"].map(async (type) => {
    try {
      const response = await fetcher(
        `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`,
        { headers: { accept: "application/dns-json" } }
      );
      if (!response?.ok) {
        console.error("Private-address DNS lookup failed", type, response?.status ?? "no response");
        return { private: true, answered: false, addresses: 0, failed: true };
      }
      const payload = await response.json();
      const addresses = (payload?.Answer || []).filter(
        (/** @type {{ type?: number }} */ answer) => answer?.type === 1 || answer?.type === 28
      );
      return {
        private: addresses.some((/** @type {{ data?: unknown }} */ answer) =>
          isPrivateHostname(String(answer.data || ""))
        ),
        answered: payload?.Status === 0 || payload?.Status === 3,
        addresses: addresses.length
      };
    } catch (error) {
      console.error("Private-address DNS lookup failed", error);
      return { private: true, answered: false, addresses: 0, failed: true };
    }
  });
  const results = await Promise.all(lookups);
  const privateAnswer = results.some((result) => result.private && !result.failed);
  return {
    private: results.some((result) => result.private),
    missing: results.every((result) => result.answered && result.addresses === 0),
    ...(!privateAnswer && results.some((result) => result.failed) ? { lookupFailed: true } : {})
  };
}

/** @param {unknown} [input]
 * @returns {string}
 */
const normalizeHostname = (input = "") =>
  String(input || "")
    .trim()
    .toLowerCase()
    .replace(/^\[/, "")
    .replace(/\]$/, "")
    .replace(/\.$/, "");

/** @param {string} host
 * @returns {number[] | null}
 */
function parseIpv4(host) {
  if (/^(\d+|0x[0-9a-f]+)$/i.test(host)) {
    const value = parseIpv4Part(host);
    if (value === null || value > 0xffffffff) return null;
    return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
  }

  const parts = host.split(".");
  if (parts.length !== 4) return null;
  const octets = parts.map(parseIpv4Part).filter((part) => part !== null);
  if (octets.length !== 4 || octets.some((part) => part < 0 || part > 255)) return null;
  return octets;
}

/** @param {string} part
 * @returns {number | null}
 */
function parseIpv4Part(part) {
  if (/^0x[0-9a-f]+$/i.test(part)) return Number.parseInt(part.slice(2), 16);
  if (/^0\d+$/.test(part)) return /^[0-7]+$/.test(part.slice(1)) ? Number.parseInt(part.slice(1), 8) : null;
  if (/^\d+$/.test(part)) return Number.parseInt(part, 10);
  return null;
}

/** @param {string} host
 * @returns {number[] | null}
 */
function parseIpv6(host) {
  let text = host.replace(/%.*$/, "");
  const dotted = text.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  if (dotted) {
    const octets = parseIpv4(dotted[2]);
    if (!octets || dotted[2].split(".").some((part) => !/^(0|[1-9]\d{0,2})$/.test(part))) return null;
    text = `${dotted[1]}${((octets[0] << 8) | octets[1]).toString(16)}:${((octets[2] << 8) | octets[3]).toString(16)}`;
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const parse = (/** @type {string} */ part) => (part ? part.split(":") : []);
  const head = parse(halves[0]);
  const tail = halves.length === 2 ? parse(halves[1]) : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;
  const groups = [...head, ...Array(missing).fill("0"), ...tail];
  if (!groups.every((group) => /^[0-9a-f]{1,4}$/.test(group))) return null;
  return groups.map((group) => Number.parseInt(group, 16));
}

/** @param {number} high
 * @param {number} low
 * @returns {number[]}
 */
const wordsToIpv4 = (high, low) => [high >> 8, high & 255, low >> 8, low & 255];

/** @param {number[]} octets
 * @returns {boolean}
 */
export function isPrivateIpv4([first, second, third]) {
  if (first === 0 || first === 10 || first === 127) return true;
  if (first === 169 && second === 254) return true;
  if (first === 172 && second >= 16 && second <= 31) return true;
  if (first === 192 && second === 168) return true;
  if (first === 100 && second >= 64 && second <= 127) return true;
  if (first === 192 && second === 0 && third === 0) return true;
  if (first === 198 && (second === 18 || second === 19)) return true;
  if (first === 192 && second === 0 && third === 2) return true;
  if (first === 198 && second === 51 && third === 100) return true;
  if (first === 203 && second === 0 && third === 113) return true;
  if (first >= 224) return true;
  return false;
}

/** @param {number[]} words
 * @returns {boolean}
 */
export function isPrivateIpv6(words) {
  const [a, b, c, d, e, f, g, h] = words;
  const embedded = wordsToIpv4(g, h);
  if (a === 0 && b === 0 && c === 0 && d === 0) {
    if (e === 0 && (f === 0 || f === 0xffff)) return isPrivateIpv4(embedded);
    if (e === 0xffff && f === 0) return isPrivateIpv4(embedded);
    return true;
  }
  if (a === 0x64 && b === 0xff9b) return c === 0 && d === 0 && e === 0 && f === 0 ? isPrivateIpv4(embedded) : true;
  if (a === 0x2002) return isPrivateIpv4(wordsToIpv4(b, c));
  if (a === 0x2001 && (b < 0x200 || b === 0xdb8)) return true;
  if (a === 0x3fff && b < 0x1000) return true;
  return a < 0x2000 || a > 0x3fff;
}
