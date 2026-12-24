import { LIVE_TOOL_SLUGS } from "../../shared/free-tools/live-slugs.js";
import { isBotWall, wallFingerprint, wallHelpAnchor, wallVendor } from "../../shared/bot-walls.js";
import { lowerAscii, nextOpenTag, openTagPattern, stripTags } from "../../shared/html-scan.js";
import { AI_PROBE_AGENTS, firewallBlocked, probeDropped, probeRedirectedAway } from "../../shared/robots-access.js";
import { describeSchemaProblem, structuredDataProblems } from "../../shared/site-audit-rules.js";
import { fetchPublicUrl, resolvesToPrivateAddress, safeFetch } from "../../shared/url-safety.js";
import { cruxKey } from "../lib/crux-history.js";
import { jsonNoStore } from "../lib/http.js";
import { quotaRules } from "../lib/quota-rules.js";
import { checkQuotaSet, quotaTargetKey, requestNetworkHash } from "../lib/security.js";
import { parseJsonBody, z } from "../lib/validation.js";
import { recordToolOutcome } from "../lib/tool-outcomes.js";
import { validatePublicCheckUrl } from "./public-check.js";

export const LIVE_TOOL_LIMITS = { ipHour: 40, ipDay: 150, targetHour: 20, targetDay: 60 };
const MAX_HTML_BYTES = 1_500_000;
const TIMEOUT_MS = 12_000;
const UA = "Mozilla/5.0 (compatible; SEOFixKitTools/1.0; +https://seofixkit.com/bot)";
const KEPT_HEADERS = [
  "content-type",
  "cache-control",
  "content-encoding",
  "x-robots-tag",
  "link",
  "vary",
  "last-modified",
  "etag",
  "strict-transport-security",
  "content-security-policy",
  "x-content-type-options",
  "server"
];

const Body = z.object({ url: z.string().max(2048), tool: z.enum(LIVE_TOOL_SLUGS) });

const decode = (value = "") =>
  value
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

function attr(tag, name) {
  const match = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return decode((match?.[1] ?? match?.[2] ?? match?.[3] ?? "").trim());
}

const typesOf = (node) =>
  !node || typeof node !== "object"
    ? []
    : Array.isArray(node)
      ? node.flatMap(typesOf)
      : [
          ...[node["@type"]].flat().filter(Boolean).map(String),
          ...(Array.isArray(node["@graph"]) ? node["@graph"].flatMap(typesOf) : [])
        ];

