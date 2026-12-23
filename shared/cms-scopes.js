export const CMS_READ_SCOPE = "cms:read";
export const CMS_WRITE_SCOPE = "cms:write";

const CMS_PATH = /^\/v1\/(audits\/[^/]+\/(cms-fixes|redirects|autopilot)|fix-connections|autopilot)(\/|$)/;

const CMS_WRITES = [
  /^\/v1\/audits\/[^/]+\/cms-fixes\/apply$/,
  /^\/v1\/audits\/[^/]+\/cms-fixes\/[^/]+\/rollback$/,
  /^\/v1\/audits\/[^/]+\/redirects$/,
  /^\/v1\/audits\/[^/]+\/autopilot(\/|$)/,
  /^\/v1\/fix-connections(\/|$)/,
  /^\/v1\/autopilot(\/|$)/
];

/** @param {string} method @param {string} pathname @returns {"" | "cms:read" | "cms:write"} */
export function cmsScopeFor(method, pathname) {
  if (!CMS_PATH.test(pathname)) return "";
  const verb = String(method || "GET").toUpperCase();
  if (verb === "GET" || verb === "HEAD" || verb === "OPTIONS") return CMS_READ_SCOPE;
  return CMS_WRITES.some((pattern) => pattern.test(pathname)) ? CMS_WRITE_SCOPE : CMS_READ_SCOPE;
}

/** @param {unknown} scopes @param {string} needed */
export function scopesAllowCms(scopes, needed) {
  const list = Array.isArray(scopes) ? scopes : [];
  return list.includes(needed) || (needed === CMS_READ_SCOPE && list.includes(CMS_WRITE_SCOPE));
}

export const CMS_WRITE_TOOLS = new Set(["apply_cms_fixes", "rollback_cms_fix", "set_redirect"]);
export const CMS_READ_TOOLS = new Set([
  "get_cms_fixes",
  "get_cms_fix_preview",
  "verify_cms_fix",
  "list_redirects",
  "get_redirect_preview"
]);

export const CMS_SCOPE_MESSAGES = {
  [CMS_WRITE_SCOPE]:
    "This API key can't change connected sites. Create a key with “Can change connected sites” (cms:write) under Developers for this.",
  [CMS_READ_SCOPE]:
    "This API key can't read connected sites. Create a key with cms:read or cms:write under Developers for this."
};
