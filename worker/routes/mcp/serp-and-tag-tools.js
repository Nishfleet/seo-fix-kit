import { READ_ONLY, auditId } from "./tool-kit.js";
import { apiGetSerpInsights, apiGetTagRules, apiSaveSerpSettings } from "../serp-insights.js";
import { z } from "zod";

/** @param {import("./tool-kit.js").McpServer} server @param {{ call: import("./tool-kit.js").ToolCall }} forward */
export function registerSerpAndTagTools(server, { call }) {
  server.registerTool(
    "serp_insights",
    {
      title: "Google results insights",
      annotations: { title: "Google results insights", ...READ_ONLY },
      description:
        "What the saved Google results pages for an audit's tracked keywords show, with no new data calls: result features per keyword (AI Overview and where it sits, featured snippet owner, People also ask, videos, local pack, shopping) and whether the site shows above the fold; People also ask questions the ranking page does not answer; keywords where the wrong page ranks or Google switches pages; where the rank check and the connected Search Console average disagree by 3+ places or on the page; click-weighted share of voice against named competitors and its weekly trend; competitors found in the results; keyword groups with totals, and each group's weekly history (average position, top 3, top 10 and share of voice over the last 12 weeks, in tagHistory); topic clusters (keywords sharing 3+ result URLs with the cluster's top keyword); rank drops past the alert threshold; and a daily turbulence index for the market across all tracked results. Needs an API key and a paid plan; without one it returns counts only. Use it when the user asks why rankings moved or which search features to win. Example: 'which People Also Ask questions am I missing?'.",
      inputSchema: z.object({ audit_id: auditId })
    },
    ({ audit_id }) => call(`/v1/audits/${encodeURIComponent(audit_id)}/serp-insights`, apiGetSerpInsights)
  );

  server.registerTool(
    "serp_settings",
    {
      title: "Group keywords or set rank alerts",
      annotations: {
        title: "Group keywords or set rank alerts",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "For the audited site: set the groups (tags) of one tracked keyword, replacing its old ones (pass keyword and tags, empty tags to clear), and/or set the site's rank alerts: how many positions a keyword may fall (or rise) before an alert (drop_by, 1-50, default 3), whether rises alert (notify_gains, rank.improved), which top-N positions alert when a keyword enters or leaves them (bands, default [3, 10]; entering sends rank.improved, leaving sends rank.dropped), and whether a switch of the ranking page alerts (notify_page_changes, rank.page_changed). Alerts go to the owner's email, webhooks and Slack, Teams or Discord. Use it when the user wants to group keywords or change when rank changes alert them. Returns the updated serp_insights. Needs an API key and a paid plan. Example: keyword 'crm for dentists', tags ['dental'], drop_by 5.",
      inputSchema: z.object({
        audit_id: auditId,
        keyword: z.string().max(200).optional().describe("A tracked keyword whose groups to replace"),
        tags: z.array(z.string().max(40)).max(5).optional().describe("Group names for that keyword; empty clears them"),
        drop_by: z.number().int().min(1).max(50).optional().describe("Places a keyword may fall before an alert, 1-50"),
        notify_gains: z.boolean().optional().describe("Alert when a keyword rises by drop_by places or more"),
        bands: z
          .array(z.number().int().min(1).max(100))
          .max(4)
          .optional()
          .describe("Top-N positions that alert on entering or leaving, like [3, 10]; empty turns them off"),
        notify_page_changes: z
          .boolean()
          .optional()
          .describe("Alert when a different page of the site ranks for a keyword")
      })
    },
    ({ audit_id, keyword, tags, drop_by, notify_gains, bands, notify_page_changes }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/serp-insights`, apiSaveSerpSettings, {
        method: "PUT",
        body: {
          ...(keyword !== undefined ? { keyword, tags: tags || [] } : {}),
          ...(drop_by !== undefined ? { dropBy: drop_by } : {}),
          ...(notify_gains !== undefined ? { notifyGains: notify_gains } : {}),
          ...(bands !== undefined ? { bands } : {}),
          ...(notify_page_changes !== undefined ? { notifyPageChanges: notify_page_changes } : {})
        }
      })
  );

  server.registerTool(
    "tag_keywords",
    {
      title: "Add or remove a keyword group in bulk",
      annotations: {
        title: "Add or remove a keyword group in bulk",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "For the audited site: add groups (tags) to many tracked keywords at once, and/or take groups off them, keeping their other groups (up to 5 groups a keyword). Keywords that aren't tracked or checked yet are skipped and counted in tagged.skipped. Use it when the user wants to group or ungroup a batch of keywords; use set_tag_rule instead when a rule describes the batch. Returns tagged (keywords changed, skipped, groups added) and the updated serp_insights. Needs an API key and a paid plan. Example: keywords ['crm pricing', 'crm cost'], add ['pricing'].",
      inputSchema: z.object({
        audit_id: auditId,
        keywords: z.array(z.string().min(1).max(200)).min(1).max(1000).describe("Tracked keywords to change"),
        add: z.array(z.string().max(40)).max(5).optional().describe("Groups to add to every keyword"),
        remove: z.array(z.string().max(40)).max(5).optional().describe("Groups to take off every keyword")
      })
    },
    ({ audit_id, keywords, add, remove }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/serp-insights`, apiSaveSerpSettings, {
        method: "PUT",
        body: { keywords, add: add || [], remove: remove || [] }
      })
  );

  server.registerTool(
    "list_tag_rules",
    {
      title: "List automatic keyword group rules",
      annotations: { title: "List automatic keyword group rules", ...READ_ONLY },
      description:
        "The audited site's rules that put tracked keywords in a group automatically, each with id, tag, match (contains, regex, url, position, volume), value and how many keywords it covers right now. Rules apply when groups are read, so they stay current. No data calls. Needs an API key and a paid plan. Use it before adding or deleting a rule. Example: 'which group rules do I have?'.",
      inputSchema: z.object({ audit_id: auditId })
    },
    ({ audit_id }) => call(`/v1/audits/${encodeURIComponent(audit_id)}/tag-rules`, apiGetTagRules)
  );

  server.registerTool(
    "set_tag_rule",
    {
      title: "Add or delete an automatic keyword group rule",
      annotations: {
        title: "Add or delete an automatic keyword group rule",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "For the audited site: add a rule that keeps a keyword group up to date on its own, or delete one by id (from list_tag_rules). match is contains (words in the keyword), regex (a pattern, case-insensitive, up to 200 characters, no nested repeats), url (ranking page path; a value starting with / matches the start of the path), position (a band like 1-3, 4-10 or 11+) or volume (at least this many monthly searches, known volumes only). A keyword is in the group while it matches. Up to 50 rules a site. Returns the updated serp_insights with tagRules. Needs an API key and a paid plan. Example: tag 'blog', match 'url', value '/blog/'.",
      inputSchema: z.object({
        audit_id: auditId,
        tag: z.string().max(40).optional().describe("Group the rule adds keywords to"),
        match: z.enum(["contains", "regex", "url", "position", "volume"]).optional().describe("What the rule tests"),
        value: z.string().max(200).optional().describe("Words, pattern, path, position band or least searches"),
        delete_id: z.number().int().min(1).optional().describe("Id of a rule to delete instead")
      })
    },
    ({ audit_id, tag, match, value, delete_id }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/serp-insights`, apiSaveSerpSettings, {
        method: "PUT",
        body: delete_id !== undefined ? { deleteRule: delete_id } : { addRule: { tag, match, value } }
      })
  );
}
