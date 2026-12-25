/** @description The audit's network layer: every request the engine makes for pages, resources, files and image headers goes through these fetchers, which apply the URL guard, the private-address check, the crawler user agent, timeouts and read limits in one place. */
import { looksLikeChallenge, isBotWall } from "../bot-walls.js";
import { VERSION } from "../audit-basics.js";
import { hasNoindex } from "../robots-directives.js";
import { fetchPublicUrl } from "../url-safety.js";
import { IMAGE_PROBE_BYTES, readImageMetadata } from "../vertical-rules.js";
import { byteLength, readBytesLimited, readTextLimited } from "./crawl.js";
import { GOOGLEBOT_HTML_BYTES, RESOURCE_LIMITS } from "./limits.js";
import { memoized } from "./page-helpers.js";
import { extractStaticFacts } from "./static-facts.js";

const CANONICAL_HEAD_BYTES = 65_536;

export const RESOURCE_RETRY_MS = 1500;
const THROTTLED = new Set([408, 425, 429, 503]);
export const AUDIT_USER_AGENT = `SEOFixKit/${VERSION} (+https://seofixkit.com/bot; evidence-backed SEO audit)`;

/** @description Reads at most maxBytes from the start of a response body, then cancels the rest of the download.
 * @param {Response} response
 * @param {number} maxBytes
 */
async function readPrefix(response, maxBytes) {
  const reader = response.body?.getReader();
  const chunks = [];
  let size = 0;
  while (reader && size < maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
  }
  await reader?.cancel().catch(() => {});
  const bytes = new Uint8Array(Math.min(size, maxBytes));
  let offset = 0;
  for (const chunk of chunks) {
    const part = chunk.subarray(0, bytes.length - offset);
    bytes.set(part, offset);
    offset += part.length;
    if (offset >= bytes.length) break;
  }
  return bytes;
}

/** @param {Response} response */
async function readBlockedSample(response) {
  try {
    const reader = response.body?.getReader?.();
    if (!reader) return "";
    const decoder = new TextDecoder();
    let text = "";
    while (text.length < 8192) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
    }
    await reader.cancel().catch(() => {});
    return text.slice(0, 8192);
  } catch {
    return "";
  }
}

/** @param {Headers | null | undefined} headers @returns {Record<string, string>} */
function headersToObject(headers) {
  /** @type {Record<string, string>} */
  const output = {};
  headers?.forEach?.((value, key) => {
    output[key.toLowerCase()] = value;
  });
  const cookies = headers?.getSetCookie?.() || [];
  if (cookies.length) output["set-cookie"] = cookies.map((cookie) => cookie.replace(/=[^;]*/, "=…")).join("\n");
  else if (output["set-cookie"]) output["set-cookie"] = output["set-cookie"].replace(/=[^;,]*/g, "=…");
  return output;
}

/** @description Builds the fetchers for one audit engine. urlGuard decides which addresses may be fetched, privateDnsGuard (when set) refuses hosts that resolve to private addresses, and clock times each request.
 * @param {{ fetchImpl: import("./types").AuditFetcher, urlGuard: import("./types").UrlGuard, allowLocalAudits?: boolean, privateDnsGuard?: import("./types").PrivateDnsGuard | null, clock: import("./types").AuditClock }} options
 */
