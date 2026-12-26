import {
  GSC_DIMENSIONS,
  GSC_FILTER_DIMENSIONS,
  GSC_FILTER_LIST_DIMENSIONS,
  GSC_MAX_INSPECT,
  GSC_MAX_ROWS,
  GSC_PERIODS,
  GSC_QUERY_PERIODS,
  GSC_SCOPES,
  GSC_SEARCH_TYPES,
  apiGscInspect,
  apiGscIntent,
  apiGscOpportunities,
  apiGscProperties,
  apiGscQuery,
  apiGscSitemaps,
  apiGscSubmitSitemap
} from "../search-console-api.js";
import { PAID_NOTE, READ_ONLY, READ_ONLY_WEB, WRITE_WEB, siteParam } from "./tool-kit.js";
import { apiCreateProject, apiGetUsage, apiListProjects } from "../developer-api.js";
import { apiGetSiteNotes, apiPostSiteNote, apiRemoveSiteNote } from "../site-notes.js";
import { apiGetSiteSettings, apiUpdateSiteSettings } from "../site-settings.js";
import { apiRemoveSite, apiVerifySite } from "../access.js";
import { sitemapScopeReady } from "../../lib/google.js";
import { z } from "zod";

/** @param {import("./tool-kit.js").McpServer} server @param {import("./tool-kit.js").ToolCall} call @param {Partial<Env>} [env] */
export function registerSearchConsoleTools(server, call, env = {}) {
  server.registerTool(
    "gsc_list_properties",
    {
      title: "List Search Console properties",
      annotations: { title: "List Search Console properties", ...READ_ONLY_WEB },
      description: `List the Search Console properties in the user's connected Google account, with the property names the other Search Console tools take. Use it first, to find the property for the other gsc_ tools. Verified Instagram, TikTok, X and YouTube accounts come back with kind platform. Example: 'which Search Console sites can you see?'.${PAID_NOTE}`,
      inputSchema: z.object({})
    },
    () => call("/v1/search-console/properties", apiGscProperties)
  );

  server.registerTool(
    "gsc_opportunities",
    {
      title: "Find Search Console opportunities",
      annotations: { title: "Find Search Console opportunities", ...READ_ONLY_WEB },
      description: `One call for the whole Search Console playbook on a property: striking-distance pages (position 5-20), CTR leaks below position floors, breakout and AI fan-out queries, comparison and alternatives searches, unanswered question searches, cannibalization (90 days), pages that lost all impressions, unindexed pages from URL Inspection, and sitemap errors. Use it when the user asks for quick wins from Search Console.${PAID_NOTE}`,
      inputSchema: z.object({ site: siteParam })
    },
    ({ site }) =>
      call(`/v1/search-console/opportunities?${new URLSearchParams(site ? { site } : {})}`, apiGscOpportunities)
  );

  server.registerTool(
    "gsc_comparison_queries",
    {
      title: "Find comparison and alternatives searches",
      annotations: { title: "Find comparison and alternatives searches", ...READ_ONLY_WEB },
      description: `Buyer-intent searches your site already shows for (vs, versus, compare, alternatives, competitors, instead of, better than, switch from), sorted by impressions, kept when at position 4-20 or many impressions with few clicks. Each says whether to update the ranking page or create a dedicated comparison page (action, suggestedPath).${PAID_NOTE}`,
      inputSchema: z.object({
        site: siteParam,
        period: z
          .enum(Object.keys(GSC_PERIODS))
          .optional()
          .describe("Date range, 7d, 28d, 90d, 12m or 16m; defaults to 28d")
      })
    },
    ({ site, period }) =>
      call(
        `/v1/search-console/intent?${new URLSearchParams({ kind: "comparison", ...(site ? { site } : {}), ...(period ? { period } : {}) })}`,
        apiGscIntent
      )
  );

  server.registerTool(
    "gsc_question_queries",
    {
      title: "Find unanswered question searches",
      annotations: { title: "Find unanswered question searches", ...READ_ONLY_WEB },
      description: `Question searches (who, what, when, where, why, how, which, can, does, is...) your pages appear for with high impressions and few clicks, with the ranking page and a ready heading to add as an H2 or FAQ with a direct answer. Use it when the user wants questions to answer in content or FAQs.${PAID_NOTE}`,
      inputSchema: z.object({
        site: siteParam,
        period: z
          .enum(Object.keys(GSC_PERIODS))
          .optional()
          .describe("Date range, 7d, 28d, 90d, 12m or 16m; defaults to 28d")
      })
    },
    ({ site, period }) =>
      call(
        `/v1/search-console/intent?${new URLSearchParams({ kind: "question", ...(site ? { site } : {}), ...(period ? { period } : {}) })}`,
        apiGscIntent
      )
  );

  server.registerTool(
    "gsc_query",
    {
      title: "Query Search Console",
      annotations: { title: "Query Search Console", ...READ_ONLY_WEB },
      description: `Search Analytics rows (clicks, impressions, ctr, position) for any dimensions and date range, up to ${GSC_MAX_ROWS} rows per call; when next_offset comes back, call again with offset to get the rest. Use it when the user asks a custom Search Console question that the other gsc_ tools don't cover.${PAID_NOTE}`,
      inputSchema: z.object({
        site: siteParam,
        period: z
          .enum(GSC_QUERY_PERIODS)
          .optional()
          .describe(
            "Last 24h (hourly data, adds an hour dimension), 7d, 28d (default), 90d, 12m or 16m, ending at Google's latest data"
          ),
        startDate: z.string().optional().describe("YYYY-MM-DD; use with endDate instead of period"),
        endDate: z.string().optional().describe("Last day, YYYY-MM-DD; use with startDate"),
        dimensions: z
          .array(z.enum(GSC_DIMENSIONS))
          .max(4)
          .optional()
          .describe('Default ["query"]. Like ["query","page"]'),
        filters: z
          .array(
            z.object({
              dimension: z.enum(GSC_FILTER_DIMENSIONS),
              operator: z
                .enum(["contains", "equals", "notContains", "notEquals", "includingRegex", "excludingRegex"])
                .optional(),
              expression: z.string()
            })
          )
          .max(10)
          .optional()
          .describe(
            'Like [{"dimension":"page","operator":"contains","expression":"/blog/"}]. Brand split: {"dimension":"brandedClassification","expression":"NON_BRANDED"} (equals only, not with a query filter)'
          ),
        filterLists: z
          .array(
            z.object({
              dimension: z.enum(GSC_FILTER_LIST_DIMENSIONS),
              expressions: z.array(z.string()).min(1).max(100)
            })
          )
          .max(GSC_FILTER_LIST_DIMENSIONS.length)
          .optional()
          .describe(
            'Match any of several values: [{"dimension":"country","expressions":["deu","aut"]},{"dimension":"device","expressions":["MOBILE","TABLET"]}]'
          ),
        searchType: z
          .enum(GSC_SEARCH_TYPES)
          .optional()
          .describe("webMultimodal is Google Lens, Circle to Search and image uploads; it has no query text"),
        scope: z
          .enum(GSC_SCOPES)
          .optional()
          .describe(
            "generativeAi: only clicks and impressions in Google's AI Overviews and AI Mode (together), from 18 May 2026. No query dimension or position; searchType web, webMultimodal or discover. Default overall"
          ),
        limit: z.number().int().min(1).max(GSC_MAX_ROWS).optional().describe("Rows, default 500"),
        offset: z.number().int().min(0).optional().describe("Row to start from; pass next_offset from the last call")
      })
    },
    (input) => call("/v1/search-console/query", apiGscQuery, { method: "POST", body: input })
  );

  server.registerTool(
    "gsc_inspect_url",
    {
      title: "Inspect URLs in Search Console",
      annotations: { title: "Inspect URLs in Search Console", ...READ_ONLY_WEB },
      description: `Google's URL Inspection for up to ${GSC_MAX_INSPECT} URLs: indexed or not and why, coverage state, robots.txt, user vs Google canonical, last crawl, sitemaps and rich result issues. Use it when the user asks whether a page is indexed or why not.${PAID_NOTE}`,
      inputSchema: z.object({
        site: siteParam,
        urls: z
          .array(z.string())
          .min(1)
          .max(GSC_MAX_INSPECT)
          .describe("Full URLs on the property, like https://example.com/pricing")
      })
    },
    (input) => call("/v1/search-console/inspect", apiGscInspect, { method: "POST", body: input })
  );

  server.registerTool(
    "gsc_list_sitemaps",
    {
      title: "List Search Console sitemaps",
      annotations: { title: "List Search Console sitemaps", ...READ_ONLY_WEB },
      description: `Submitted sitemaps with submitted and indexed counts, warnings, errors and last download. Use it when the user asks whether their sitemap was read or has errors.${PAID_NOTE}`,
      inputSchema: z.object({ site: siteParam })
    },
    ({ site }) => call(`/v1/search-console/sitemaps?${new URLSearchParams(site ? { site } : {})}`, apiGscSitemaps)
  );

  server.registerTool(
    "gsc_submit_sitemap",
    {
      title: "Submit a sitemap to Google",
      annotations: { title: "Submit a sitemap to Google", ...WRITE_WEB },
      description: sitemapScopeReady(env)
        ? "Submit a sitemap URL of the property to Google Search Console. Needs the optional sitemap permission on the user's Google connection; without it the error says how to add it. Use it after a new or moved sitemap goes live. Returns whether Google accepted the submission. Needs a Fix Pack, Pro or Agency Workspace."
        : "Not switched on for this service yet: every call returns the GOOGLE_SITEMAP_SCOPE error, so use it only to confirm that. Ask the user to submit the sitemap in Search Console, or use bing_submit_sitemap for Bing.",
      inputSchema: z.object({
        site: siteParam,
        sitemap: z.string().describe("Sitemap URL on the property, like https://example.com/sitemap.xml")
      })
    },
    (input) => call("/v1/search-console/sitemaps", apiGscSubmitSitemap, { method: "POST", body: input })
  );

  const noteSite = z.string().describe("The site's domain, like example.com");
  const notesPath = (/** @type {string} */ site) => `/v1/sites/${encodeURIComponent(site)}/notes`;

  const settingsPath = (/** @type {string} */ site) => `/v1/sites/${encodeURIComponent(site)}/settings`;

  server.registerTool(
    "list_sites",
    {
      title: "List your sites",
      annotations: { title: "List your sites", ...READ_ONLY },
      description:
        "Every site on the account with its verification status (pending or verified), how it was verified and, for pending sites, the DNS record, meta tag or file that verifies it. Use it first to find a site's domain for the other site tools. Returns one row per site. Example: call with no inputs.",
      inputSchema: z.object({})
    },
    () => call("/v1/projects", apiListProjects)
  );

  server.registerTool(
    "add_site",
    {
      title: "Add a site to the account",
      annotations: {
        title: "Add a site to the account",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "Adds a site to the account (within the plan's site limit) and returns its id and how to verify it: a DNS TXT record, a meta tag or a file. Give the owner those instructions, or add the meta tag or file yourself when you work in the site's code, then call verify_site. Adding a site that is already there returns it unchanged. Returns the site. Example: host 'example.com'.",
      inputSchema: z.object({ host: z.string().max(500).describe("The site's domain or URL, like example.com") })
    },
    ({ host }) => call("/v1/projects", apiCreateProject, { method: "POST", body: { host } })
  );

  server.registerTool(
    "verify_site",
    {
      title: "Check a site's verification now",
      annotations: {
        title: "Check a site's verification now",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      },
      description:
        "Looks for the site's DNS record, meta tag and file right now. Returns verified true and the site once one is found, or verified false with what is still missing. Audits, weekly checks and Search Console tools need a verified site. Use it after add_site and after the record or tag is live. Example: site_id from add_site or list_sites.",
      inputSchema: z.object({ site_id: z.string().uuid().describe("The site id from add_site or list_sites") })
    },
    ({ site_id }) =>
      call(`/v1/projects/${encodeURIComponent(site_id)}/verify`, apiVerifySite, { method: "POST", body: {} })
  );

  server.registerTool(
    "remove_site",
    {
      title: "Remove a site from the account",
      annotations: {
        title: "Remove a site from the account",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "Removes a site from the account, the same as Remove in the app: its weekly checks, rank checks, AI visibility runs and other scheduled work stop at once and its place in the plan's site limit is freed. Kept reports stay readable. Confirm with the owner first by naming the domain, and pass confirm_host set to that domain. Returns the host and how much scheduled work stopped. Example: site_id from list_sites.",
      inputSchema: z.object({
        site_id: z.string().uuid().describe("The site id from list_sites"),
        confirm_host: z.string().max(500).describe("The site's domain, as the owner confirmed it, like example.com")
      })
    },
    ({ site_id, confirm_host }) =>
      call(
        `/v1/projects/${encodeURIComponent(site_id)}?confirm_host=${encodeURIComponent(confirm_host)}`,
        apiRemoveSite,
        { method: "DELETE" }
      )
  );

  server.registerTool(
    "get_usage",
    {
      title: "API usage and data allowance",
      annotations: { title: "API usage and data allowance", ...READ_ONLY },
      description:
        "How many API units this key used this month, its monthly cap and what is left, and how much of the plan's monthly data allowance for paid lookups (keywords, backlinks, AI answers) is spent, in US dollars, with data_allowance.by_feature listing what used it this month (AI answers, rank checks, research, competitor ads, AI drafts and so on). Use it before a long batch of paid lookups, or when a tool says a limit was reached. Returns key and data_allowance. Example: call with no inputs.",
      inputSchema: z.object({})
    },
    () => call("/v1/usage", apiGetUsage)
  );

  server.registerTool(
    "get_site_settings",
    {
      title: "Get a site's settings",
      annotations: { title: "Get a site's settings", ...READ_ONLY },
      description:
        "One site's settings and live state: verification, the weekly check (on or off, every 7, 14 or 30 days, pages per crawl, next and last run), uptime status and when it went down, domain and certificate expiry, custom page segments, and how many weekly checks the plan has left. Use it before update_site_settings. Returns the settings object. Example: site 'example.com'.",
      inputSchema: z.object({ site: noteSite })
    },
    ({ site }) => call(settingsPath(site), apiGetSiteSettings)
  );

  server.registerTool(
    "update_site_settings",
    {
      title: "Change a site's settings",
      annotations: {
        title: "Change a site's settings",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "Turn a site's weekly check (and its uptime checks) on or off, change how often it runs and how many pages it crawls, or replace its page segments. Send only what changes. An empty segments list goes back to automatic segments. Returns the same settings as get_site_settings. Use it when the user asks to change how a site is checked, like its weekly check.",
      inputSchema: z.object({
        site: noteSite,
        weekly_check: z
          .object({
            enabled: z
              .boolean()
              .optional()
              .describe("true turns weekly checks and uptime checks on, false pauses them"),
            interval_days: z
              .union([z.literal(7), z.literal(14), z.literal(30)])
              .optional()
              .describe("Days between checks"),
            max_pages: z.number().int().min(1).optional().describe("Pages to crawl each run, capped by the plan")
          })
          .optional()
          .describe("Weekly check settings; send only the fields that change"),
        segments: z
          .array(z.object({ name: z.string().max(40), pattern: z.string().max(200) }))
          .max(20)
          .optional()
          .describe('Named URL patterns such as { name: "Blog", pattern: "/blog/" }; * matches anything')
      })
    },
    ({ site, weekly_check, segments }) =>
      call(settingsPath(site), apiUpdateSiteSettings, {
        method: "PATCH",
        body: { ...(weekly_check ? { weekly_check } : {}), ...(segments ? { segments } : {}) }
      })
  );

  server.registerTool(
    "list_site_notes",
    {
      title: "List chart notes for a site",
      annotations: { title: "List chart notes for a site", ...READ_ONLY },
      description:
        "Dated notes that explain traffic and score changes on a site: Google core, spam and helpful content updates with their official source, audits run, fixes applied in the CMS, fix pull requests, delivered Fix Packs and the owner's own notes. Optional from/to (YYYY-MM-DD) limit the dates. Use it when the user asks why traffic or the score changed on a date. Returns notes newest first. Example: from '2026-11-01'.",
      inputSchema: z.object({
        site: noteSite,
        from: z.string().optional().describe("First day, YYYY-MM-DD"),
        to: z.string().optional().describe("Last day, YYYY-MM-DD")
      })
    },
    ({ site, from, to }) =>
      call(
        `${notesPath(site)}?${new URLSearchParams({ ...(from ? { from } : {}), ...(to ? { to } : {}) })}`,
        apiGetSiteNotes
      )
  );

  server.registerTool(
    "add_site_note",
    {
      title: "Add a chart note",
      annotations: {
        title: "Add a chart note",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false
      },
      description:
        'Add a dated note to a site\'s trend charts, like "Launched the new homepage" or "Moved to a new CMS". Shows as a marker on the Search Console and score charts. Use it when the user wants a dated note on the site\'s history, like a launch or a redesign.',
      inputSchema: z.object({
        site: noteSite,
        day: z.string().describe("The date it happened, YYYY-MM-DD"),
        text: z.string().max(200).describe("What happened, in a short sentence")
      })
    },
    ({ site, day, text }) => call(notesPath(site), apiPostSiteNote, { method: "POST", body: { day, text } })
  );

  server.registerTool(
    "delete_site_note",
    {
      title: "Delete a chart note",
      annotations: {
        title: "Delete a chart note",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "Delete one of the owner's own notes by the id list_site_notes returned. Google updates and events can't be deleted. Use it only when the user asks to remove their own note. Returns ok. Example: note_id from list_site_notes.",
      inputSchema: z.object({ site: noteSite, note_id: z.string().describe("The note's id") })
    },
    ({ site, note_id }) =>
      call(`${notesPath(site)}/${encodeURIComponent(note_id)}`, apiRemoveSiteNote, { method: "DELETE" })
  );
}
