export const INTEGRATION_CATEGORIES = [
  { id: "data", label: "Search and analytics data" },
  { id: "fixes", label: "Ship fixes" },
  { id: "alerts", label: "Alerts and tasks" },
  { id: "ads", label: "Paid search" },
  { id: "developers", label: "Developers and AI agents" }
];

const DATA_PLAN = "Comes with a Fix Pack, Pro or Agency Workspace.";
const FIX_PLAN = "Works on any report whose fixes are unlocked: a Fix Pack for that report, Pro or Agency Workspace.";

export const INTEGRATIONS = [
  {
    slug: "google-search-console",
    name: "Google Search Console",
    category: "data",
    status: "live",
    summary: "Rank every fix by the clicks and impressions behind the page, and find the searches you almost win.",
    does: [
      "Pulls queries, clicks, impressions, CTR and position for each audited page, read-only.",
      "Puts fixes on pages that already earn clicks at the top of the repair queue.",
      "Finds striking-distance queries, CTR leaks, cannibalization, comparison and question searches, and unindexed pages.",
      "Keeps your history past Google's 16-month limit, so year-on-year comparisons keep working.",
      "Connecting proves you own the site, so bigger audits start without a DNS record."
    ],
    steps: [
      "Sign in and open Sites.",
      "Choose Connect Google and approve read-only access with the Google account that owns the property.",
      "Pick the Search Console property for each site. The next audit uses it."
    ],
    plan: DATA_PLAN,
    docs: "/docs#connect"
  },
  {
    slug: "google-analytics-4",
    name: "Google Analytics 4",
    category: "data",
    status: "live",
    summary:
      "See organic sessions and conversions on each page, plus visits from ChatGPT, Perplexity, Gemini, Copilot and Claude.",
    does: [
      "Reads organic sessions, conversions and revenue per landing page, read-only.",
      "Ranks fixes on pages that make sales above pages that only get visits.",
      "Shows visits referred by AI assistants, so you can see AI search traffic grow."
    ],
    steps: [
      "Sign in and open Sites.",
      "Choose Connect Google. The same approval covers Search Console and GA4.",
      "Pick the GA4 property for each site."
    ],
    plan: DATA_PLAN,
    docs: "/docs#connect"
  },
  {
    slug: "bing-webmaster-tools",
    name: "Bing Webmaster Tools",
    category: "data",
    status: "live",
    summary: "Add Bing's backlinks, keyword volumes and Copilot citations to every audit, from your own Bing account.",
    does: [
      "Imports the backlinks Bing has found for your site on every audit.",
      "Uses Bing keyword data for search volumes, with no third-party estimates.",
      "Submits pages a rerun confirms as fixed to Bing, so they are recrawled sooner."
    ],
    steps: [
      "In Bing Webmaster Tools, open Settings, then API access, and copy your API key.",
      "In SEO Fix Kit, open Sites and paste the key under Bing Webmaster Tools.",
      "The key is encrypted before it is stored, and you can remove it at any time."
    ],
    plan: DATA_PLAN,
    docs: "/docs#connect"
  },
  {
    slug: "google-sheets-looker-studio",
    name: "Google Sheets and Looker Studio",
    category: "data",
    status: "live",
    summary: "A private feed of your latest audit for a sheet or dashboard that stays current after every rerun.",
    does: [
      "Two feeds per report: problems in fix order, and score history.",
      "Works with =IMPORTDATA in Google Sheets, and with Looker Studio through that sheet.",
      "Making new links turns the old ones off, so a leaked link can be cut."
    ],
    steps: [
      "Open a report and go to Integrations.",
      "Choose Get my feed links.",
      "Paste the =IMPORTDATA formula into cell A1 of a sheet. For Looker Studio, connect the sheet as a data source."
    ],
    plan: "Needs an active Fix Pack, Pro or Agency Workspace plan."
  },
  {
    slug: "github",
    name: "GitHub",
    category: "fixes",
    status: "live",
    summary: "Get a pull request that fixes your site's own templates, and open audit findings as GitHub issues.",
    does: [
      "The SEO Fix Kit GitHub App edits the templates that produce the broken tags, not just one page.",
      "You review and merge the pull request yourself. SEO Fix Kit never merges code.",
      "Push any finding to GitHub Issues with the evidence and the fix in the issue body."
    ],
    steps: [
      "Open a report with unlocked fixes and choose Open a pull request.",
      "Install the SEO Fix Kit GitHub App on the repositories you pick.",
      "For issues, add a token and repository under Integrations in the report."
    ],
    plan: FIX_PLAN,
    docs: "/docs#fixes"
  },
  {
    slug: "wordpress",
    name: "WordPress",
    category: "fixes",
    status: "live",
    summary:
      "Apply titles, descriptions, canonicals, Open Graph tags and schema to WordPress in one click, previewed first and undoable.",
    does: [
      "A small connector plugin applies the change; nothing else on your site is touched.",
      "Every change is previewed before it is written, and each one can be rolled back.",
      "A check after applying confirms the live page now carries the fix."
    ],
    steps: [
      "Open a report with unlocked fixes and choose Fix in WordPress.",
      "Download the connector plugin and upload it under Plugins, Add New.",
      "Approve the connection, preview the changes and apply them."
    ],
    plan: FIX_PLAN,
    docs: "/wordpress-seo-audit"
  },
  {
    slug: "shopify",
    name: "Shopify",
    category: "fixes",
    status: "live",
    summary: "Fix product, collection and page SEO fields in your Shopify store, previewed first and undoable.",
    does: [
      "Writes SEO titles and meta descriptions for products, collections, pages and blog posts through Shopify's own API.",
      "Every change is previewed first and can be rolled back.",
      "Install from the Shopify App Store and pay with Shopify Billing if you prefer."
    ],
    steps: [
      "Open a report with unlocked fixes and choose Fix in Shopify, or install SEO Fix Kit from the Shopify App Store.",
      "Approve the requested store permissions.",
      "Preview the changes and apply them."
    ],
    plan: FIX_PLAN,
    docs: "/shopify-seo-audit"
  },
  {
    slug: "webflow",
    name: "Webflow",
    category: "fixes",
    status: "live",
    summary: "Push SEO title, description and Open Graph fixes into Webflow pages, previewed and undoable.",
    does: [
      "Connects with Webflow's own sign-in, scoped to the sites you choose.",
      "Updates static pages. CMS item fields are listed for you to paste in the Webflow Editor.",
      "Each change can be rolled back from the report."
    ],
    steps: [
      "Open a report with unlocked fixes and choose Fix in Webflow.",
      "Sign in to Webflow and pick the site.",
      "Preview the changes, apply them and publish the site."
    ],
    plan: FIX_PLAN,
    docs: "/webflow-seo-audit"
  },
  {
    slug: "slack",
    name: "Slack",
    category: "alerts",
    status: "live",
    summary: "Get a message in a Slack channel when an audit finishes, a page breaks or a fixed problem comes back.",
    does: [
      "Posts audit results, score changes and critical page changes to one channel.",
      "Links straight to the report, so the team can act from the message."
    ],
    steps: [
      "In Slack, create an incoming webhook for the channel.",
      "In SEO Fix Kit, open Alerts on your dashboard and paste the webhook URL."
    ]
  },
  {
    slug: "microsoft-teams",
    name: "Microsoft Teams",
    category: "alerts",
    status: "live",
    summary: "Send audit results and page-break alerts to a Teams channel through a Workflows webhook.",
    does: ["Posts the same alerts as Slack, formatted for Teams.", "Works with Teams Workflows webhooks."],
    steps: [
      "In Teams, add the Workflows app and create a webhook flow for the channel.",
      "Paste the webhook URL into Alerts on your SEO Fix Kit dashboard."
    ]
  },
  {
    slug: "discord",
    name: "Discord",
    category: "alerts",
    status: "live",
    summary: "Send audit results and page-break alerts to a Discord channel.",
    does: ["Posts audit results and critical changes with a link to the report."],
    steps: [
      "In Discord, open the channel's settings, then Integrations, and create a webhook.",
      "Paste the webhook URL into Alerts on your SEO Fix Kit dashboard."
    ]
  },
  {
    slug: "google-chat",
    name: "Google Chat",
    category: "alerts",
    status: "live",
    summary: "Send audit results and page-break alerts to a Google Chat space.",
    does: ["Posts audit results and critical changes with a link to the report."],
    steps: [
      "In Google Chat, open the space's Apps and integrations and add a webhook.",
      "Paste the webhook URL into Alerts on your SEO Fix Kit dashboard."
    ]
  },
  {
    slug: "jira",
    name: "Jira",
    category: "alerts",
    status: "live",
    summary: "Turn audit findings into Jira issues with the evidence and the fix already written.",
    does: [
      "Creates one issue per finding in the project you choose.",
      "Keeps a record of what was pushed, so nothing is filed twice."
    ],
    steps: [
      "Create an API token in your Atlassian account.",
      "Open a report, go to Integrations and add your Jira site, email, token and project key.",
      "Pick findings and push them."
    ],
    plan: FIX_PLAN
  },
  {
    slug: "linear",
    name: "Linear",
    category: "alerts",
    status: "live",
    summary: "Send audit findings to a Linear team as issues, each with evidence and the fix.",
    does: ["Creates one issue per finding in the team you choose."],
    steps: [
      "Create a personal API key in Linear's settings.",
      "Open a report, go to Integrations and add the key and team ID.",
      "Pick findings and push them."
    ],
    plan: FIX_PLAN
  },
  {
    slug: "asana",
    name: "Asana",
    category: "alerts",
    status: "live",
    summary: "Send audit findings to an Asana project as tasks.",
    does: ["Creates one task per finding with the evidence and fix in the description."],
    steps: [
      "Create a personal access token in Asana's developer console.",
      "Open a report, go to Integrations and add the token and project ID.",
      "Pick findings and push them."
    ],
    plan: FIX_PLAN
  },
  {
    slug: "clickup",
    name: "ClickUp",
    category: "alerts",
    status: "live",
    summary: "Send audit findings to a ClickUp list as tasks.",
    does: ["Creates one task per finding with the evidence and fix in the description."],
    steps: [
      "Create a personal API token in ClickUp's settings under Apps.",
      "Open a report, go to Integrations and add the token and list ID.",
      "Pick findings and push them."
    ],
    plan: FIX_PLAN
  },
  {
    slug: "trello",
    name: "Trello",
    category: "alerts",
    status: "live",
    summary: "Send audit findings to a Trello list as cards.",
    does: ["Creates one card per finding with the evidence and fix in the description."],
    steps: [
      "Get your API key and a token from Trello's Power-Up admin page.",
      "Open a report, go to Integrations and add the key, token and list ID.",
      "Pick findings and push them."
    ],
    plan: FIX_PLAN
  },
  {
    slug: "monday",
    name: "monday.com",
    category: "alerts",
    status: "live",
    summary: "Send audit findings to a monday.com board as items.",
    does: ["Creates one item per finding, in the group you choose, with the evidence and fix as an update."],
    steps: [
      "Copy your personal API token from monday.com's Developers page.",
      "Open a report, go to Integrations and add the token, board ID and, if you like, a group ID.",
      "Pick findings and push them."
    ],
    plan: FIX_PLAN
  },
  {
    slug: "notion",
    name: "Notion",
    category: "alerts",
    status: "live",
    summary: "Send audit findings to a Notion database as pages.",
    does: ["Creates one page per finding with the evidence and fix in the body."],
    steps: [
      "Create an internal integration in Notion and share your database with it.",
      "Open a report, go to Integrations and add the integration secret and database ID.",
      "Pick findings and push them."
    ],
    plan: FIX_PLAN
  },
  {
    slug: "hubspot",
    name: "HubSpot",
    category: "alerts",
    status: "live",
    summary: "Send audit findings to HubSpot as tasks.",
    does: ["Creates one task per finding, assigned to the owner you choose, with the evidence and fix in the notes."],
    steps: [
      "Create a private app in HubSpot that can create tasks, and copy its access token.",
      "Open a report, go to Integrations and add the token, your portal ID and, if you like, an owner ID.",
      "Pick findings and push them."
    ],
    plan: FIX_PLAN
  },
  {
    slug: "gitlab",
    name: "GitLab",
    category: "alerts",
    status: "live",
    summary: "Send audit findings to a GitLab project as issues.",
    does: ["Creates one issue per finding with the evidence and fix. Works with GitLab.com or your own GitLab server."],
    steps: [
      "Create a personal or project access token with the api scope.",
      "Open a report, go to Integrations and add the token, project path and, for your own server, its address.",
      "Pick findings and push them."
    ],
    plan: FIX_PLAN
  },
  {
    slug: "google-ads",
    name: "Google Ads",
    category: "ads",
    status: "live",
    summary:
      "Audit your Google Ads account against your site: wasted spend, missing negatives and landing pages that hurt Quality Score.",
    does: [
      "Reads spend, search terms and Quality Score, then suggests negatives and ad copy.",
      "Every suggested change is listed first. Nothing changes in Google Ads until you tick it.",
      "Exports a file for Google Ads Editor if you would rather upload it yourself."
    ],
    steps: [
      "Sign in and open Sites.",
      "Choose Connect Google Ads and approve access.",
      "Open the Paid search panel in a report."
    ],
    plan: DATA_PLAN
  },
  {
    slug: "microsoft-advertising",
    name: "Microsoft Advertising",
    category: "ads",
    status: "live",
    summary: "Audit Microsoft Advertising campaigns for wasted spend and landing-page problems.",
    does: [
      "Reads spend, search terms and Quality Score.",
      "Suggests negatives and ad copy, applied only when you approve them."
    ],
    steps: [
      "Sign in and open Sites.",
      "Choose Connect Microsoft Advertising and approve access.",
      "Open the Paid search panel in a report."
    ],
    plan: DATA_PLAN
  },
  {
    slug: "mcp",
    name: "Claude, Cursor and Codex (MCP)",
    category: "developers",
    status: "live",
    summary: "Run audits and fix Search Console opportunities from your coding agent, against your own codebase.",
    does: [
      "Tools to check a page, start an audit, read issues and reports, and query your Search Console.",
      "Sign in in the browser. No API key and no Google Cloud project to set up.",
      "Listed in the official MCP Registry."
    ],
    steps: [
      "Run: claude mcp add --transport http seofixkit https://seofixkit.com/mcp (or add that URL in Cursor, Codex or Windsurf).",
      "Sign in in the browser window that opens.",
      "Optional: npx skills add seofixkit.com installs 15 skills, from audit and fix to AI answers, content briefs and deploy checks."
    ],
    plan: "The page check works on any account. Full results and Search Console tools need a paid plan.",
    docs: "/docs#api"
  },
  {
    slug: "api-webhooks",
    name: "REST API and webhooks",
    category: "developers",
    status: "live",
    summary:
      "Start audits, read issues and manage the repair queue from your own code, and get signed webhooks when things change.",
    does: [
      "Endpoints for page checks, audits, issues, reports, the repair queue and link data.",
      "Webhooks for finished and failed audits, critical page changes and every repair step, signed with HMAC.",
      "Bulk-add sites from a list."
    ],
    steps: [
      "Create an API key under Developers in your account.",
      "Send it as Authorization: Bearer <key>.",
      "Subscribe a URL to the events you need."
    ],
    docs: "/docs#api"
  },
  {
    slug: "zapier",
    name: "Zapier",
    category: "developers",
    status: "soon",
    summary:
      "Connect audits to thousands of apps: start an audit from a form, or post a fixed problem that came back to any tool.",
    does: [
      "Triggers: audit finished, audit failed, page broke since the last audit, fixed problem came back.",
      "Action: start an audit. Search: find the latest audit."
    ],
    steps: [
      "The app is built and waiting for Zapier's review. Until it is listed, the same events are available as webhooks."
    ],
    docs: "/integrations/api-webhooks"
  },
  {
    slug: "n8n",
    name: "n8n",
    category: "developers",
    status: "soon",
    summary:
      "Run n8n workflows when an audit finishes or a page breaks, and start audits or read issues from any workflow or AI agent.",
    does: [
      "Trigger: any SEO Fix Kit event, with each delivery's signature checked.",
      "Actions: start an audit, get an audit or its issues, find the latest audit of a site."
    ],
    steps: [
      "The community node is built and waiting to be published. Until then, point an n8n Webhook node at the same events."
    ],
    docs: "/integrations/api-webhooks"
  }
];

export const LIVE_INTEGRATIONS = INTEGRATIONS.filter((item) => item.status === "live");
