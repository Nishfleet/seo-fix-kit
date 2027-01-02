import {
  FOLLOW_UP_MAX_REDIRECTS,
  LIVE_FETCH_TIMEOUT_MS,
  LIVE_FETCH_UA,
  PAGE_ACCEPT,
  PAGE_BODY_MAX_BYTES,
  PROBE_BODY_MAX_BYTES,
  ROBOTS_TXT_MAX_CHARS,
  SHOWN_CHAIN_MAX_REDIRECTS
} from "../../shared/free-tools/live-config.js";
import { LIVE_HEADERS, LIVE_TOOL_SLUGS } from "../../shared/free-tools/live-slugs.js";
import { defaultValues, toolBySlug } from "../../shared/free-tools/catalog.js";
import { isBotWall, wallFingerprint, wallHelpAnchor, wallVendor } from "../../shared/bot-walls.js";
import { readPage } from "../../shared/read-page.js";
import { AI_PROBE_AGENTS, firewallBlocked, probeDropped, probeRedirectedAway } from "../../shared/robots-access.js";
import { fetchPublicUrl, resolvesToPrivateAddress, safeFetch } from "../../shared/url-safety.js";
import { cruxKey } from "../lib/crux-history.js";
import { jsonNoStore } from "../lib/http.js";
import { quotaRules } from "../lib/quota-rules.js";
import { checkQuotaSet, quotaTargetKey, requestNetworkHash } from "../lib/security.js";
import { parseJsonBody, z } from "../lib/validation.js";
import { recordToolOutcome } from "../lib/tool-outcomes.js";
import { validatePublicCheckUrl } from "./public-check.js";

export const LIVE_TOOL_LIMITS = { ipHour: 40, ipDay: 150, targetHour: 20, targetDay: 60 };

export { readPage };

/** @typedef {{ agent: string, status: number, blocked: boolean, vendor?: string, away?: boolean, landedOk?: boolean, fingerprint?: string }} Probe One crawler's answer */

const Body = z.object({ url: z.string().max(2048), tool: z.enum(LIVE_TOOL_SLUGS) });

/** @param {typeof import("../../shared/url-safety.js").safeFetch} fetcher
 * @param {string} url
 * @param {string} userAgent */
export function fetchAs(
  fetcher,
  url,
  userAgent,
  { maxRedirects = FOLLOW_UP_MAX_REDIRECTS, accept = PAGE_ACCEPT } = {}
) {
  return fetchPublicUrl(
    fetcher,
    url,
    {
      headers: accept ? { "user-agent": userAgent, accept } : { "user-agent": userAgent },
      signal: AbortSignal.timeout(LIVE_FETCH_TIMEOUT_MS)
    },
    { maxRedirects, privateAddressResolver: (host) => resolvesToPrivateAddress(host, fetcher) }
  );
}

/** @param {Response} response */
async function readBody(response, limit = PAGE_BODY_MAX_BYTES) {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks = [];
  let size = 0;
  while (size < limit) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.byteLength;
  }
  await reader.cancel().catch(() => {});
  const all = new Uint8Array(Math.min(size, limit));
  let offset = 0;
  for (const chunk of chunks) {
    const piece = chunk.subarray(0, all.length - offset);
    all.set(piece, offset);
    offset += piece.length;
    if (offset >= all.length) break;
  }
  return new TextDecoder().decode(all);
}

/** @param {typeof import("../../shared/url-safety.js").safeFetch} fetcher
 * @param {string} url
 * @param {{ agent: string, userAgent: string }} input2
 * @param {Parameters<typeof wallFingerprint>[0] & { url?: string }} baseline */
async function aiProbe(fetcher, url, { agent, userAgent }, baseline) {
  try {
    const { response, finalUrl } = await fetchAs(fetcher, url, userAgent);
    const headers = Object.fromEntries(response.headers.entries());
    const body = /html/i.test(headers["content-type"] || "") ? await readBody(response, PROBE_BODY_MAX_BYTES) : "";
    if (!body) await response.body?.cancel().catch(() => {});
    const probe = { status: response.status, headers, body, url: finalUrl };
    const blocked = firewallBlocked(baseline, probe);
    const away = probeRedirectedAway(baseline, probe);
    return {
      agent,
      status: response.status,
      blocked,
      fingerprint: isBotWall(probe) ? wallFingerprint(probe) : "",
      ...(away ? { away: true, landedOk: response.status < 400 && !isBotWall(probe) } : {}),
      ...(blocked ? { vendor: away ? `sent to ${new URL(finalUrl).hostname}` : wallVendor(probe) } : {})
    };
  } catch (error) {
    const dropped = probeDropped(/** @type {Error} */ (error)?.message);
    return { agent, status: 0, blocked: dropped, ...(dropped ? { vendor: "connection dropped" } : {}) };
  }
}

