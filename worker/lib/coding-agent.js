import { htmlToMarkdown } from "../../shared/agent-readiness.js";
import {
  CODING_AGENT_LIMITS,
  cleanCodingAgentSettings,
  codingAgentActive,
  codingAgentReadiness,
  codingPromptRequest,
  devToolSignals,
  installCommands,
  parseCodingPrompts
} from "../../shared/coding-agent-visibility.js";
import { registrableDomain } from "../../shared/link-graph.js";
import { fetchPublicUrl, resolvesToPrivateAddress, safeFetch } from "../../shared/url-safety.js";
import { askJudge } from "./ai-answer-engines.js";
import { runBounded } from "./bounded.js";
import { parseJson } from "./text.js";

const TIMEOUT_MS = 10_000;
const PAGE_BYTES = 600_000;
const READINESS_DAYS = 6;
const USER_AGENT = "SEOFixKitBot/1.0 (+https://seofixkit.com/bot)";
const MCP_REGISTRY = "https://registry.modelcontextprotocol.io/v0/servers";

/** @typedef {(input: string, init?: RequestInit) => Promise<Response>} AgentFetcher */
/** @typedef {import("../../shared/coding-agent-visibility.js").PackageRef} PackageRef */

/** @param {Response} response @param {number} limit */
async function readCapped(response, limit) {
  const text = await response.text().catch(() => "");
  return text.slice(0, limit);
}

/** @param {string} url @param {AgentFetcher} fetcher @param {(hostname: string) => Promise<boolean>} resolver */
async function readDocsPage(url, fetcher, resolver) {
  try {
    const { response, finalUrl } = await fetchPublicUrl(
      fetcher,
      url,
      {
        method: "GET",
        headers: { "user-agent": USER_AGENT, accept: "text/html,text/markdown;q=0.9,*/*;q=0.5" },
        signal: AbortSignal.timeout(TIMEOUT_MS)
      },
      { privateAddressResolver: resolver, maxRedirects: 3 }
    );
    if (!response.ok) return { url, text: "", ok: false };
    const body = await readCapped(response, PAGE_BYTES);
    const type = String(response.headers?.get?.("content-type") || "").toLowerCase();
    return { url: finalUrl || url, text: type.includes("html") ? htmlToMarkdown(body, url) : body, ok: true };
  } catch {
    return { url, text: "", ok: false };
  }
}

/** @param {PackageRef} pkg */
const registryUrl = (pkg) =>
  pkg.manager === "pypi"
    ? `https://pypi.org/pypi/${encodeURIComponent(pkg.name)}/json`
    : `https://registry.npmjs.org/${pkg.name.startsWith("@") ? `@${encodeURIComponent(pkg.name.slice(1))}` : encodeURIComponent(pkg.name)}`;

