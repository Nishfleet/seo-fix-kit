export const CLOUDFLARE_INSIGHTS_START = "2027-01-15";
const SHOW_UNTIL = "2027-03-31";

/** @param {Record<string, string>} headers
 * @param {string} name */
const header = (headers, name) =>
  String(Object.entries(headers || {}).find(([key]) => key.toLowerCase() === name)?.[1] || "");

/** @param {Record<string, string>} headers */
export function servedByCloudflare(headers = {}) {
  return /^cloudflare\b/i.test(header(headers, "server")) || Boolean(header(headers, "cf-ray"));
}

/** @param {{ onCloudflare?: boolean, homeUrl?: string, now?: Date }} input */
export function cloudflareInsightsNotice({ onCloudflare = false, homeUrl = "", now = new Date() } = {}) {
  if (!onCloudflare) return null;
  const today = now.toISOString().slice(0, 10);
  if (today > SHOW_UNTIL) return null;
  const before = today < CLOUDFLARE_INSIGHTS_START;
  return {
    issueId: "cloudflare-page-insights",
    title: before
      ? "Cloudflare starts sharing page insights with AI services on 15 January 2027"
      : "Cloudflare shares page insights with AI services unless you turn it off",
    affectedPages: homeUrl ? [{ url: homeUrl, label: "home" }] : [],
    proof: "Your homepage is served through Cloudflare: its response carries Cloudflare's server or cf-ray header.",
    why: `Cloudflare's "Share site and page insights" setting is on by default for every site and plan. For sites added before 8 December 2026, sharing starts on 15 January 2027. It tells search and AI services that follow Cloudflare's responsible AI bot principles about your public pages: their addresses, whether they load and their type, whether content changed, interest by country in totals, and whether Cloudflare's security systems flagged the domain. Cloudflare says it doesn't share page text, images, files or anything about individual visitors, and switching it off doesn't block crawlers or change your firewall, bot or AI Crawl Control rules. Sharing may help AI services find your pages sooner, so it's your call.`,
    fix: `Decide${before ? " before 15 January: if you turn it off by then, Cloudflare says nothing is shared" : ""}. The switch is in the Cloudflare dashboard for this domain, under Agent Readiness, then Overview. It's one switch for every recipient, and you can change it at any time.`,
    acceptance: "The setting is the way you want it in Cloudflare. This notice doesn't change your score.",
    estimatedEffort: "5 min",
    workType: "config",
    docsUrl: "https://blog.cloudflare.com/ai-discovery/",
    advisory: true
  };
}
