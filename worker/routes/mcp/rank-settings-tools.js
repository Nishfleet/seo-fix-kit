import { READ_ONLY, auditId } from "./tool-kit.js";
import { apiContentInventory } from "../content-inventory.js";
import { apiRankDevices } from "../rank-devices.js";
import { apiRankImport } from "../rank-import.js";
import { apiRankKeywords } from "../rank-keywords.js";
import { z } from "zod";

/** @param {import("./tool-kit.js").McpServer} server @param {{ call: import("./tool-kit.js").ToolCall }} forward */
export function registerRankSettingsTools(server, { call }) {
  server.registerTool(
    "import_rank_history",
    {
      title: "Import rank history from another tool",
      annotations: {
        title: "Import rank history from another tool",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "Bring past Google positions into the audited site's rank history from another rank tracker's CSV export (Semrush Position Tracking, SE Ranking, AccuRanker, AgencyAnalytics, Wincher or any file with a Keyword column plus either Date and Position columns or one column per date). Rows are marked imported, never replace our own checks, and importing the same file twice adds nothing. Returns how many rows, keywords and dates were read and saved. Use it once when a user moves from another rank tracker. Needs an API key and a paid plan. Example: a Semrush Position Tracking export.",
      inputSchema: z.object({
        audit_id: auditId,
        csv: z.string().min(1).max(8_000_000).describe("The whole CSV export as text, header row first")
      })
    },
    ({ audit_id, csv }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/rank-history`, apiRankImport, { method: "POST", body: { csv } })
  );

  server.registerTool(
    "set_rank_devices",
    {
      title: "Track Google positions on desktop, mobile or both",
      annotations: {
        title: "Track Google positions on desktop, mobile or both",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "Choose which device the audited site's Google rank checks use from the next audit: desktop (default), mobile, or both. Both checks half as many keywords on each device, so the plan's checks per audit stay the same, and mobile positions get their own history. Mobile needs the DataForSEO results provider; mobileReady says whether it is on. Leave devices out to read the current setting. Use it when the user cares about phone rankings. Returns the setting and mobileReady. Needs an API key and a paid plan. Example: devices 'both'.",
      inputSchema: z.object({
        audit_id: auditId,
        devices: z.enum(["desktop", "mobile", "both"]).optional().describe("desktop, mobile or both; leave out to read")
      })
    },
    ({ audit_id, devices }) =>
      call(
        `/v1/audits/${encodeURIComponent(audit_id)}/rank-devices`,
        apiRankDevices,
        devices ? { method: "PUT", body: { devices } } : undefined
      )
  );

  server.registerTool(
    "get_content_inventory",
    {
      title: "Monthly content grades for the site's busiest pages",
      annotations: { title: "Monthly content grades for the site's busiest pages", ...READ_ONLY },
      description:
        "For the audited site: its busiest Search Console pages (25 on Pro, 100 on Agency Workspace), each matched to the search that brings it the most clicks and graded 0-100 once a month against the pages ranking for that search (strong 80+, close 60-79, behind under 60). Returns clicks, impressions, the grade, last month's grade and the change, plus a summary and the months available. Pages down 10 or more points also send the content.grade_dropped alert. No new data calls. Needs a linked Search Console property, an API key and Pro or Agency Workspace. Use it when the user asks which pages need a refresh or how content quality is trending. Example: month '2026-12'.",
      inputSchema: z.object({
        audit_id: auditId,
        month: z
          .string()
          .regex(/^\d{4}-\d{2}$/)
          .optional()
          .describe("YYYY-MM; leave out for the latest month")
      })
    },
    ({ audit_id, month }) =>
      call(
        `/v1/audits/${encodeURIComponent(audit_id)}/content-inventory${month ? `?month=${encodeURIComponent(month)}` : ""}`,
        apiContentInventory
      )
  );

  server.registerTool(
    "set_rank_engines",
    {
      title: "Track Bing and Yahoo positions too",
      annotations: {
        title: "Track Bing and Yahoo positions too",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "Choose extra search engines whose top-10 positions are checked for the audited site's tracked keywords, beside Google: bing, yahoo, both, or none (an empty list). Checks run on the queue after each audit, paid from the plan's monthly data allowance, and drops alert like Google drops. Results arrive within minutes and show in the next report under engines. Needs the DataForSEO results provider; enginesReady says whether it is on. Leave engines out to read the current setting. Also sets one city or ZIP code (place) whose local Google top 10 is checked the same way, so a local business sees where it ranks from its own town; an ambiguous place returns suggestions to pick from, and an empty string stops it. Also sets the site's search country (market), which rank checks, keyword volumes, research and briefs use instead of the one implied by the domain ending, so a UK business on a .com is tracked in UK Google. Use it when the user asks about Bing, Yahoo or Copilot rankings, rankings in a city or ZIP code, or tracking in another country. Needs an API key and a paid plan. Example: engines ['bing'], place 'Leeds'.",
      inputSchema: z.object({
        audit_id: auditId,
        engines: z
          .array(z.enum(["bing", "yahoo"]))
          .max(2)
          .optional()
          .describe("Engines besides Google; leave out to read"),
        place: z
          .string()
          .max(120)
          .optional()
          .describe("City or ZIP code for local Google checks, a full name from suggestions, or '' to stop"),
        market: z
          .string()
          .max(2)
          .optional()
          .describe(
            "Two-letter search country for rank checks, volumes, research and briefs, or '' for the domain's own"
          )
      })
    },
    ({ audit_id, engines, place, market }) =>
      call(
        `/v1/audits/${encodeURIComponent(audit_id)}/rank-devices`,
        apiRankDevices,
        engines || place !== undefined || market !== undefined
          ? {
              method: "PUT",
              body: {
                ...(engines ? { engines } : {}),
                ...(place !== undefined ? { place } : {}),
                ...(market !== undefined ? { market } : {})
              }
            }
          : undefined
      )
  );

  server.registerTool(
    "set_tracked_keywords",
    {
      title: "Add or remove tracked keywords",
      annotations: {
        title: "Add or remove tracked keywords",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "Edit the audited site's saved list of tracked keywords. Saved keywords are checked on every audit, scheduled ones included, before any Search Console picks, so target keywords you don't rank for yet are tracked too. Keywords pasted when starting an audit are saved automatically. The plan caps the list (cap); searchConsoleFill says how many slots are left for the site's top Search Console queries. Leave add and remove out to read the list. Needs an API key and a paid plan to add. Pass tags to put every added keyword in those groups. Use it when the user asks to track or stop tracking a keyword. Example: add ['crm for dentists'], tags ['dental'], remove ['old brand name'].",
      inputSchema: z.object({
        audit_id: auditId,
        add: z.array(z.string().min(1).max(120)).max(500).optional().describe("Keywords to start tracking"),
        remove: z.array(z.string().min(1).max(120)).max(500).optional().describe("Keywords to stop tracking"),
        tags: z.array(z.string().max(40)).max(5).optional().describe("Groups to put every added keyword in")
      })
    },
    ({ audit_id, add, remove, tags }) =>
      call(
        `/v1/audits/${encodeURIComponent(audit_id)}/rank-keywords`,
        apiRankKeywords,
        add?.length || remove?.length
          ? {
              method: "PUT",
              body: {
                add: (add || []).map((keyword) => (tags?.length ? { keyword, tags } : keyword)),
                remove: remove || []
              }
            }
          : undefined
      )
  );
}