/** @param {PackageRef} pkg @param {AgentFetcher} fetcher */
async function published(pkg, fetcher) {
  try {
    const response = await fetcher(registryUrl(pkg), {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    return response.ok;
  } catch {
    return false;
  }
}

/** @param {string | null | undefined} url */
function hostOf(url) {
  try {
    return new URL(url || "").hostname.toLowerCase();
  } catch {
    return "";
  }
}

/** @param {unknown} value */
const slug = (value) =>
  String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");

/** @param {any} payload the MCP Registry's server list
 * @param {{ name?: string, host?: string }} brand
 * @returns {{ name: string, url: string } | null} the brand's own server: one whose website is on the brand's domain,
 *   whose reverse-DNS name is the brand's domain, or whose GitHub namespace is the brand's name */
export function brandMcpServer(payload, brand = {}) {
  const domain = registrableDomain(brand.host || "") || "";
  const reversed = domain.split(".").reverse().join(".");
  const name = slug(brand.name);
  for (const entry of payload?.servers || []) {
    const server = entry?.server || entry || {};
    const id = String(server.name || "").toLowerCase();
    const site = hostOf(server.websiteUrl);
    const namespace = id.split("/")[0] || "";
    const owned =
      (domain && (site === domain || site.endsWith(`.${domain}`))) ||
      (reversed && (namespace === reversed || namespace.startsWith(`${reversed}.`))) ||
      (name.length >= 3 && namespace === `io.github.${name}`);
    if (owned) return { name: server.name, url: server.websiteUrl || server.repository?.url || "" };
  }
  return null;
}

/** @param {{ name?: string, host?: string }} brand @param {AgentFetcher} fetcher */
async function mcpRegistryEntry(brand, fetcher) {
  const term = slug(brand.name) || slug(String(brand.host || "").split(".")[0]);
  if (term.length < 3) return null;
  try {
    const response = await fetcher(`${MCP_REGISTRY}?search=${encodeURIComponent(term)}&limit=30`, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    return response.ok ? brandMcpServer(await response.json().catch(() => null), brand) : null;
  } catch {
    return null;
  }
}

/** @param {any} report
 * @param {any} signals devToolSignals(report)
 * @param {{ name?: string, host?: string }} brand
 * @param {any} fetcher
 * @returns {Promise<any>} the coding agent readiness checklist, from the saved report plus a fresh read of up to
 *   three docs pages (without JavaScript), npm and PyPI lookups and an MCP Registry search */
export async function readCodingAgentReadiness(report, signals, brand, fetcher) {
  const resolver = (/** @type {string} */ hostname) => resolvesToPrivateAddress(hostname, fetcher);
  const urls = [...new Set([signals.quickstartUrl, ...signals.docsUrls].filter(Boolean))].slice(
    0,
    CODING_AGENT_LIMITS.pages
  );
  const pages = await runBounded(urls, 3, (url) => readDocsPage(url, fetcher, resolver));
  const found = [...signals.packages];
  for (const pkg of pages.flatMap((page) => installCommands(page.text)))
    if (
      (pkg.manager === "npm" || pkg.manager === "pypi") &&
      !found.some((item) => item.manager === pkg.manager && item.name.toLowerCase() === pkg.name.toLowerCase())
    )
      found.push(pkg);
  const packages = await runBounded(found.slice(0, CODING_AGENT_LIMITS.packages), 4, async (pkg) => ({
    ...pkg,
    found: await published(pkg, fetcher)
  }));
  const mcpRegistry = await mcpRegistryEntry(brand, fetcher);
  return codingAgentReadiness({ report, pages, packages, mcpRegistry });
}

/** @param {any} env
 * @param {{ row: any, brand: any, facts: string, rivals: string[], report: any, judge: any, allowance?: any,
 *   fetcher?: any, now: string }} input
 * @returns {Promise<{ prompts: string[], readiness: any }>} the coding agent questions a full run asks (none when the
 *   site is switched off or doesn't look like a developer tool) and the readiness checklist. Works out whether the
 *   site is a developer tool from its latest report, writes questions with the judge model the first time (charged to
 *   the customer), refreshes the checklist weekly and saves all of it on the site. */
export async function prepareCodingAgent(env, { row, brand, facts, rivals, report, judge, allowance, fetcher, now }) {
  const saved = parseJson(row.coding_agent_json, {}) || {};
  const settings = cleanCodingAgentSettings(null, saved);
  if (settings.mode === "off") return { prompts: [], readiness: null };
  const signals = report ? devToolSignals(report) : null;
  if (signals) settings.devTool = signals.devTool;
  if (codingAgentActive(settings)) {
    if (!settings.prompts.length && judge) {
      try {
        const reply = await askJudge(env, judge, codingPromptRequest({ brand, facts, rivals }), fetcher, {
          allowance
        });
        settings.prompts = parseCodingPrompts(reply, brand);
      } catch {
        settings.prompts = [];
      }
    }
    const stale = !settings.checkedAt || Date.parse(now) - Date.parse(settings.checkedAt) > READINESS_DAYS * 86_400_000;
    if (report && signals && stale) {
      settings.readiness = await readCodingAgentReadiness(report, signals, brand, fetcher || safeFetch).catch(
        () => settings.readiness
      );
      settings.checkedAt = now;
    }
  }
  await env.WAITLIST_DB.prepare(`UPDATE ai_visibility_sites SET coding_agent_json = ? WHERE id = ?`)
    .bind(JSON.stringify(settings), row.id)
    .run();
  return codingAgentActive(settings)
    ? { prompts: settings.prompts, readiness: settings.readiness }
    : { prompts: [], readiness: null };
}
