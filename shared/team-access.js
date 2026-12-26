const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

const ID = "[^/]+";

/** @param {string} name @param {string} read @param {string} write @param {...RegExp} patterns */
const group = (name, read, write, ...patterns) => ({ name, read, write, patterns });

export const TEAM_ROUTE_GROUPS = [
  group(
    "session and personal settings",
    "member",
    "member",
    /^\/api\/beta\/(session|logout|login)$/,
    /^\/api\/team\/(workspaces?|invites)$/,
    /^\/api\/push(\/|$)/,
    /^\/api\/saved-views(\/|$)/,
    /^\/api\/tours(\/|$)/,
    /^\/api\/account\/email-(preferences|language)$/
  ),
  group(
    "public endpoints",
    "member",
    "member",
    /^\/api\/(health|health\/cron|health\/synthetic|status|deep-health|edge-check|waitlist|public-check|public-pricing|pricing-preview)$/,
    /^\/api\/(paywall\/variants|tools\/live|rum|client-errors|ops\/report|ops\/test-alert|crawler-hits)$/,
    /^\/api\/ui-translations(\/[^/]+)?$/,
    /^\/api\/access\/(request|track|verify|verify-code)$/,
    /^\/api\/support\/(answers|answers\/shown|messages)$/,
    new RegExp(`^/api/embed/${ID}/check$`),
    new RegExp(`^/api/brief-shares/${ID}(/(draft|drafts|score))?$`),
    new RegExp(`^/api/feeds/${ID}/${ID}$`),
    new RegExp(`^/api/hooks/deploy/${ID}$`)
  ),
  group(
    "owner settings",
    "owner",
    "owner",
    /^\/api\/account(\/|$)/,
    /^\/api\/passkeys(\/|$)/,
    /^\/api\/billing(\/|$)/,
    /^\/api\/developer(\/|$)/,
    /^\/api\/beta\/[a-z-]*checkout$/,
    /^\/api\/beta\/fix-request(\/check-payment)?$/,
    /^\/api\/shopify\/billing(\/|$)/,
    /^\/oauth\/authorize(\/|$)/,
    /^\/api\/sso(\/|$)/
  ),
  group("owner lead finder", "viewer", "owner", /^\/api\/social-leads(\/|$)/),
  group("own assignments", "viewer", "editor", /^\/api\/team\/my-fixes$/),
  group("teammates", "viewer", "admin", /^\/api\/team(\/|$)/),
  group("report domains", "viewer", "admin", /^\/api\/report-domains(\/|$)/),
  group(
    "connections",
    "viewer",
    "admin",
    /^\/api\/(google|github|microsoft-ads|openai-ads|bing-webmaster|callrail|trackers|shopify|webhooks)(\/|$)/,
    /^\/api\/(analytics-sources|channels|gohighlevel|review-sources|fix-connections|bigquery|post-publish)(\/|$)/,
    /^\/api\/outreach\/mailbox(\/|$)/,
    /^\/api\/review-requests\/sms$/,
    new RegExp(`^/api/connect/${ID}/callback$`),
    new RegExp(`^/api/reports/${ID}/clarity$`)
  ),
  group(
    "agency settings",
    "viewer",
    "admin",
    /^\/api\/agency\/(sender|widget)(\/|$)/,
    new RegExp(`^/api/agency/(clients/${ID}/)?portal-users(/|$)`),
    new RegExp(`^/api/agency/clients/${ID}/access$`),
    /^\/api\/(branding|widget)$/
  ),
  group("site removal", "viewer", "admin", /^\/api\/sites\/(?!(?:claim|claim-bulk|verify)$)[^/]+$/),
  group(
    "site and report work",
    "viewer",
    "editor",
    /^\/api\/reports(\/|$)/,
    /^\/api\/sites(\/|$)/,
    /^\/api\/audit(\/|$)/,
    /^\/api\/ai-visibility(\/|$)/,
    /^\/api\/large-crawls(\/|$)/,
    /^\/api\/search\/pages$/,
    /^\/api\/agency\/(clients|intake-links|intake|leads|proposals|prospects)(\/|$)/,
    /^\/api\/outreach\/(do-not-contact|templates)(\/|$)/,
    /^\/api\/(badges|report-shares)\/[^/]+$/,
    /^\/api\/extension\/(page|recheck|fixes\/[^/]+)$/,
    /^\/api\/wordpress\/dashboard$/
  ),
  group("pages and links outside the API", "viewer", "editor", /^\/(?!api\/|api$)/)
];

const LEVELS = { member: 0, viewer: 1, editor: 2, admin: 3, owner: 4 };
const ROLE_LEVELS = { viewer: 1, editor: 2, admin: 3 };

