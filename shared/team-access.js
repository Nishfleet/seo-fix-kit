const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

const ALWAYS = [
  /^\/api\/beta\/(session|logout)$/,
  /^\/api\/team\/workspaces?$/,
  /^\/api\/push(\/|$)/,
  /^\/api\/saved-views(\/|$)/,
  /^\/api\/tours(\/|$)/
];

const OWNER_ONLY = [
  /^\/api\/account(\/|$)/,
  /^\/api\/passkeys(\/|$)/,
  /^\/api\/billing(\/|$)/,
  /^\/api\/developer(\/|$)/,
  /^\/api\/beta\/[a-z-]*checkout$/,
  /^\/api\/beta\/fix-request$/,
  /^\/api\/shopify\/billing(\/|$)/
];

const ADMIN_WRITES = [
  /^\/api\/team(\/|$)/,
  /^\/api\/report-domains(\/|$)/,
  /^\/api\/(google|github|microsoft-ads|bing-webmaster|callrail|trackers|shopify|webhooks)(\/|$)/,
  /^\/api\/fix-connections(\/|$)/,
  /^\/api\/agency\/(clients\/[^/]+\/)?portal-users(\/|$)/
];

export const TEAM_ROLES = ["admin", "editor", "viewer"];

export function teamAccessDecision({ path = "", method = "GET", role = "editor" } = {}) {
  const verb = String(method || "GET").toUpperCase();
  if (ALWAYS.some((pattern) => pattern.test(path))) return { ok: true };
  if (OWNER_ONLY.some((pattern) => pattern.test(path)))
    return { ok: false, error: "Only the workspace owner can open billing, account, security and API key settings." };
  if (READ_METHODS.has(verb)) return { ok: true };
  if (role === "viewer") return { ok: false, error: "Viewers can look but not change anything in this workspace." };
  if (role !== "admin" && ADMIN_WRITES.some((pattern) => pattern.test(path)))
    return { ok: false, error: "Only the workspace owner or an admin can change teammates, connections and domains." };
  return { ok: true };
}
