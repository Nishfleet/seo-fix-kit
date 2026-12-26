import { READ_ONLY, READ_ONLY_WEB } from "./tool-kit.js";
import {
  apiDeleteAiSearchPerformance,
  apiGetAiSearchPerformance,
  apiPostAiSearchPerformance
} from "../ai-search-performance.js";
import { apiGetAgentDesk } from "../agent-desk.js";
import { apiGetAiCrawlers, apiGetAiReferrals } from "../ai-traffic-api.js";
import { apiGetClarity } from "../clarity.js";
import { z } from "zod";

/** @param {import("./tool-kit.js").McpServer} server @param {import("./tool-kit.js").ToolCall} call */
export function registerAiTrafficTools(server, call) {
  const site = z.string().describe("The site's domain, like example.com");
  const aiSearchPath = (/** @type {string} */ host) => `/v1/sites/${encodeURIComponent(host)}/ai-search-performance`;
  server.registerTool(
    "gsc_ai_performance",
    {
      title: "Stored AI search impressions and citations",
      annotations: { title: "Stored AI search impressions and citations", ...READ_ONLY },
      description:
        "The site's AI search history: Search Console's generative AI numbers (impressions in AI Overviews and AI Mode by day, pulled from the connected Search Console every day, plus top pages, countries and devices from the latest import) and Bing AI Performance (citations by day, top grounding queries and pages). Kept past Google's 16-month and Bing's own limits, with monthly totals. Daily rows carry estimated: true when they were spread from a weekly or monthly export, and partial: true when they hold only some hours from a 24-hour export; AI share of search leaves part-days out. Use it when the user asks how often Google's or Bing's AI answers showed or cited the site, for example “how did AI Overview impressions change this year?”. Google's days come from the connected Search Console automatically, or from an import when the site has no Google connection; Bing's come only from an imported export, because Bing's API has no AI data. Needs an API key and a paid plan.",
      inputSchema: z.object({ site })
    },
    ({ site: host }) => call(aiSearchPath(host), apiGetAiSearchPerformance)
  );
  server.registerTool(
    "import_ai_performance",
    {
      title: "Import an AI search report export",
      annotations: {
        title: "Import an AI search report export",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "Save a Search Console generative AI report export (source google) or a Bing Webmaster Tools AI Performance export (source bing) into the site's AI search history. Pass CSV text as csv, or an Excel file or zip of CSVs as base64. An exact daily import replaces the same days. Weekly, monthly and 24-hour exports are spread or summed into days marked estimated, and an estimate never replaces exact numbers. A newer weekly or monthly total replaces a stored one whose week edges differ. To undo a wrong import, use clear_ai_performance. Use it when the user hands you one of these exports, for example a Chart.csv from Search Console's Generative AI report. Returns what was read and how many days were saved. Needs an API key and a paid plan.",
      inputSchema: z.object({
        site,
        source: z
          .enum(["google", "bing"])
          .describe("google for Search Console's generative AI report, bing for Bing AI Performance"),
        csv: z.string().max(5_000_000).optional().describe("The export as CSV text"),
        base64: z.string().max(7_000_000).optional().describe("An .xlsx or .zip export, base64-encoded")
      })
    },
    ({ site: host, source, csv, base64 }) =>
      call(`${aiSearchPath(host)}?source=${source}`, apiPostAiSearchPerformance, {
        method: "POST",
        body: base64 ? { base64 } : { csv: csv || "" }
      })
  );
  server.registerTool(
    "clear_ai_performance",
    {
      title: "Clear imported AI search data",
      annotations: {
        title: "Clear imported AI search data",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "Remove imported AI search history so a wrong or misread export can be undone before importing the right one. Give source to clear only Search Console (google) or Bing (bing), and from and to (YYYY-MM-DD) to clear a range: weekly or monthly totals that touch the range go with the days they were spread over, while exact days outside the range stay. With no range the site's whole AI history for that source is removed. Ask the user before calling it. Returns how many days and period totals were removed. Needs an API key and a paid plan.",
      inputSchema: z.object({
        site,
        source: z.enum(["google", "bing"]).optional().describe("Leave out to clear both"),
        from: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .describe("First day to clear, YYYY-MM-DD"),
        to: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .describe("Last day to clear, YYYY-MM-DD")
      })
    },
    ({ site: host, source, from, to }) => {
      const query = new URLSearchParams(
        /** @type {[string, string][]} */ (Object.entries({ source, from, to }).filter(([, value]) => value))
      ).toString();
      return call(`${aiSearchPath(host)}${query ? `?${query}` : ""}`, apiDeleteAiSearchPerformance, {
        method: "DELETE"
      });
    }
  );
  server.registerTool(
    "get_ai_crawlers",
    {
      title: "AI crawler visits to a site",
      annotations: { title: "AI crawler visits to a site", ...READ_ONLY },
      description:
        "What the site's crawler beacon saw in the last 30 days: hits from AI crawlers (GPTBot, OAI-SearchBot, ChatGPT-User, ClaudeBot, PerplexityBot and others) next to Googlebot and Bingbot, the pages AI crawlers read most, their errors, crawlers that went silent, pages crawled but never cited, and crawlToVisit: for each AI engine, how many crawls it took per visit it sent back (from the site's real-visitor script), with a weekly trend, and policy: per AI bot whether to allow, watch, charge (Cloudflare pay per crawl) or block training, with why, the robots.txt lines and a Content-Signal line to paste. Returns connected false with setup steps when no beacon is installed. Needs an API key and a paid plan. Use it when the user asks which AI bots read their site and what to allow or block. Example: 'is GPTBot crawling my site?'.",
      inputSchema: z.object({ site })
    },
    ({ site: host }) => call(`/v1/sites/${encodeURIComponent(host)}/ai-crawlers`, apiGetAiCrawlers)
  );
  server.registerTool(
    "get_agent_desk",
    {
      title: "Questions AI agents asked the site",
      annotations: { title: "Questions AI agents asked the site", ...READ_ONLY },
      description:
        "What AI agents asked the site's hosted agent desk in the last 30 days: total questions, how many its pages answered, questions per agent (ChatGPT, Claude, Perplexity, Gemini and others), the most asked questions, and the questions no page answers, which are the content gaps agents hit. Also returns the desk's endpoints and proxy snippets. Use it when the user asks what agents want to know about them or what to write next. Returns enabled false with how to turn it on when the desk is off. Pro and Agency Workspace only. Example: site 'example.com'.",
      inputSchema: z.object({ site })
    },
    ({ site: host }) => call(`/v1/sites/${encodeURIComponent(host)}/agent-desk`, apiGetAgentDesk)
  );
  server.registerTool(
    "get_ai_referrals",
    {
      title: "AI referral visits from GA4",
      annotations: { title: "AI referral visits from GA4", ...READ_ONLY_WEB },
      description:
        "A GA4 report of visits sent by AI assistants (ChatGPT, Perplexity, Gemini, Copilot, Claude, DeepSeek, Meta AI, You.com) to the site: sessions and key events by assistant and landing page, key events per session for AI visitors against organic search, pages that get Google organic visits but no AI visits, and crawls per AI visit when a crawler beacon is installed. Reads the user's own connected Google Analytics (read-only); needs a paid plan. If Analytics isn't connected it returns connect_url for the user. Example: 'how many visits did ChatGPT send me this month?'.",
      inputSchema: z.object({
        site,
        period: z.enum(["7d", "28d", "90d"]).optional().describe("How far back to look; 28d when left out")
      })
    },
    ({ site: host, period }) =>
      call(`/v1/sites/${encodeURIComponent(host)}/ai-referrals${period ? `?period=${period}` : ""}`, apiGetAiReferrals)
  );
  server.registerTool(
    "get_clarity_insights",
    {
      title: "Microsoft Clarity visits and UX problems",
      annotations: { title: "Microsoft Clarity visits and UX problems", ...READ_ONLY },
      description:
        "Reads the daily Microsoft Clarity snapshots we import for the site from the owner's own Clarity project: sessions, sessions Clarity tags as AI referrals (ChatGPT, Copilot, Perplexity, Gemini, Claude and other AI platforms) by engine and day, and pages where visitors hit rage clicks, dead clicks, quick backs, script errors, error clicks or excessive scrolling, each with the share of sessions affected, a severity and what to fix. Clarity is its own source: its AI sessions are not added to GA4 or real-visitor counts. Use it when the user asks which pages frustrate visitors, why a page loses people, or how many AI-referred visits Clarity saw. Returns connected false with setup steps when Clarity isn't connected. Reads stored data only, so it never uses the site's 10 daily Clarity exports. Example: site 'example.com', days 28.",
      inputSchema: z.object({
        site,
        days: z
          .number()
          .int()
          .min(1)
          .max(90)
          .optional()
          .describe("Days of snapshots to read, 1 to 90; 28 when left out")
      })
    },
    ({ site: host, days }) =>
      call(`/v1/sites/${encodeURIComponent(host)}/clarity${days ? `?days=${days}` : ""}`, apiGetClarity)
  );
}
