import { CHANNEL_IDS, POST_STATUSES, PUBLISHABLE_CHANNELS } from "../../../shared/post-stack.js";
import { READ_ONLY, auditId } from "./tool-kit.js";
import { apiPostStacks } from "../post-stack.js";
import { socialLeads } from "../social-leads.js";
import { z } from "zod";

/** @param {import("./tool-kit.js").McpServer} server @param {{ call: import("./tool-kit.js").ToolCall }} forward */
export function registerPostAndLeadTools(server, { call }) {
  server.registerTool(
    "list_post_stacks",
    {
      title: "Post stacks",
      annotations: { title: "Post stacks", ...READ_ONLY },
      description:
        "Post stacks for the site of a finished audit: per keyword, one original post per owned channel (LinkedIn, Facebook Page, Google Doc, GitHub Gist, YouTube community, your own subreddit, Instagram, Medium, X) pointing at your page, each with its draft, a prefilled composer link, where it was posted, whether it is live with the link, and whether it shows in saved Google results. Also lists tracked keywords not yet in the top 3 that have no stack (candidates). Needs an API key and a paid plan; without one it returns counts only. Use it before record_post or check_posts, to find a stack_id. Example: 'which posts have I planned?'.",
      inputSchema: z.object({ audit_id: auditId })
    },
    ({ audit_id }) => call(`/v1/audits/${encodeURIComponent(audit_id)}/post-stacks`, apiPostStacks)
  );

  server.registerTool(
    "create_post_stack",
    {
      title: "Draft a post stack for a keyword",
      annotations: {
        title: "Draft a post stack for a keyword",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true
      },
      description:
        "Drafts one original, non-duplicate post per channel for a keyword, each linking (UTM-tagged) to the site's page for it. Nothing is published: the owner posts each draft from their own accounts and records the URL with record_post. Limits: one stack per keyword per 30 days and 5 stacks a week per site, to stay clear of Google's scaled content and site reputation policies. Use it when the user wants more places pointing at a page for a keyword not yet in the top 3. Returns the stack with one draft and composer link per channel. Uses the plan's AI allowance ($0.05). Needs an API key and a paid plan. Example: keyword 'invoice software for freelancers'.",
      inputSchema: z.object({
        audit_id: auditId,
        keyword: z.string().describe("The search the posts are for"),
        target_url: z
          .string()
          .optional()
          .describe("Your page to link; defaults to the page that ranks or matches best"),
        channels: z.array(z.enum(CHANNEL_IDS)).optional().describe("Defaults to the 7-channel stack"),
        subreddit: z.string().optional().describe("Your own subreddit, like r/acme, to prefill the Reddit composer")
      })
    },
    ({ audit_id, keyword, target_url, channels, subreddit }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/post-stacks`, apiPostStacks, {
        method: "POST",
        body: { keyword, ...(target_url ? { target_url } : {}), ...(channels ? { channels } : {}), subreddit }
      })
  );

  server.registerTool(
    "record_post",
    {
      title: "Record where a post went live",
      annotations: {
        title: "Record where a post went live",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "For one channel of a post stack: record the URL it was posted at (status becomes posted), mark it skipped, or save an edited body. The URL must be on that channel's site. Use it after the owner posts a draft from create_post_stack. Returns the updated stack. Needs an API key and a paid plan. Example: channel 'linkedin', post_url 'https://www.linkedin.com/posts/acme_123'.",
      inputSchema: z.object({
        audit_id: auditId,
        stack_id: z.string().describe("The stack's id from list_post_stacks or create_post_stack"),
        channel: z.enum(CHANNEL_IDS).describe("Which channel of the stack this is, like linkedin or gist"),
        status: z.enum(POST_STATUSES).optional().describe("New status; posted is set for you when post_url is given"),
        post_url: z.string().optional().describe("Where the post went live, on that channel's own site"),
        body: z.string().max(8000).optional().describe("An edited draft to keep instead of the AI draft")
      })
    },
    ({ audit_id, stack_id, ...input }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/post-stacks/${encodeURIComponent(stack_id)}`, apiPostStacks, {
        method: "PUT",
        body: input
      })
  );

  server.registerTool(
    "check_posts",
    {
      title: "Check posted links are live",
      annotations: {
        title: "Check posted links are live",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      },
      description:
        "Opens every posted URL of the audited site's post stacks (politely, honouring robots.txt) and saves whether it is live, still links to the site, is hidden by noindex, was removed, or sits behind a login wall. Use it a few days after posts go live, or when a post may have been removed. Returns each post's new state. Needs an API key and a paid plan. Example: run it weekly for the audit's site.",
      inputSchema: z.object({ audit_id: auditId })
    },
    ({ audit_id }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/post-stacks/check`, apiPostStacks, { method: "POST", body: {} })
  );

  server.registerTool(
    "publish_post",
    {
      title: "Publish a post stack draft",
      annotations: {
        title: "Publish a post stack draft",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true
      },
      description:
        "Publishes one draft of a post stack from the owner's own connected account and records its URL: github_gist (public gist, needs a gist-only GitHub token saved in the app), google_doc (a Google Doc shared and published to the web, needs the owner's Google connection with Docs allowed) or linkedin (a public post, needs the owner's LinkedIn sign-in). Other channels can't be published by apps: use the draft's composeUrl. Takes audit_id, stack_id (from list_post_stacks) and channel, plus confirm: true. Returns the published post URL and the post's new status. This posts publicly in the owner's name, so call it only after the owner approved this exact draft; a post that is already live is refused. Needs an API key and a paid plan. Example: publish the github_gist draft of the stack for \"seo audit\" after the owner says yes.",
      inputSchema: z.object({
        audit_id: auditId,
        stack_id: z.string(),
        channel: z.enum(PUBLISHABLE_CHANNELS),
        confirm: z.literal(true).describe("true only after the owner approved publishing this exact draft")
      })
    },
    ({ audit_id, stack_id, channel }) =>
      call(
        `/v1/audits/${encodeURIComponent(audit_id)}/post-stacks/${encodeURIComponent(stack_id)}/publish`,
        apiPostStacks,
        { method: "POST", body: { channel } }
      )
  );

  const leadMode = z
    .enum(["agency", "dogfood"])
    .optional()
    .describe("agency (default): leads for the user's own SEO services. dogfood: SEO Fix Kit's own leads, owner only");

  server.registerTool(
    "list_social_leads",
    {
      title: "Social leads",
      annotations: { title: "Social leads", ...READ_ONLY },
      description:
        "Lists people on Reddit and X asking for SEO or AI answer help, best first. Use it when the user wants to see who to help today or to read a drafted reply. Returns each lead's post link, the asker's site, 2 to 3 findings from a quick check of that site, an intent score with reasons, the drafted reply with its disclosure line and warnings, and its status (new, replied, dismissed), plus the keyword settings and which sources are on. Drafts only: never post, reply, DM or vote for the user; they copy the draft or open the thread themselves. Needs an API key and Pro or Agency Workspace. Example: status 'new'.",
      inputSchema: z.object({
        mode: leadMode,
        status: z.enum(["new", "replied", "dismissed"]).optional().describe("Only leads with this status")
      })
    },
    ({ mode, status }) => {
      const query = new URLSearchParams({ mode: mode || "agency", ...(status ? { status } : {}) });
      return call(`/v1/social-leads?${query}`, socialLeads);
    }
  );

  server.registerTool(
    "find_social_leads",
    {
      title: "Scan Reddit and X for leads",
      annotations: {
        title: "Scan Reddit and X for leads",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true
      },
      description:
        "Searches the sources that are on (Reddit, X) for the saved keywords, skips posts already seen, scores intent and saves the posts that ask for help; each gets a quick check of the asker's site and a drafted reply a few minutes later. Use it when the user wants fresh leads now instead of waiting for the scan that runs every 4 hours. Returns what was fetched, kept and skipped, then the leads. 8 scans and 25 new leads a day; X reads cost $0.005 a post from the plan's data allowance. Nothing is posted. Needs an API key and Pro or Agency Workspace. Example: mode 'agency'.",
      inputSchema: z.object({ mode: leadMode })
    },
    ({ mode }) => call("/v1/social-leads/scan", socialLeads, { method: "POST", body: { mode: mode || "agency" } })
  );

  server.registerTool(
    "add_social_lead",
    {
      title: "Add a social lead by hand",
      annotations: {
        title: "Add a social lead by hand",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      },
      description:
        "Saves a Reddit or X post the user found themselves, checks the site the asker mentions and drafts a helpful reply. The post itself is never fetched. Use it when the user pastes a thread where someone asks for SEO or AI answer help. Returns the lead with its findings and draft (duplicate: true when it was saved before). 30 a day. Nothing is posted. Needs an API key and Pro or Agency Workspace. Example: url 'https://www.reddit.com/r/SEO/comments/abc123/', text 'How do I get my bakery into ChatGPT? sweetcrumbs.example'.",
      inputSchema: z.object({
        mode: leadMode,
        url: z.string().max(500).describe("The post's link: reddit.com/r/…/comments/… or x.com/…/status/…"),
        text: z.string().min(10).max(4000).describe("What they asked, copied from the post"),
        title: z.string().max(300).optional().describe("The post's title, for Reddit"),
        site_url: z.string().max(300).optional().describe("Their site, when the post names it")
      })
    },
    ({ mode, ...body }) =>
      call("/v1/social-leads", socialLeads, { method: "POST", body: { mode: mode || "agency", ...body } })
  );

  server.registerTool(
    "update_social_lead",
    {
      title: "Mark a social lead or edit its draft",
      annotations: {
        title: "Mark a social lead or edit its draft",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "Sets a lead's status to replied (the user posted a reply themselves), dismissed or new, and can save an edited draft, which is checked again for the disclosure line, links and length. Use it after the user replies to or skips a lead. Returns the updated lead. Never post the reply for them. Needs an API key and Pro or Agency Workspace. Example: lead_id from list_social_leads, status 'replied'.",
      inputSchema: z.object({
        lead_id: z.string().max(64).describe("The lead's id from list_social_leads"),
        status: z.enum(["new", "replied", "dismissed"]).optional().describe("The new status"),
        draft: z.string().max(4000).optional().describe("An edited reply to keep instead of the draft")
      })
    },
    ({ lead_id, ...body }) =>
      call(`/v1/social-leads/${encodeURIComponent(lead_id)}`, socialLeads, { method: "PATCH", body })
  );

  server.registerTool(
    "set_social_lead_settings",
    {
      title: "Set social lead keywords",
      annotations: {
        title: "Set social lead keywords",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "Saves the keywords and subreddits the lead finder searches, its sources (reddit, x), the brand name and site used in each draft's disclosure line, and whether the scan every 4 hours is on. Use it when the user wants to change what the finder looks for or switch it on. Returns the saved settings. Needs an API key and Pro or Agency Workspace. Example: keywords ['need seo help', 'show up in ChatGPT'], brand 'Acme SEO', enabled true.",
      inputSchema: z.object({
        mode: leadMode,
        enabled: z.boolean().optional().describe("true runs the scan every 4 hours"),
        keywords: z.array(z.string().max(80)).max(10).optional().describe("What people write when they ask"),
        subreddits: z.array(z.string().max(21)).max(10).optional().describe("Subreddits to search in, like SEO"),
        sources: z
          .array(z.enum(["reddit", "x"]))
          .optional()
          .describe("Where to search"),
        brand: z.string().max(80).optional().describe("Your name or agency, for the disclosure line"),
        site_url: z.string().max(300).optional().describe("Your site")
      })
    },
    ({ mode, ...body }) =>
      call("/v1/social-leads/settings", socialLeads, { method: "PUT", body: { mode: mode || "agency", ...body } })
  );
}
