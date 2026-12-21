const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

const ALWAYS = [
  /^\/api\/beta\/(session|logout)$/,
  /^\/api\/team\/(workspaces?|invites)$/,
  /^\/api\/push(\/|$)/,
  /^\/api\/saved-views(\/|$)/,
  /^\/api\/tours(\/|$)/,
  /^\/api\/account\/email-(preferences|language)$/
];

const OWNER_ONLY = [
  /^\/api\/account(\/|$)/,
  /^\/api\/passkeys(\/|$)/,
  /^\/api\/billing(\/|$)/,
  /^\/api\/developer(\/|$)/,
  /^\/api\/beta\/[a-z-]*checkout$/,
  /^\/api\/beta\/fix-request$/,
  /^\/api\/shopify\/billing(\/|$)/,
  /^\/oauth\/authorize(\/|$)/,
  /^\/api\/sso(\/|$)/
];

const ADMIN_WRITES = [
  /^\/api\/team(\/|$)/,
  /^\/api\/report-domains(\/|$)/,
  /^\/api\/(google|github|microsoft-ads|openai-ads|bing-webmaster|callrail|trackers|shopify|webhooks)(\/|$)/,
  /^\/api\/(analytics-sources|channels|gohighlevel|review-sources)(\/|$)/,
  /^\/api\/reports\/[^/]+\/clarity$/,
  /^\/api\/outreach\/mailbox(\/|$)/,
  /^\/api\/fix-connections(\/|$)/,
  /^\/api\/sites\/(?!(?:claim|claim-bulk|verify)$)[^/]+$/,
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

export function canSeeHost(allowedHosts, host) {
  if (!Array.isArray(allowedHosts) || !allowedHosts.length) return true;
  const bare = bareSiteHost(host);
  return Boolean(bare) && allowedHosts.includes(bare);
}

export function canReachMember(allowedHosts, host) {
  const limited = Array.isArray(allowedHosts) && allowedHosts.length > 0;
  return bareSiteHost(host) ? canSeeHost(allowedHosts, host) : !limited;
}

export function canManageMember(allowedHosts, memberHosts = []) {
  if (!Array.isArray(allowedHosts) || !allowedHosts.length) return true;
  return memberHosts.length > 0 && memberHosts.every((host) => allowedHosts.includes(host));
}

export function cleanDueOn(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return { ok: true, dueOn: "" };
  const date = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? new Date(`${raw}T00:00:00Z`) : null;
  if (!date || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== raw)
    return { ok: false, error: "Pick a real due date, like 2026-12-31." };
  return { ok: true, dueOn: raw };
}

export function utcDay(now = new Date(), offsetDays = 0) {
  return new Date(now.getTime() + offsetDays * 86_400_000).toISOString().slice(0, 10);
}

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

export function dueState(dueOn, today = utcDay()) {
  if (!dueOn) return "";
  if (dueOn < today) return "overdue";
  if (dueOn === today) return "today";
  return dueOn === utcDay(new Date(`${today}T00:00:00Z`), 1) ? "tomorrow" : "later";
}

export function sortByDueOn(items = [], pick = (item) => item.dueOn) {
  return [...items].sort((a, b) => {
    const left = pick(a) || "9999-99-99";
    const right = pick(b) || "9999-99-99";
    return left < right ? -1 : left > right ? 1 : 0;
  });
}