const DENIED = {
  viewer: "Only teammates in this workspace can open this.",
  editor: "Viewers can look but not change anything in this workspace.",
  admin: "Only the workspace owner or an admin can change teammates, connections, domains and agency settings.",
  owner: "Only the workspace owner can open billing, account, security and API key settings."
};

export const TEAM_ROLES = ["admin", "editor", "viewer"];

/** @param {string} path */
export function teamRouteGroup(path = "") {
  return TEAM_ROUTE_GROUPS.find((entry) => entry.patterns.some((pattern) => pattern.test(path))) || null;
}

/** @param {{ path?: string, method?: string, role?: string }} [request] */
export function teamAccessDecision({ path = "", method = "GET", role = "viewer" } = {}) {
  const verb = String(method || "GET").toUpperCase();
  const route = teamRouteGroup(path);
  const needed = route ? (READ_METHODS.has(verb) ? route.read : route.write) : "owner";
  if (
    (ROLE_LEVELS[/** @type {keyof typeof ROLE_LEVELS} */ (role)] ?? 0) >=
    LEVELS[/** @type {keyof typeof LEVELS} */ (needed)]
  )
    return { ok: true };
  if (role === "viewer" && !READ_METHODS.has(verb) && needed !== "owner") return { ok: false, error: DENIED.editor };
  return { ok: false, error: DENIED[/** @type {keyof typeof DENIED} */ (needed)] };
}

/** @param {unknown} [value] @returns {string} */
export function bareSiteHost(value = "") {
  const raw = String(value || "")
    .trim()
    .toLowerCase();
  if (!raw) return "";
  try {
    return new URL(raw.includes("://") ? raw : `https://${raw}`).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** @param {unknown} allowedHosts @param {unknown} host @returns {boolean} */
export function canSeeHost(allowedHosts, host) {
  if (!Array.isArray(allowedHosts) || !allowedHosts.length) return true;
  const bare = bareSiteHost(host);
  return Boolean(bare) && allowedHosts.includes(bare);
}

/** @param {unknown} allowedHosts @param {unknown} host @returns {boolean} */
export function canReachMember(allowedHosts, host) {
  const limited = Array.isArray(allowedHosts) && allowedHosts.length > 0;
  return bareSiteHost(host) ? canSeeHost(allowedHosts, host) : !limited;
}

/** @param {unknown} allowedHosts @param {string[]} [memberHosts] @returns {boolean} */
export function canManageMember(allowedHosts, memberHosts = []) {
  if (!Array.isArray(allowedHosts) || !allowedHosts.length) return true;
  return memberHosts.length > 0 && memberHosts.every((host) => allowedHosts.includes(host));
}

/** @param {string} [today] */
export function dueOnBounds(today = utcDay()) {
  const year = Number(today.slice(0, 4));
  return { min: `${year - 1}-01-01`, max: `${year + 10}-12-31` };
}

/** @param {unknown} value @param {{ today?: string, keep?: string }} [options] */
export function cleanDueOn(value, { today = utcDay(), keep = "" } = {}) {
  const raw = String(value ?? "").trim();
  if (!raw) return { ok: true, dueOn: "" };
  const date = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? new Date(`${raw}T00:00:00Z`) : null;
  if (!date || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== raw)
    return { ok: false, error: "Pick a real due date, like 2026-12-31." };
  const { min, max } = dueOnBounds(today);
  if (raw !== keep && (raw < min || raw > max))
    return { ok: false, error: `Pick a due date between ${min} and ${max}.` };
  return { ok: true, dueOn: raw };
}

/** @param {Date} [now] @param {number} [offsetDays] @returns {string} */
export function utcDay(now = new Date(), offsetDays = 0) {
  return new Date(now.getTime() + offsetDays * 86_400_000).toISOString().slice(0, 10);
}

/** @param {Date} [now] @param {string} [timeZone] @param {number} [offsetDays] @returns {string} */
export function zonedDay(now = new Date(), timeZone = "UTC", offsetDays = 0) {
  const at = new Date(now.getTime() + offsetDays * 86_400_000);
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: timeZone || "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(at);
  } catch {
    return utcDay(at);
  }
}

/** @param {string | null | undefined} dueOn @param {string} [today] @returns {string} */
export function dueState(dueOn, today = utcDay()) {
  if (!dueOn) return "";
  if (dueOn < today) return "overdue";
  if (dueOn === today) return "today";
  return dueOn === utcDay(new Date(`${today}T00:00:00Z`), 1) ? "tomorrow" : "later";
}

/** @template T
 * @param {T[]} [items]
 * @param {(item: T) => string | null | undefined} [pick]
 * @returns {T[]}
 */
export function sortByDueOn(items = [], pick = (item) => /** @type {any} */ (item).dueOn) {
  return [...items].sort((a, b) => {
    const left = pick(a) || "9999-99-99";
    const right = pick(b) || "9999-99-99";
    return left < right ? -1 : left > right ? 1 : 0;
  });
}
