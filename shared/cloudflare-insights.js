export const CLOUDFLARE_INSIGHTS_START = "2027-01-15";
const SHOW_UNTIL = "2027-03-31";

const header = (headers, name) =>
  String(Object.entries(headers || {}).find(([key]) => key.toLowerCase() === name)?.[1] || "");

/** @param {Record<string, string>} headers */
export function servedByCloudflare(headers = {}) {
  return /^cloudflare\b/i.test(header(headers, "server")) || Boolean(header(headers, "cf-ray"));
}

/** @param {{ homeHeaders?: Record<string, string>, homeUrl?: string, now?: Date }} input */
export function cloudflareInsightsNotice({ homeHeaders = {}, homeUrl = "", now = new Date() } = {}) {
  if (!servedByCloudflare(homeHeaders)) return null;
  const today = now.toISOString().slice(0, 10);
  if (today > SHOW_UNTIL) return null;
  const before = today < CLOUDFLARE_INSIGHTS_START;
  return {
    issueId: "cloudflare-page-insights",
    title: before
      ? "Cloudflare starts sharing page insights with AI services on 15 January 2027"
      : "Cloudflare shares page insights with AI services unless you turned it off",
    affectedPages: homeUrl ? [{ url: homeUrl, label: "home" }] : [],
    proof: `Your homepage is served through Cloudflare (its response carries Cloudflare's ${header(homeHeaders, "cf-ray") ? "cf-ray" : "server"} header).`,
    why: `Cloudflare's "Share site and page insights" setting is on by default for existing sites from 15 January 2027, on every plan. It tells search and AI services about your site and its pages. Cloudflare says it doesn't share page content or visitor data, and it doesn't change crawler access, firewall rules or robots.txt. Insights already shared aren't taken back if you turn it off later.`,
    fix: `Decide${before ? " before 15 January" : ""}. To opt out, open the Cloudflare dashboard for this site, go to Agent Readiness, then Overview, and turn off "Share site and page insights". Leave it on if you want AI services to learn about your pages sooner.`,
    acceptance: "The setting is the way you want it in Cloudflare. This notice doesn't change your score.",
    estimatedEffort: "5 min",
    workType: "config",
    advisory: true
  };
}
