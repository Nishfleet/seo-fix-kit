import { registrableDomain } from "./link-graph.js";

export const DEPLOY_PROVIDERS = { vercel: "Vercel", netlify: "Netlify" };
export const DEPLOY_DEBOUNCE_MS = 10 * 60_000;
const PLATFORM_HOST = /(^|\.)(vercel\.app|vercel\.sh|now\.sh|netlify\.app|netlify\.com)$/;

/** @typedef {{ type?: string, context?: string, state?: string, custom_domain?: string, domain_aliases?: string | string[], ssl_url?: string, url?: string,
 *   payload?: { target?: string | null, alias?: string | string[], deployment?: { url?: string, alias?: string | string[], meta?: { alias?: string | string[] } } } }} DeployPayload */

/** @param {{ get: (name: string) => string | null }} headers @param {DeployPayload | null | undefined} payload @returns {"vercel" | "netlify" | ""} */
export function deployProvider(headers, payload) {
  if (headers.get("x-vercel-signature") || String(payload?.type || "").startsWith("deployment.")) return "vercel";
  if (headers.get("x-webhook-signature") || headers.get("x-netlify-event") || "context" in (payload || {}))
    return "netlify";
  return "";
}

/** @param {unknown} value */
function hostOf(value) {
  const raw = String(value || "")
    .trim()
    .toLowerCase();
  if (!raw) return "";
  try {
    return new URL(/^[a-z]+:\/\//.test(raw) ? raw : `https://${raw}`).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** @param {string} provider @param {DeployPayload} [payload] @returns {string[]} */
export function deployHosts(provider, payload = {}) {
  /** @param {string | string[] | undefined} value @returns {string[]} */
  const list = (value) => (Array.isArray(value) ? value : value ? [value] : []);
  const raw =
    provider === "vercel"
      ? [
          payload.payload?.deployment?.url,
          ...list(payload.payload?.alias),
          ...list(payload.payload?.deployment?.alias),
          ...list(payload.payload?.deployment?.meta?.alias)
        ]
      : [payload.custom_domain, ...list(payload.domain_aliases), payload.ssl_url, payload.url];
  return [...new Set(raw.map(hostOf).filter(Boolean))];
}

/** @param {string} provider @param {DeployPayload} [payload] */
export function deployLink(provider, payload = {}) {
  const host = deployHosts(provider, payload)[0];
  return host ? `https://${host}` : "";
}

/** @param {string} provider @param {DeployPayload | null | undefined} payload @param {string} siteHost @returns {{ ignored: string, ok?: undefined } | { ok: true, ignored?: undefined }} */
export function evaluateDeploy(provider, payload, siteHost) {
  if (provider === "vercel") {
    if (payload?.type !== "deployment.succeeded") return { ignored: "Not a finished deploy." };
    if (payload?.payload?.target !== "production") return { ignored: "Not a production deploy." };
  } else if (provider === "netlify") {
    if (payload?.context && payload.context !== "production") return { ignored: "Not a production deploy." };
    if (payload?.state && payload.state !== "ready") return { ignored: "Not a finished deploy." };
  } else return { ignored: "Not a Vercel or Netlify deploy." };
  const own = registrableDomain(hostOf(siteHost));
  /** @description A null payload passes the Netlify checks above and then throws here, as it always has. */
  const custom = deployHosts(provider, /** @type {DeployPayload} */ (payload)).filter(
    (host) => !PLATFORM_HOST.test(host)
  );
  if (custom.length && !custom.some((host) => registrableDomain(host) === own))
    return { ignored: "That deploy is for a different site." };
  return { ok: true };
}

/** @param {string | null | undefined} lastAuditAt @param {number} [now] */
export function debounced(lastAuditAt, now = Date.now()) {
  if (!lastAuditAt) return false;
  return now - Date.parse(lastAuditAt) < DEPLOY_DEBOUNCE_MS;
}

/** @typedef {{ severity?: string, title?: string }} DeltaIssue */
/** @typedef {{ status?: string, servedError?: { report?: string, title?: string, nextStep?: string }, summary?: { scoreBefore?: number | null, scoreNow?: number | null, scoreDelta?: number, newIssuesCount?: number, fixedIssuesCount?: number }, newIssues?: DeltaIssue[], fixedIssues?: DeltaIssue[] }} ReportDelta */

/** @param {ReportDelta | null | undefined} reportDelta @param {number | null} [score] */
export function deployDelta(reportDelta, score = null) {
  if (reportDelta?.status === "skipped_served_error" && reportDelta.servedError?.report === "current")
    return {
      firstRun: false,
      servedError: {
        title: String(reportDelta.servedError.title || "").slice(0, 200),
        nextStep: String(reportDelta.servedError.nextStep || "").slice(0, 500)
      },
      scoreBefore: null,
      scoreNow: null,
      newCritical: [],
      fixed: []
    };
  if (reportDelta?.status !== "ready") return { firstRun: true, scoreNow: score, newCritical: [], fixed: [] };
  const summary = reportDelta.summary || {};
  return {
    firstRun: false,
    scoreBefore: summary.scoreBefore ?? null,
    scoreNow: summary.scoreNow ?? score,
    scoreDelta: summary.scoreDelta ?? 0,
    newCritical: (reportDelta.newIssues || [])
      .filter((issue) => issue.severity === "critical")
      .map((issue) => String(issue.title || "").slice(0, 200))
      .slice(0, 10),
    newCount: summary.newIssuesCount || 0,
    fixed: (reportDelta.fixedIssues || []).map((issue) => String(issue.title || "").slice(0, 200)).slice(0, 10),
    fixedCount: summary.fixedIssuesCount || 0
  };
}