/** @param {Probe[]} probes */
export function aiFirewall(probes) {
  const answered = probes.filter((/** @type {Probe} */ probe) => probe.status || probe.blocked);
  const walled = answered.filter((/** @type {Probe} */ probe) => probe.blocked);
  /** @param {Probe} probe */
  const why = (probe) => probe.vendor || (probe.status === 402 ? "HTTP 402, pay per crawl" : `HTTP ${probe.status}`);
  const aiNotes = [];
  if (walled.length)
    aiNotes.push({
      level: "error",
      text: `Your CDN or firewall turns away ${walled.map((probe) => `${probe.agent} (${why(probe)})`).join(", ")}, even where robots.txt allows ${walled.length === 1 ? "it" : "them"}. Allow verified AI search crawlers in its bot settings.`
    });
  aiNotes.push({
    level: "info",
    text: answered.length
      ? `We also requested this page as ${answered.map((probe) => probe.agent).join(", ")} from our own network. Firewalls that check a crawler’s IP address can still treat the real bots differently, so confirm in your CDN’s bot log.`
      : "A CDN or firewall can still block AI crawlers. Check your bot settings too."
  });
  return {
    aiFirewall: Object.fromEntries(
      answered.map((/** @type {Probe} */ probe) => [
        probe.agent,
        `. Firewall: ${probe.blocked ? `blocked (${why(probe)})` : "let in"}`
      ])
    ),
    aiNotes,
    ...(walled.length
      ? { aiWalled: `A firewall turns away ${walled.length} AI search crawler${walled.length === 1 ? "" : "s"}` }
      : {})
  };
}

/** @param {typeof import("../../shared/url-safety.js").safeFetch} fetcher
 * @param {string} url */
async function browserWall(fetcher, url) {
  try {
    const { response, finalUrl } = await fetchAs(fetcher, url, LIVE_FETCH_UA);
    const headers = Object.fromEntries(response.headers.entries());
    const body = /html/i.test(headers["content-type"] || "") ? await readBody(response, PROBE_BODY_MAX_BYTES) : "";
    if (!body) await response.body?.cancel().catch(() => {});
    const result = { status: response.status, headers, body, url: finalUrl };
    return isBotWall(result) ? wallFingerprint(result) : "";
  } catch {
    return "";
  }
}

/** @param {Probe[]} probes
 * @param {Set<unknown>} plain
 * @param {Probe[]} stricter */
export function wallFirewall(probes, plain, stricter) {
  const answered = probes.filter((/** @type {Probe} */ probe) => probe.status || probe.blocked);
  /** @param {Probe} probe */
  const verdict = (probe) =>
    stricter.includes(probe)
      ? `blocked (${probe.vendor || `HTTP ${probe.status}`})`
      : plain.has(probe.fingerprint)
        ? "the same bot check as browsers"
        : "let in";
  return {
    aiFirewall: Object.fromEntries(
      answered.map((/** @type {Probe} */ probe) => [probe.agent, `. Firewall: ${verdict(probe)}`])
    ),
    aiNotes: [
      {
        level: "info",
        text: "We also asked as each AI bot from our own network. Firewalls that check a bot’s IP address can let the real ones through, so confirm in your CDN’s bot log."
      }
    ],
    aiWalled: stricter.length
      ? `A firewall turns away ${stricter.length} AI search crawler${stricter.length === 1 ? "" : "s"}`
      : "A bot check answers, not the page"
  };
}

/** @param {typeof import("../../shared/url-safety.js").safeFetch} fetcher
 * @param {string} url */