export function createFetchers({ fetchImpl, urlGuard, allowLocalAudits = false, privateDnsGuard = null, clock }) {
  /** @description Checks a link or image with HEAD. Any error answer is confirmed with GET, because many servers answer HEAD wrongly, and a server error is asked once more after a pause (rate limits excepted, so a busy server isn't pushed harder), because a busy shared host often fails one request in a crawl and serves the next.
   * @param {string} url
   */
  async function fetchResourceResult(url) {
    const checked = await fetchResource(url, "HEAD");
    if (!checked.status || checked.status < 400 || THROTTLED.has(checked.status)) return checked;
    const fetched = await fetchResource(url, "GET");
    if (!fetched.status || fetched.status < 500 || THROTTLED.has(fetched.status)) return fetched;
    await pause(RESOURCE_RETRY_MS);
    return fetchResource(url, "GET");
  }

  /** @param {number} ms */
  function pause(ms) {
    return clock.sleep ? clock.sleep(ms) : new Promise((resolve) => setTimeout(resolve, ms));
  }

  /** @param {string} url @param {"HEAD" | "GET"} method */
  async function fetchResource(url, method) {
    const failed = {
      ok: false,
      status: /** @type {number | null} */ (null),
      finalUrl: url,
      contentType: "",
      contentLength: 0,
      headers: {},
      redirectChain: []
    };
    try {
      const result = urlGuard(url);
      if (!result.ok) return { ...failed, guarded: true, error: result.error };

      const { response, finalUrl, redirectChain } = await fetchPublicUrl(
        fetchImpl,
        url,
        {
          method,
          headers: { "user-agent": AUDIT_USER_AGENT },
          signal: AbortSignal.timeout(RESOURCE_LIMITS.timeoutMs)
        },
        {
          allowPrivate: allowLocalAudits,
          privateAddressResolver: privateDnsGuard,
          maxRedirects: RESOURCE_LIMITS.maxRedirects
        }
      );

      const blocked = method !== "HEAD" && [202, 403, 405, 429, 503].includes(response.status);
      const body = blocked ? await readBlockedSample(response) : "";
      return {
        ok: response.ok,
        status: response.status,
        finalUrl,
        contentType: response.headers.get("content-type") || "",
        contentLength: Number(response.headers.get("content-length")) || 0,
        headers: headersToObject(response.headers),
        redirectChain,
        ...(body && looksLikeChallenge(body) ? { challengeBody: true } : {}),
        error: ""
      };
    } catch (error) {
      return { ...failed, error: /** @type {{ message?: string }} */ (error).message };
    }
  }

  /** @param {string} url @param {number} maxBytes */
  async function fetchBytes(url, maxBytes) {
    if (!urlGuard(url).ok) return null;
    const { response } = await fetchPublicUrl(
      fetchImpl,
      url,
      {
        headers: { "user-agent": AUDIT_USER_AGENT },
        signal: AbortSignal.timeout(15_000)
      },
      { allowPrivate: allowLocalAudits, privateAddressResolver: privateDnsGuard }
    );
    if (!response.ok || /text\/html/i.test(response.headers.get("content-type") || "")) {
      await response.body?.cancel().catch(() => {});
      return null;
    }
    return readPrefix(response, maxBytes);
  }

  /** @template {{ url: string, kind?: string }} T @param {T[]} [targets] */
  async function probeImageMetadata(targets = []) {
    return Promise.all(
      targets.map(async (target) => {
        try {
          if (!urlGuard(target.url).ok) return null;
          const { response } = await fetchPublicUrl(
            fetchImpl,
            target.url,
            {
              headers: {
                range: `bytes=0-${IMAGE_PROBE_BYTES - 1}`,
                "user-agent": AUDIT_USER_AGENT
              },
              signal: AbortSignal.timeout(8000)
            },
            { allowPrivate: allowLocalAudits, privateAddressResolver: privateDnsGuard }
          );
          if (!response.ok || !/^image\//i.test(response.headers.get("content-type") || "")) {
            await response.body?.cancel().catch(() => {});
            return target.kind === "logo" ? { ...target, ok: false } : null;
          }
          const bytes = await readPrefix(response, IMAGE_PROBE_BYTES);
          return { ...target, ok: true, meta: readImageMetadata(bytes) };
        } catch {
          return null;
        }
      })
    );
  }

  /** @param {string} url */
  async function siteOriginFor(url) {
    const start = new URL(url).origin;
    /** @param {string} target */
    const usable = (target) => {
      try {
        return Boolean(target) && (allowLocalAudits || urlGuard(target).ok) ? new URL(target).origin : "";
      } catch {
        return "";
      }
    };
    let lastHop = "";
    const home = await fetchText(url, {
      stopRedirect: (target) => {
        lastHop = target;
        return false;
      }
    });
    if (home.status == null && /timed? ?out|abort/i.test(home.error || "")) return usable(lastHop) || start;
    if (!home.ok || isBotWall(home)) return start;
    return usable(home.url || url) || start;
  }

  /** @param {string} url
   * @param {{ userAgent?: string, headers?: Record<string, string> | null, anyType?: boolean, stopRedirect?: ((target: string) => boolean) | null, headBytes?: number }} [options]
   * @returns {Promise<import("./types").TextFetchResult>}
   */
  async function fetchText(
    url,
    { userAgent = "", headers = null, anyType = false, stopRedirect = null, headBytes = 0 } = {}
  ) {
    /** @param {string | undefined} error @param {number | null} [responseTimeMs] */
    const failed = (error, responseTimeMs = null) => ({
      ok: false,
      status: /** @type {number | null} */ (null),
      url,
      contentType: "",
      body: "",
      headers: {},
      redirectChain: [],
      responseTimeMs,
      contentLength: 0,
      error
    });
    try {
      const started = clock.now();
      const status = urlGuard(url);
      if (!status.ok) return failed(status.error, clock.now() - started);
      const { response, finalUrl, redirectChain, stoppedAt } = await fetchPublicUrl(
        fetchImpl,
        url,
        {
          headers: {
            ...headers,
            "user-agent": userAgent || AUDIT_USER_AGENT
          },
          signal: AbortSignal.timeout(15_000)
        },
        { allowPrivate: allowLocalAudits, privateAddressResolver: privateDnsGuard, stopRedirect }
      );
      if (stoppedAt) {
        await response.body?.cancel().catch(() => {});
        return {
          ok: false,
          status: response.status,
          url: finalUrl,
          stoppedAt,
          contentType: "",
          body: "",
          headers: {},
          redirectChain,
          responseTimeMs: 0,
          contentLength: 0
        };
      }

      const contentType = response.headers.get("content-type") || "";
      /** @type {{ text: string, bytes: number, head?: Uint8Array }} */
      const read =
        anyType ||
        contentType.includes("text") ||
        contentType.includes("html") ||
        contentType.includes("xml") ||
        contentType.includes("json")
          ? await readTextLimited(response, 1_000_000, GOOGLEBOT_HTML_BYTES + 1)
          : headBytes > 0
            ? await readBytesLimited(response, headBytes)
            : { text: "", bytes: 0 };
      const body = read.text;
      return {
        ok: response.ok,
        status: response.status,
        url: finalUrl,
        contentType,
        body,
        headers: headersToObject(response.headers),
        redirectChain,
        responseTimeMs: clock.now() - started,
        contentLength: Number(response.headers.get("content-length")) || read.bytes || byteLength(body),
        htmlBytes: read.bytes,
        ...(read.head ? { head: read.head } : {})
      };
    } catch (error) {
      return failed(/** @type {{ message?: string }} */ (error).message);
    }
  }

  const canonicalNoindex = memoized(async (/** @type {string} */ url) => {
    try {
      if (!urlGuard(url).ok) return false;
      const { response } = await fetchPublicUrl(
        fetchImpl,
        url,
        {
          headers: { "user-agent": AUDIT_USER_AGENT },
          signal: AbortSignal.timeout(RESOURCE_LIMITS.timeoutMs)
        },
        { allowPrivate: allowLocalAudits, privateAddressResolver: privateDnsGuard, maxRedirects: 0 }
      );
      const header = response.headers.get("x-robots-tag") || "";
      if (hasNoindex(header) || !/text\/html/i.test(response.headers.get("content-type") || "")) {
        await response.body?.cancel().catch(() => {});
        return hasNoindex(header);
      }
      const reader = response.body?.getReader();
      const decoder = new TextDecoder();
      let html = "";
      while (reader && html.length < CANONICAL_HEAD_BYTES) {
        const { done, value } = await reader.read();
        if (done) break;
        html += decoder.decode(value, { stream: true });
      }
      await reader?.cancel().catch(() => {});
      const facts = extractStaticFacts(html, url);
      return hasNoindex(facts.robots) || hasNoindex(facts.botRobots?.googlebot);
    } catch {
      return false;
    }
  });

  return { canonicalNoindex, fetchText, fetchResourceResult, fetchBytes, probeImageMetadata, siteOriginFor };
}
