export const FULL_API_SCOPES = [
  "audits:read",
  "audits:write",
  "fixes:write",
  "large_crawls:read",
  "large_crawls:write",
  "projects:read",
  "projects:write",
  "search_console:read",
  "search_console:write"
];

export const MCP_OAUTH_MARKER = "mcp:oauth";

export const OAUTH_GRANTED_SCOPES = [
  "audits:read",
  "audits:write",
  "large_crawls:read",
  "projects:read",
  "search_console:read"
];

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

const AREAS = [
  [/^\/v1\/audits\/[^/]+\/(repair-actions|repair-queue|ads-changes|ad-drafts|outreach|serp-insights)(\/|$)/, "fixes"],
  [/^\/v1\/audits\/[^/]+\/post-stacks\/check$/, "audits"],
  [/^\/v1\/audits\/[^/]+\/post-stacks(\/|$)/, "fixes"],
  [/^\/v1\/(audits|page-check|draft-check|looker|ai-visibility|content-briefs)(\/|$)/, "audits"],
  [/^\/v1\/large-crawls(\/|$)/, "large_crawls"],
  [/^\/v1\/(search-console|bing)(\/|$)/, "search_console"],
  [/^\/v1\/(projects|sites|webhooks|links)(\/|$)/, "projects"]
];

const POST_READS = [
  /^\/v1\/search-console\/(query|inspect)$/,
  /^\/v1\/bing\/(url-info|ai-citations)$/,
  /^\/v1\/audits\/[^/]+\/(ask|rank-history|ad-copy|post-stacks\/check)$/
];

export function requiredApiScope(method = "GET", pathname = "") {
  if (!pathname.startsWith("/v1/")) return "";
  const verb = String(method || "GET").toUpperCase();
  if (verb === "DELETE" && /^\/v1\/audits\/[^/]+$/.test(pathname)) return "projects:write";
  const area = AREAS.find(([pattern]) => pattern.test(pathname))?.[1];
  if (!area) return "projects:write";
  if (READ_METHODS.has(verb) || POST_READS.some((pattern) => pattern.test(pathname))) return `${area}:read`;
  return `${area}:write`;
}

export function effectiveApiScopes(stored = []) {
  const scopes = Array.isArray(stored) ? stored.map(String) : [];
  if (scopes.includes(MCP_OAUTH_MARKER)) return OAUTH_GRANTED_SCOPES.filter((scope) => scopes.includes(scope));
  if (!scopes.length || (scopes.includes("projects:write") && scopes.includes("audits:write")))
    return [...new Set([...scopes, ...FULL_API_SCOPES])];
  return scopes;
}

export function apiScopeDecision({ method, pathname, scopes }) {
  const needed = requiredApiScope(method, pathname);
  if (!needed) return { ok: true };
  if (effectiveApiScopes(scopes).includes(needed)) return { ok: true, scope: needed };
  return { ok: false, scope: needed };
}