async function robotsTxtFor(fetcher, url) {
  try {
    const { response } = await fetchAs(fetcher, new URL("/robots.txt", url).href, LIVE_FETCH_UA, { accept: "" });
    if (response.status !== 200) return "";
    return (await readBody(response)).slice(0, ROBOTS_TXT_MAX_CHARS);
  } catch {
    return "";
  }
}

/** @param {{ percentiles?: { p75?: unknown } } | undefined} metric */
const P75 = (metric) => {
  const value = metric?.percentiles?.p75;
  return value === undefined ? undefined : Number(value);
};

/** @param {Env} env
 * @param {typeof import("../../shared/url-safety.js").safeFetch} fetcher
 * @param {string} url */
async function cruxFor(env, fetcher, url) {
  const key = cruxKey(env);
  if (!key) return { off: true, reason: "Real-user data lookups are switched off right now. Try again later." };
  for (const [scope, body] of [
    ["page", { url }],
    ["origin", { origin: new URL(url).origin }]
  ]) {
    const response = await fetcher(
      `https://chromeuxreport.googleapis.com/v1/records:queryRecord?key=${encodeURIComponent(key)}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(LIVE_FETCH_TIMEOUT_MS)
      }
    ).catch(() => null);
    if (!response?.ok) continue;
    const metrics = (await response.json().catch(() => null))?.record?.metrics || {};
    const values = Object.fromEntries(Object.entries(metrics).map(([name, metric]) => [name, P75(metric)]));
    if (Object.values(values).some((value) => value !== undefined)) return { scope, metrics: values };
  }
  return { reason: "Chrome has no real-user data for this page or its site yet. Pages need enough Chrome visitors." };
}

/** @param {Env} env
 * @param {string} url
 * @param {string} tool */
export async function inspectUrl(env, url, tool, fetcher = safeFetch) {
  const { response, finalUrl, redirectChain } = await fetchAs(fetcher, url, LIVE_FETCH_UA, {
    maxRedirects: SHOWN_CHAIN_MAX_REDIRECTS
  });
  const headers = Object.fromEntries(
    LIVE_HEADERS.map((name) => [name, response.headers.get(name)]).filter(([, value]) => value)
  );
  const data =
    /** @type {{ url: string, finalUrl: string, status: number, chain: typeof redirectChain, headers: typeof headers, botWall?: boolean, wallText?: string, wallHref?: string, page?: ReturnType<typeof readPage>, robotsTxt?: string, crux?: Awaited<ReturnType<typeof cruxFor>> }} */ ({
      url,
      finalUrl,
      status: response.status,
      chain: redirectChain,
      headers
    });
  const needsHtml = ["indexability-checker", "ai-crawler-checker", "structured-data-validator"].includes(tool);
  const isHtml = /html/i.test(headers["content-type"] || "");
  const body =
    isHtml && (needsHtml || response.status >= 400 || response.status === 202) ? await readBody(response) : null;
  if (body === null) await response.body?.cancel().catch(() => {});
  const allHeaders = Object.fromEntries(response.headers.entries());
  const baseline = { status: response.status, headers: allHeaders, body: body || "", url: finalUrl };
  if (tool !== "core-web-vitals" && isBotWall(baseline)) {
    data.botWall = true;
    const vendor = wallVendor(baseline);
    data.wallText = `${vendor ? `${vendor}’s bot check` : "A bot check"} answered, not the page. Let us through`;
    if (tool === "ai-crawler-checker") {
      const plain = new Set([wallFingerprint(baseline)]);
      const probes = await Promise.all(
        AI_PROBE_AGENTS.map((agent) => aiProbe(fetcher, finalUrl, agent, { ...baseline, status: 200, url: finalUrl }))
      );
      /** @param {Probe} probe */
      const differs = (probe) =>
        probe.blocked && !(probe.away && probe.landedOk) && !plain.has(/** @type {string} */ (probe.fingerprint));
      if (probes.some(differs)) {
        const again = await browserWall(fetcher, finalUrl);
        if (again) plain.add(again);
      }
      const stricter = probes.filter(differs);
      if (stricter.length)
        data.wallText = `${data.wallText}. AI crawlers get a different block (${stricter.map((probe) => probe.agent).join(", ")}), so check your AI bot settings too`;
      Object.assign(data, wallFirewall(probes, plain, stricter), { robotsTxt: await robotsTxtFor(fetcher, finalUrl) });
    }
    data.wallHref = `/bot#${wallHelpAnchor(vendor)}`;
    return data;
  }
  if (needsHtml && body !== null) data.page = readPage(body, finalUrl);
  if (["indexability-checker", "ai-crawler-checker"].includes(tool))
    data.robotsTxt = await robotsTxtFor(fetcher, finalUrl);
  if (tool === "ai-crawler-checker")
    Object.assign(
      data,
      aiFirewall(await Promise.all(AI_PROBE_AGENTS.map((agent) => aiProbe(fetcher, finalUrl, agent, baseline))))
    );
  if (tool === "core-web-vitals") data.crux = await cruxFor(env, fetcher, finalUrl);
  return data;
}

/** @param {string} tool
 * @param {string} url */
export function isToolExample(tool, url) {
  const example = toolBySlug(tool);
  if (!example?.live) return false;
  const checked = validatePublicCheckUrl(defaultValues(example).url);
  return checked.ok && checked.url === url;
}

/** @param {string} targetHost
 * @param {string} ipHash */
export async function liveToolQuotaChecks(ipHash, targetHost, now = new Date(), { example = false } = {}) {
  const targetKey = await quotaTargetKey(targetHost);
  const rules = [
    {
      name: "ip-hour",
      per: "hour",
      key: ipHash,
      limit: LIVE_TOOL_LIMITS.ipHour,
      error: (/** @type {string} */ when) => `You’ve used this hour’s free live checks. Try again ${when}.`
    },
    {
      name: "ip-day",
      per: "day",
      key: ipHash,
      limit: LIVE_TOOL_LIMITS.ipDay,
      error: (/** @type {string} */ when) => `You’ve used today’s free live checks. Try again ${when}.`
    },
    ...(example
      ? []
      : [
          {
            name: "target-hour",
            per: "hour",
            key: targetKey,
            limit: LIVE_TOOL_LIMITS.targetHour,
            error: (/** @type {string} */ when) => `That site has had its live checks for this hour. Try again ${when}.`
          },
          {
            name: "target-day",
            per: "day",
            key: targetKey,
            limit: LIVE_TOOL_LIMITS.targetDay,
            error: (/** @type {string} */ when) => `That site has had its live checks for today. Try again ${when}.`
          }
        ])
  ];
  return quotaRules("tools", rules, now);
}

/** @param {Request} request
 * @param {Env} env */
export async function runLiveTool(request, env) {
  const started = Date.now();
  const parsed = await parseJsonBody(request, Body);
  const tool = parsed.error ? "" : parsed.data.tool;
  /** @param {Response} response
   * @param {string} outcome */
  const done = async (response, outcome, host = "", detail = "") => {
    if (tool) await recordToolOutcome(env, { tool, outcome, ms: Date.now() - started, host, detail });
    return response;
  };
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const validated = validatePublicCheckUrl(parsed.data.url);
  if (!validated.ok) return done(jsonNoStore({ error: validated.error }, 400), "invalid");
  const host = new URL(/** @type {string} set when ok */ (validated.url)).hostname;
  const quota = await checkQuotaSet(
    env,
    await liveToolQuotaChecks(await requestNetworkHash(request, env), host, new Date(), {
      example: isToolExample(tool, /** @type {string} */ (validated.url))
    })
  );
  if (!quota.ok)
    return done(
      jsonNoStore({ error: quota.error, resetAt: quota.resetAt }, 429),
      "quota",
      host,
      String(quota.bucket).split(":").slice(0, 2).join(":")
    );
  try {
    return done(jsonNoStore(await inspectUrl(env, /** @type {string} */ (validated.url), tool)), "ok", host);
  } catch (error) {
    const message = String(/** @type {Error} */ (error)?.message || "");
    const timedOut = /** @type {Error} */ (error)?.name === "TimeoutError";
    const refused = message.length < 200 && /redirect|private|public|loop/i.test(message);
    return done(
      jsonNoStore(
        {
          error: timedOut
            ? "That site took too long to answer. Try again, or check that it loads in a browser."
            : refused
              ? message
              : "The site didn’t respond. Check that the address is right and the site is up."
        },
        422
      ),
      timedOut ? "timeout" : refused ? (/private/i.test(message) ? "private" : "site") : "unreachable",
      host,
      message
    );
  }
}
