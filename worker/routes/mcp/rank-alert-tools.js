import { READ_ONLY, auditId } from "./tool-kit.js";
import { apiGetLinkAlerts, apiUpdateLinkAlerts } from "../email-preferences.js";
import { apiGetRankDepth, apiSaveRankDepth } from "../rank-depth.js";
import { z } from "zod";

/** @param {import("./tool-kit.js").McpServer} server @param {{ call: import("./tool-kit.js").ToolCall }} forward */
export function registerRankAlertTools(server, { call }) {
  server.registerTool(
    "get_rank_positions",
    {
      title: "Rank positions with daily history",
      annotations: { title: "Rank positions with daily history", ...READ_ONLY },
      description:
        "For an audit's tracked keywords: the latest Google position (top 10, checked after each audit and every day for keywords on daily checks), the Search Console position past the top 10, how deep that check looked, the ranking URL, change since the previous check and up to 14 days of positions. Also returns the plan's limits (keywords per audit, live checks per audit, daily keywords) and whether daily checks are on. With devices both, half the daily limit is checked on each device and rows carry a mobile position. No new data calls. Needs an API key and a paid plan. Use it when the user asks where they rank or how rankings changed. Example: 'where do I rank for seo audit tool?'.",
      inputSchema: z.object({ audit_id: auditId })
    },
    ({ audit_id }) => call(`/v1/audits/${encodeURIComponent(audit_id)}/rank-depth`, apiGetRankDepth)
  );

  server.registerTool(
    "set_daily_rank_checks",
    {
      title: "Turn daily rank checks on or off",
      annotations: {
        title: "Turn daily rank checks on or off",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "Turn daily Google rank checks on or off for an audited site. When on, the busiest tracked keywords (up to the plan's daily limit, half of it on each device when devices are both) are checked every day in the top 10, and drops past the alert threshold send rank.dropped to the user's webhooks and Slack, Teams or Discord. Each check comes from the plan's monthly data allowance. Use it when the user wants to hear about rank drops within a day. Returns the saved setting. Pro and Agency Workspace only. Example: daily true.",
      inputSchema: z.object({
        audit_id: auditId,
        daily: z.boolean().describe("true checks the busiest keywords every day, false goes back to each audit")
      })
    },
    ({ audit_id, daily }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/rank-depth`, apiSaveRankDepth, {
        method: "PUT",
        body: { daily }
      })
  );

  server.registerTool(
    "get_link_alerts",
    {
      title: "Read link alert settings",
      annotations: {
        title: "Read link alert settings",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "Read the account's link alert settings: auditEmails, lostLinkEmails and newLinkEmails (the switches), lostLinkEmailsActive and newLinkEmailsActive (whether those emails are really sent, which needs audit emails on too, with a note when they are paused) and newLinkScope. newLinkScope strong alerts only on new links from sites at least as strong as the site's typical linking site; all alerts on every new linking site. The scope applies to emails, webhooks (link.gained) and Slack, Teams, Discord or Google Chat alike. Use it when the user asks which link alerts they get.",
      inputSchema: z.object({})
    },
    () => call("/v1/link-alerts", apiGetLinkAlerts)
  );

  server.registerTool(
    "set_link_alerts",
    {
      title: "Change link alert settings",
      annotations: {
        title: "Change link alert settings",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "Change the account's link alerts. new_link_scope all alerts on every new linking site, which helps spot spam bursts; strong (the default) only on sites at least as strong as the site's typical linking site. The scope applies to emails, webhooks (link.gained) and chat alerts, whether or not new link emails are on. new_link_emails and lost_link_emails turn those emails on or off; they are only sent while audit emails are on, so check newLinkEmailsActive and lostLinkEmailsActive, and read note when they are paused. New links are counted once per linking site, up to 20 sites a week per audited site. Returns the saved settings. Example: new_link_scope all.",
      inputSchema: z.object({
        new_link_scope: z.enum(["strong", "all"]).optional().describe("strong or all"),
        new_link_emails: z.boolean().optional().describe("Send new link emails"),
        lost_link_emails: z.boolean().optional().describe("Send lost link emails"),
        audit_emails: z
          .boolean()
          .optional()
          .describe("Audit emails; link emails are only sent while these are on, and this also covers audit reports")
      })
    },
    ({ new_link_scope, new_link_emails, lost_link_emails, audit_emails }) =>
      call("/v1/link-alerts", apiUpdateLinkAlerts, {
        method: "PATCH",
        body: { new_link_scope, new_link_emails, lost_link_emails, audit_emails }
      })
  );
}