const META_OR_LINK = openTagPattern("meta", "link");
const SCRIPT = openTagPattern("script");
const HEAD = openTagPattern("head");
const HIDDEN_BLOCK = openTagPattern("script", "style", "noscript", "template");
const LD_JSON_TYPE = /type\s*=\s*["']?application\/ld\+json/i;

function metaAndLinkTags(head, lower) {
  const tags = [];
  let tag = nextOpenTag(META_OR_LINK, lower);
  while (tag) {
    const end = lower.indexOf(">", tag.at + 5);
    if (end === -1) break;
    tags.push(head.slice(tag.at, end + 1));
    tag = nextOpenTag(META_OR_LINK, lower, end + 1);
  }
  return tags;
}

function titleText(head, lower) {
  const at = lower.indexOf("<title");
  const open = at === -1 ? -1 : lower.indexOf(">", at + 6);
  const close = open === -1 ? -1 : lower.indexOf("</title>", open + 1);
  return close === -1 ? "" : head.slice(open + 1, close);
}

function jsonLdTexts(html, lower, limit) {
  const texts = [];
  let tag = nextOpenTag(SCRIPT, lower);
  while (tag && texts.length < limit) {
    const open = lower.indexOf(">", tag.at + 7);
    if (open === -1) break;
    if (LD_JSON_TYPE.test(html.slice(tag.at + 7, open))) {
      const close = lower.indexOf("</script>", open + 1);
      if (close === -1) break;
      texts.push(html.slice(open + 1, close));
      tag = nextOpenTag(SCRIPT, lower, close + 9);
    } else tag = nextOpenTag(SCRIPT, lower, open + 1);
  }
  return texts;
}

function withoutHead(html, lower) {
  const tag = nextOpenTag(HEAD, lower);
  const close = tag ? lower.indexOf("</head>", tag.at + 5) : -1;
  return close === -1 ? html : `${html.slice(0, tag.at)} ${html.slice(close + 7)}`;
}

function withoutHiddenBlocks(html) {
  const lower = lowerAscii(html);
  const unclosed = new Set();
  let out = "";
  let from = 0;
  let tag = nextOpenTag(HIDDEN_BLOCK, lower);
  while (tag) {
    const close = unclosed.has(tag.name) ? -1 : lower.indexOf(`</${tag.name}>`, tag.at + tag.name.length + 1);
    if (close === -1) {
      unclosed.add(tag.name);
      tag = nextOpenTag(HIDDEN_BLOCK, lower, tag.at + 1);
    } else {
      out += `${html.slice(from, tag.at)} `;
      from = close + tag.name.length + 3;
      tag = nextOpenTag(HIDDEN_BLOCK, lower, from);
    }
  }
  return out + html.slice(from);
}

export function readPage(html, baseUrl) {
  const head = html.slice(0, 400_000);
  const lowerHtml = lowerAscii(html);
  const lowerHead = lowerHtml.slice(0, 400_000);
  const tags = metaAndLinkTags(head, lowerHead);
  const canonicals = tags.filter((tag) => /^<link/i.test(tag) && /\brel\s*=\s*["']?canonical\b/i.test(tag));
  const resolve = (href) => {
    try {
      return new URL(href, baseUrl).href;
    } catch {
      return href;
    }
  };
  const metaRobots = tags
    .filter((tag) => /^<meta/i.test(tag) && /^(robots|googlebot)$/i.test(attr(tag, "name")))
    .map((tag) => attr(tag, "content"))
    .join(", ");
  const jsonLd = jsonLdTexts(html, lowerHtml, 20).map((block) => {
    const text = block.trim();
    try {
      return { text, types: typesOf(JSON.parse(text)) };
    } catch {
      return { text, types: [], invalid: true };
    }
  });
  const problems = structuredDataProblems(jsonLd.filter((block) => !block.invalid).map((block) => block.text)).map(
    (problem) => `${describeSchemaProblem(problem)} (see ${problem.doc}).`
  );
  jsonLd.forEach((block, index) => {
    if (block.invalid) problems.unshift(`JSON-LD block ${index + 1} is not valid JSON, so search engines ignore it.`);
  });
  const text = stripTags(withoutHiddenBlocks(withoutHead(html, lowerHtml))).replace(/&[a-z#0-9]+;/gi, " ");
  return {
    title: decode(titleText(head, lowerHead).trim()),
    canonical: canonicals[0] ? resolve(attr(canonicals[0], "href")) : "",
    canonicalCount: canonicals.length,
    metaRobots,
    rawWords: (text.match(/[\p{L}\p{N}]+/gu) || []).length,
    jsonLd: jsonLd.map(({ text: blockText, types }) => ({ text: blockText.slice(0, 20_000), types })),
    jsonLdProblems: problems,
    microdata: /\sitemscope\b/i.test(html)
  };
}

async function readBody(response, limit = MAX_HTML_BYTES) {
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

async function aiProbe(fetcher, url, { agent, userAgent }, baseline) {
  try {
    const { response, finalUrl } = await fetchPublicUrl(
      fetcher,
      url,
      {
        headers: { "user-agent": userAgent, accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5" },
        signal: AbortSignal.timeout(TIMEOUT_MS)
      },
      { maxRedirects: 5, privateAddressResolver: (host) => resolvesToPrivateAddress(host, fetcher) }
    );
    const headers = Object.fromEntries(response.headers.entries());
    const body = /html/i.test(headers["content-type"] || "") ? await readBody(response, 20_000) : "";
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
    const dropped = probeDropped(error?.message);
    return { agent, status: 0, blocked: dropped, ...(dropped ? { vendor: "connection dropped" } : {}) };
  }
}

export function aiFirewall(probes) {
  const answered = probes.filter((probe) => probe.status || probe.blocked);
  const walled = answered.filter((probe) => probe.blocked);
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
      ? `We also requested this page as ${answered.map((probe) => probe.agent).join(", ")} from our own network. Firewalls that check a crawler's IP address can still treat the real bots differently, so confirm in your CDN's bot log.`
      : "A CDN or firewall can still block AI crawlers. Check your bot settings too."
  });
  return {
    aiFirewall: Object.fromEntries(
      answered.map((probe) => [probe.agent, `. Firewall: ${probe.blocked ? `blocked (${why(probe)})` : "let in"}`])
    ),
    aiNotes,
    ...(walled.length
      ? { aiWalled: `A firewall turns away ${walled.length} AI search crawler${walled.length === 1 ? "" : "s"}` }
      : {})
  };
}

async function browserWall(fetcher, url) {
  try {
    const { response, finalUrl } = await fetchPublicUrl(
      fetcher,
      url,
      {
        headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5" },
        signal: AbortSignal.timeout(TIMEOUT_MS)
      },
      { maxRedirects: 5, privateAddressResolver: (host) => resolvesToPrivateAddress(host, fetcher) }
    );
    const headers = Object.fromEntries(response.headers.entries());
    const body = /html/i.test(headers["content-type"] || "") ? await readBody(response, 20_000) : "";
    if (!body) await response.body?.cancel().catch(() => {});
    const result = { status: response.status, headers, body, url: finalUrl };
    return isBotWall(result) ? wallFingerprint(result) : "";
  } catch {
    return "";
  }
}

export function wallFirewall(probes, plain, stricter) {
  const answered = probes.filter((probe) => probe.status || probe.blocked);
  const verdict = (probe) =>
    stricter.includes(probe)
      ? `blocked (${probe.vendor || `HTTP ${probe.status}`})`
      : plain.has(probe.fingerprint)
        ? "the same bot check as browsers"
        : "let in";
  return {
    aiFirewall: Object.fromEntries(answered.map((probe) => [probe.agent, `. Firewall: ${verdict(probe)}`])),
    aiNotes: [
      {
        level: "info",
        text: "We also asked as each AI bot from our own network. Firewalls that check a bot's IP address can let the real ones through, so confirm in your CDN's bot log."
      }
    ],
    aiWalled: stricter.length
      ? `A firewall turns away ${stricter.length} AI search crawler${stricter.length === 1 ? "" : "s"}`
      : "A bot check answers, not the page"
  };
}

async function robotsTxtFor(fetcher, url) {
  try {
    const { response } = await fetchPublicUrl(
      fetcher,
      new URL("/robots.txt", url).href,
      { headers: { "user-agent": UA }, signal: AbortSignal.timeout(TIMEOUT_MS) },
      { maxRedirects: 5, privateAddressResolver: (host) => resolvesToPrivateAddress(host, fetcher) }
    );
    if (response.status !== 200) return "";
    return (await readBody(response)).slice(0, 500_000);
  } catch {
    return "";
  }
}

const P75 = (metric) => {
  const value = metric?.percentiles?.p75;
  return value === undefined ? undefined : Number(value);
};

async function cruxFor(env, fetcher, url) {
  const key = cruxKey(env);
  if (!key) return { reason: "Real-user data lookups are switched off right now. Try again later." };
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
        signal: AbortSignal.timeout(TIMEOUT_MS)
      }
    ).catch(() => null);
    if (!response?.ok) continue;
    const metrics = (await response.json().catch(() => null))?.record?.metrics || {};
    const values = Object.fromEntries(Object.entries(metrics).map(([name, metric]) => [name, P75(metric)]));
    if (Object.values(values).some((value) => value !== undefined)) return { scope, metrics: values };
  }
  return { reason: "Chrome has no real-user data for this page or its site yet. Pages need enough Chrome visitors." };
}

export async function inspectUrl(env, url, tool, fetcher = safeFetch) {
  const { response, finalUrl, redirectChain } = await fetchPublicUrl(
    fetcher,
    url,
    {
      headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5" },
      signal: AbortSignal.timeout(TIMEOUT_MS)
    },
    { maxRedirects: 10, privateAddressResolver: (host) => resolvesToPrivateAddress(host, fetcher) }
  );
  const headers = Object.fromEntries(
    KEPT_HEADERS.map((name) => [name, response.headers.get(name)]).filter(([, value]) => value)
  );
  const data = { url, finalUrl, status: response.status, chain: redirectChain, headers };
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
    data.wallText = `${vendor ? `${vendor}'s bot check` : "A bot check"} answered, not the page. Let us through`;
    if (tool === "ai-crawler-checker") {
      const plain = new Set([wallFingerprint(baseline)]);
      const probes = await Promise.all(
        AI_PROBE_AGENTS.map((agent) => aiProbe(fetcher, finalUrl, agent, { ...baseline, status: 200, url: finalUrl }))
      );
      const differs = (probe) => probe.blocked && !(probe.away && probe.landedOk) && !plain.has(probe.fingerprint);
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

export async function liveToolQuotaChecks(ipHash, targetHost, now = new Date()) {
  const targetKey = await quotaTargetKey(targetHost);
  return quotaRules(
    "tools",
    [
      {
        name: "ip-hour",
        per: "hour",
        key: ipHash,
        limit: LIVE_TOOL_LIMITS.ipHour,
        error: "You have used this hour's free live checks. Try again in an hour."
      },
      {
        name: "ip-day",
        per: "day",
        key: ipHash,
        limit: LIVE_TOOL_LIMITS.ipDay,
        error: "You have used today's free live checks. Try again tomorrow."
      },
      {
        name: "target-hour",
        per: "hour",
        key: targetKey,
        limit: LIVE_TOOL_LIMITS.targetHour,
        error: "That site has already had many live checks this hour. Try again in an hour."
      },
      {
        name: "target-day",
        per: "day",
        key: targetKey,
        limit: LIVE_TOOL_LIMITS.targetDay,
        error: "That site has had its live checks for today. Try again tomorrow."
      }
    ],
    now
  );
}

export async function runLiveTool(request, env) {
  const started = Date.now();
  const parsed = await parseJsonBody(request, Body);
  const tool = parsed.error ? "" : parsed.data.tool;
  const done = async (response, outcome, host = "", detail = "") => {
    if (tool) await recordToolOutcome(env, { tool, outcome, ms: Date.now() - started, host, detail });
    return response;
  };
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const validated = validatePublicCheckUrl(parsed.data.url);
  if (!validated.ok) return done(jsonNoStore({ error: validated.error }, 400), "invalid");
  const host = new URL(validated.url).hostname;
  if (await resolvesToPrivateAddress(host))
    return done(
      jsonNoStore({ error: "This URL points at a private or internal address and cannot be checked." }, 400),
      "private",
      host
    );
  const quota = await checkQuotaSet(env, await liveToolQuotaChecks(await requestNetworkHash(request, env), host));
  if (!quota.ok)
    return done(
      jsonNoStore({ error: quota.error, resetAt: quota.resetAt }, 429),
      "quota",
      host,
      String(quota.bucket).split(":").slice(0, 2).join(":")
    );
  try {
    return done(jsonNoStore(await inspectUrl(env, validated.url, tool)), "ok", host);
  } catch (error) {
    const message = String(error?.message || "");
    const timedOut = error?.name === "TimeoutError";
    const refused = message.length < 200 && /redirect|private|public|loop/i.test(message);
    return done(
      jsonNoStore(
        {
          error: timedOut
            ? "That site took too long to answer. Try again, or check that it loads in a browser."
            : refused
              ? message
              : "We could not reach that URL. Check the address and that the site is up."
        },
        422
      ),
      timedOut ? "timeout" : refused ? (/private/i.test(message) ? "private" : "site") : "unreachable",
      host,
      message
    );
  }
}
