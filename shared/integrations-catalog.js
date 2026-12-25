export const INTEGRATION_CATEGORIES = [
  { id: "data", label: "Search and analytics data" },
  { id: "fixes", label: "Ship fixes" },
  { id: "alerts", label: "Alerts and tasks" },
  { id: "ads", label: "Paid search" },
  { id: "leads", label: "Outreach and leads" },
  { id: "developers", label: "Developers and AI agents" }
];

const DATA_PLAN =
  "Comes with Pro or Agency Workspace, or with a Fix Pack for the 30 days after you buy it, on that site.";
const CALLS_PLAN = "Comes with a Fix Pack, Pro or Agency Workspace.";
const FIX_PLAN = "Works on any report whose fixes are unlocked: a Fix Pack for that report, Pro or Agency Workspace.";

export const INTEGRATIONS = [
  {
    slug: "google-search-console",
    name: "Google Search Console",
    category: "data",
    status: "live",
    needs: "google",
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
    needs: "google",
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
    needs: "bing",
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
    summary: "Get a private feed of your latest audit for a sheet or dashboard that stays current after every rerun.",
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
    needs: "github",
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
    needs: "wordpress",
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
    needs: "shopify",
    summary: "Fix product, collection and page SEO fields in your Shopify store, previewed first and undoable.",
    does: [
      "Writes SEO titles and meta descriptions for products, collections, pages and blog posts through Shopify's own API.",
      "Every change is previewed first and can be rolled back."
    ],
    steps: [
      "Open a report with unlocked fixes and choose Fix in Shopify.",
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
    needs: "webflow",
    summary:
      "Push SEO titles, descriptions, Open Graph, alt text and structured data into Webflow pages and CMS items, previewed and undoable.",
    does: [
      "Connects with Webflow's own sign-in, scoped to the sites you choose.",
      "Updates static pages and CMS items, writing structured data to the page's schema markup and alt text to CMS images.",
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
    needs: "google-ads",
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
    needs: "microsoft-ads",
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
    slug: "openai-ads",
    name: "OpenAI Ads (ChatGPT ads)",
    category: "ads",
    status: "soon",
    summary: "See ChatGPT ad spend, clicks and click rate next to how often ChatGPT names you for free.",
    does: [
      "Reads the last 30 days of campaigns, spend, impressions and clicks with your own API key.",
      "Flags campaigns spending with no clicks and pauses them only when you approve."
    ],
    steps: [
      "Create an API key in OpenAI Ads Manager, Settings.",
      "Sign in, open Sites and paste it on the ChatGPT ads card.",
      "Open the Paid ads panel in a report."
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
      "Optional: npx skills add seofixkit.com installs 21 skills, from audit and fix (in code or straight in your CMS) to AI answers, content briefs, deploy checks and a scheduled daily SEO loop."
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
    slug: "ghost",
    name: "Ghost",
    category: "fixes",
    status: "live",
    summary: "Apply SEO fixes to Ghost posts and pages, then undo any of them.",
    does: [
      "Writes titles, meta descriptions, canonicals, noindex, social tags and alt text where the platform stores them.",
      "Shows every change before and after, and keeps a copy so you can undo it."
    ],
    steps: [
      "Open an unlocked report and find Apply the fixes in your CMS.",
      "Add a custom integration in Ghost (Settings, Integrations) and paste its Admin API URL and key.",
      "Preview each change, apply it, check it worked, and undo it if you need to."
    ],
    plan: FIX_PLAN,
    docs: "/docs/cms-fixes"
  },
  {
    slug: "contentful",
    name: "Contentful",
    category: "fixes",
    status: "live",
    summary: "Write fixed SEO fields straight into Contentful entries, including a linked SEO entry.",
    does: [
      "Writes titles, meta descriptions, canonicals, noindex, social tags and alt text where the platform stores them.",
      "Shows every change before and after, and keeps a copy so you can undo it."
    ],
    steps: [
      "Open an unlocked report and find Apply the fixes in your CMS.",
      "Paste your space ID, environment and a personal access token (Settings, CMA tokens).",
      "Preview each change, apply it, check it worked, and undo it if you need to."
    ],
    plan: FIX_PLAN,
    docs: "/docs/cms-fixes"
  },
  {
    slug: "sanity",
    name: "Sanity",
    category: "fixes",
    status: "live",
    summary: "Write fixed SEO fields into Sanity documents, matched by slug.",
    does: [
      "Writes titles, meta descriptions, canonicals, noindex, social tags and alt text where the platform stores them.",
      "Shows every change before and after, and keeps a copy so you can undo it."
    ],
    steps: [
      "Open an unlocked report and find Apply the fixes in your CMS.",
      "Paste your project ID, dataset and an Editor token from sanity.io/manage.",
      "Preview each change, apply it, check it worked, and undo it if you need to."
    ],
    plan: FIX_PLAN,
    docs: "/docs/cms-fixes"
  },
  {
    slug: "bigcommerce",
    name: "BigCommerce",
    category: "fixes",
    status: "live",
    summary: "Apply SEO fixes to BigCommerce products, categories and pages.",
    does: [
      "Writes titles, meta descriptions, canonicals, noindex, social tags and alt text where the platform stores them.",
      "Shows every change before and after, and keeps a copy so you can undo it."
    ],
    steps: [
      "Open an unlocked report and find Apply the fixes in your CMS.",
      "Create a store-level API account with Products and Content modify access, plus both Storefront API Token permissions for large catalogues, then paste the store hash and token.",
      "Preview each change, apply it, check it worked, and undo it if you need to."
    ],
    plan: FIX_PLAN,
    docs: "/docs/cms-fixes"
  },
  {
    slug: "magento",
    name: "Magento (Adobe Commerce)",
    category: "fixes",
    status: "live",
    summary: "Apply SEO fixes to Magento products, categories and CMS pages.",
    does: [
      "Writes titles, meta descriptions, canonicals, noindex, social tags and alt text where the platform stores them.",
      "Shows every change before and after, and keeps a copy so you can undo it."
    ],
    steps: [
      "Open an unlocked report and find Apply the fixes in your CMS.",
      "Add an integration with Catalog and Content access (System, Integrations) and paste your store address and token.",
      "Preview each change, apply it, check it worked, and undo it if you need to."
    ],
    plan: FIX_PLAN,
    docs: "/docs/cms-fixes"
  },
  {
    slug: "strapi",
    name: "Strapi",
    category: "fixes",
    status: "live",
    summary: "Write fixed SEO fields into Strapi entries that use the shared SEO component.",
    does: [
      "Writes titles, meta descriptions, canonicals, noindex, social tags and alt text where the platform stores them.",
      "Shows every change before and after, and keeps a copy so you can undo it."
    ],
    steps: [
      "Open an unlocked report and find Apply the fixes in your CMS.",
      "Paste your Strapi address, the collections to update and an API token with update access.",
      "Preview each change, apply it, check it worked, and undo it if you need to."
    ],
    plan: FIX_PLAN,
    docs: "/docs/cms-fixes"
  },
  {
    slug: "storyblok",
    name: "Storyblok",
    category: "fixes",
    status: "live",
    summary: "Write fixed SEO fields into Storyblok stories.",
    does: [
      "Writes titles, meta descriptions, canonicals, noindex, social tags and alt text where the platform stores them.",
      "Shows every change before and after, and keeps a copy so you can undo it."
    ],
    steps: [
      "Open an unlocked report and find Apply the fixes in your CMS.",
      "Paste your space ID, region and a personal access token.",
      "Preview each change, apply it, check it worked, and undo it if you need to."
    ],
    plan: FIX_PLAN,
    docs: "/docs/cms-fixes"
  },
  {
    slug: "duda",
    name: "Duda",
    category: "fixes",
    status: "live",
    summary: "Apply SEO fixes to Duda sites.",
    does: [
      "Writes titles, meta descriptions, canonicals, noindex, social tags and alt text where the platform stores them.",
      "Shows every change before and after, and keeps a copy so you can undo it."
    ],
    steps: [
      "Open an unlocked report and find Apply the fixes in your CMS.",
      "Paste the site ID and your Duda partner API user and password.",
      "Preview each change, apply it, check it worked, and undo it if you need to."
    ],
    plan: FIX_PLAN,
    docs: "/docs/cms-fixes"
  },
  {
    slug: "payload",
    name: "Payload",
    category: "fixes",
    status: "live",
    summary: "Write fixed meta fields into Payload documents that use the SEO plugin.",
    does: [
      "Writes titles, meta descriptions, canonicals, noindex, social tags and alt text where the platform stores them.",
      "Shows every change before and after, and keeps a copy so you can undo it."
    ],
    steps: [
      "Open an unlocked report and find Apply the fixes in your CMS.",
      "Turn on API keys for your users collection and paste your Payload address and an editor's key.",
      "Preview each change, apply it, check it worked, and undo it if you need to."
    ],
    plan: FIX_PLAN,
    docs: "/docs/cms-fixes"
  },
  {
    slug: "datocms",
    name: "DatoCMS",
    category: "fixes",
    status: "live",
    summary: "Write fixed SEO fields into DatoCMS records.",
    does: [
      "Writes titles, meta descriptions, canonicals, noindex, social tags and alt text where the platform stores them.",
      "Shows every change before and after, and keeps a copy so you can undo it."
    ],
    steps: [
      "Open an unlocked report and find Apply the fixes in your CMS.",
      "Paste an API token with read and write access (Project settings, API tokens).",
      "Preview each change, apply it, check it worked, and undo it if you need to."
    ],
    plan: FIX_PLAN,
    docs: "/docs/cms-fixes"
  },
  {
    slug: "wix",
    name: "Wix",
    category: "fixes",
    status: "soon",
    summary: "Apply SEO fixes to Wix pages, posts and products.",
    does: [
      "Writes titles, meta descriptions, canonicals, noindex, social tags and alt text where the platform stores them.",
      "Shows every change before and after, and keeps a copy so you can undo it."
    ],
    steps: [
      "The Wix app is built and waiting for its Wix App Market listing. Until then, fix files and the edge worker cover Wix sites."
    ],
    plan: FIX_PLAN,
    docs: "/docs/cms-fixes"
  },
  {
    slug: "hubspot-cms",
    name: "HubSpot CMS",
    category: "fixes",
    status: "soon",
    summary: "Apply SEO fixes to HubSpot website pages, landing pages and blog posts.",
    does: [
      "Writes titles, meta descriptions, canonicals, noindex, social tags and alt text where the platform stores them.",
      "Shows every change before and after, and keeps a copy so you can undo it."
    ],
    steps: [
      "The HubSpot app is built and waiting for its HubSpot Marketplace listing. Until then, problems can go to HubSpot as tasks."
    ],
    plan: FIX_PLAN,
    docs: "/docs/cms-fixes"
  },
  {
    slug: "indexnow",
    name: "IndexNow",
    category: "fixes",
    status: "live",
    summary: "Tell Bing, Yandex, Seznam and Naver about every fix the moment you apply it.",
    does: [
      "Adds your IndexNow key file as a fix you can preview and undo.",
      "Announces every change you apply, by hand or by the weekly template run.",
      "Works with WordPress, Shopify and the edge worker. No Bing connection needed."
    ],
    steps: [
      "Connect your CMS in a report's Apply the fixes in your CMS panel.",
      "Apply the IndexNow key file fix when it appears in the preview.",
      "The panel then says IndexNow is on."
    ],
    plan: FIX_PLAN,
    docs: "/docs/index-now"
  },
  {
    slug: "google-business-profile",
    name: "Google Business Profile",
    category: "data",
    status: "live",
    needs: "google",
    summary: "Check that your hours, categories, website link, name, address and phone match your site.",
    does: [
      "Reads your Business Profile locations, read-only.",
      "Flags a profile that links to the wrong page or disagrees with your site's name, address or phone."
    ],
    steps: [
      "Sign in, open Sites and choose Connect Google, or add it from the Google card if you already connected.",
      "Tick Business Profile and approve access with the Google account that manages the profile."
    ],
    plan: DATA_PLAN,
    docs: "/docs/google-search-console"
  },
  {
    slug: "google-merchant-center",
    name: "Google Merchant Center",
    category: "data",
    status: "live",
    needs: "google",
    summary: "See which products Google Shopping rejected or limited, next to the page fixes that solve them.",
    does: ["Reads product statuses and issues, read-only.", "Matches each rejected product to its page in your audit."],
    steps: [
      "Sign in, open Sites and choose Connect Google, or add it from the Google card if you already connected.",
      "Click Add Merchant Center and approve access."
    ],
    plan: DATA_PLAN,
    docs: "/docs/google-search-console"
  },
  {
    slug: "plausible",
    name: "Plausible",
    category: "data",
    status: "live",
    summary: "Use Plausible instead of GA4 for search traffic in your reports.",
    does: [
      "Reads daily search visits, entry pages and which engine sent them, from Google and Bing to DuckDuckGo, Ecosia and Brave.",
      "Every audit and weekly check reads the latest numbers. Self-hosted works too."
    ],
    steps: [
      "Verify your site, then open Sites & monitoring and find Traffic without GA4.",
      "Click Use Plausible, Fathom, Matomo, PostHog or Umami and pick Plausible.",
      "Fill in its details and click Connect. We test them by reading last week's search visits."
    ],
    plan: DATA_PLAN,
    docs: "/docs/privacy-analytics"
  },
  {
    slug: "matomo",
    name: "Matomo",
    category: "data",
    status: "live",
    summary: "Use Matomo instead of GA4 for search traffic in your reports.",
    does: [
      "Reads daily search visits, entry pages and which engine sent them, from Google and Bing to DuckDuckGo, Ecosia and Brave.",
      "Every audit and weekly check reads the latest numbers. A view-only user is enough."
    ],
    steps: [
      "Verify your site, then open Sites & monitoring and find Traffic without GA4.",
      "Click Use Plausible, Fathom, Matomo, PostHog or Umami and pick Matomo.",
      "Fill in its details and click Connect. We test them by reading last week's search visits."
    ],
    plan: DATA_PLAN,
    docs: "/docs/privacy-analytics"
  },
  {
    slug: "fathom",
    name: "Fathom",
    category: "data",
    status: "live",
    summary: "Use Fathom instead of GA4 for search traffic in your reports.",
    does: [
      "Reads daily search visits, entry pages and which engine sent them, from Google and Bing to DuckDuckGo, Ecosia and Brave.",
      "Every audit and weekly check reads the latest numbers. Needs an API key with read access to the site."
    ],
    steps: [
      "Verify your site, then open Sites & monitoring and find Traffic without GA4.",
      "Click Use Plausible, Fathom, Matomo, PostHog or Umami and pick Fathom.",
      "Fill in its details and click Connect. We test them by reading last week's search visits."
    ],
    plan: DATA_PLAN,
    docs: "/docs/privacy-analytics"
  },
  {
    slug: "posthog",
    name: "PostHog",
    category: "data",
    status: "live",
    summary: "Use PostHog instead of GA4 for search traffic in your reports.",
    does: [
      "Reads daily search visits, entry pages and which engine sent them, from Google and Bing to DuckDuckGo, Ecosia and Brave.",
      "Every audit and weekly check reads the latest numbers. US and EU Cloud, or your own address."
    ],
    steps: [
      "Verify your site, then open Sites & monitoring and find Traffic without GA4.",
      "Click Use Plausible, Fathom, Matomo, PostHog or Umami and pick PostHog.",
      "Fill in its details and click Connect. We test them by reading last week's search visits."
    ],
    plan: DATA_PLAN,
    docs: "/docs/privacy-analytics"
  },
  {
    slug: "umami",
    name: "Umami",
    category: "data",
    status: "live",
    summary: "Use Umami instead of GA4 for search traffic in your reports.",
    does: [
      "Reads daily search visits, entry pages and which engine sent them, from Google and Bing to DuckDuckGo, Ecosia and Brave.",
      "Every audit and weekly check reads the latest numbers. Umami Cloud or self-hosted."
    ],
    steps: [
      "Verify your site, then open Sites & monitoring and find Traffic without GA4.",
      "Click Use Plausible, Fathom, Matomo, PostHog or Umami and pick Umami.",
      "Fill in its details and click Connect. We test them by reading last week's search visits."
    ],
    plan: DATA_PLAN,
    docs: "/docs/privacy-analytics"
  },
  {
    slug: "callrail",
    name: "CallRail",
    category: "data",
    status: "live",
    summary: "Count phone calls from organic search as leads, and see whether they rose after your fixes.",
    does: [
      "Imports the last 90 days, then syncs daily.",
      "Shows organic calls, first-time callers and qualified leads, before and after your fixes and per landing page.",
      "Stores daily counts only, never phone numbers or names."
    ],
    steps: [
      "In CallRail, create a v3 API key (Settings, API keys).",
      "Open a report, go to the Pages tab and find Count phone calls as leads.",
      "Paste the key, pick the account and click Connect."
    ],
    plan: CALLS_PLAN,
    docs: "/docs/callrail"
  },
  {
    slug: "microsoft-clarity",
    name: "Microsoft Clarity",
    category: "data",
    status: "live",
    summary:
      "Find the pages where visitors rage-click, hit dead clicks or script errors, and count visits Clarity tags as coming from ChatGPT, Copilot, Perplexity or Gemini.",
    does: [
      "Imports Clarity's numbers once a day through its free Data Export API and keeps every day, so history builds past Clarity's 3-day window.",
      "Flags pages with high rage clicks, dead clicks, quick backs, script errors, error clicks or excessive scrolling, with what to fix and a link to the page.",
      "Counts sessions Clarity tags as AI referrals by engine, kept apart from Google Analytics and real-visitor counts so nothing is counted twice.",
      "Uses at most 6 of the project's 10 daily exports, and never reads recordings or anything about a single visitor."
    ],
    steps: [
      "In Clarity, open your project's Settings, then Data Export, and choose Generate new API token.",
      "Open the site's report, go to the Pages tab and find Microsoft Clarity.",
      "Paste the token and click Connect Clarity. Today's numbers come in straight away."
    ],
    plan: "Free with any account. Clarity is free too.",
    docs: "/docs/microsoft-clarity"
  },
  {
    slug: "bigquery",
    name: "BigQuery",
    category: "data",
    status: "live",
    summary:
      "Send audits, problems, rankings, Google Maps and Business Profile results, review topics and AI answers to your own BigQuery dataset every day.",
    does: [
      "Fills eight day-partitioned tables: audits, issues, ranks, local, business_profile, review_themes, ai_visibility and ai_traffic.",
      "Exports daily, or on demand with Export now.",
      "Works for one site or all your sites."
    ],
    steps: [
      "In Google Cloud, create a service account with BigQuery Data Editor and Job User, and download a JSON key.",
      "Open a report, go to the Pages tab and find Send audits, rankings, local results and AI answers to BigQuery.",
      "Paste the key and click Connect BigQuery."
    ],
    plan: "Comes with Pro or Agency Workspace.",
    docs: "/docs/bigquery-export"
  },
  {
    slug: "server-logs",
    name: "Server logs (Cloudflare, Vercel, Fastly, CloudFront)",
    category: "data",
    status: "live",
    summary: "See which pages Googlebot and AI crawlers actually request, from your own access logs.",
    does: [
      "Reads Apache and Nginx logs, Cloudflare Logpush JSON, Vercel log drains, Fastly JSON, and CloudFront or IIS W3C logs, plain or gzipped.",
      "Checks each bot against the IP ranges its owner publishes, so fakes are left out.",
      "Shows crawl waste, pages bots never visit and AI crawler activity."
    ],
    steps: [
      "Export an access log from your host or CDN.",
      "Open a report and find See what Googlebot and AI crawlers actually request.",
      "Upload the file."
    ],
    plan: FIX_PLAN
  },
  {
    slug: "vercel",
    name: "Vercel",
    category: "alerts",
    status: "live",
    summary: "Re-audit your site after every Vercel production deploy and get the score change in your alert channels.",
    does: [
      "Posts the score change, new critical problems and what got fixed.",
      "Skips preview deploys, other domains and deploys within 10 minutes of the last audit.",
      "Turns away unsigned calls once you save a secret."
    ],
    steps: [
      "Turn on monitoring for the site.",
      "Open its report, go to the Pages tab, find Audit this site each time you ship and create a deploy hook URL.",
      "In Vercel, add a webhook for Deployment succeeded and paste the URL and secret."
    ],
    plan: "Comes with Pro or Agency Workspace.",
    docs: "/docs/deploy-hooks"
  },
  {
    slug: "netlify",
    name: "Netlify",
    category: "alerts",
    status: "live",
    summary:
      "Re-audit your site after every Netlify production deploy and get the score change in your alert channels.",
    does: [
      "Posts the score change, new critical problems and what got fixed.",
      "Skips preview deploys, other domains and deploys within 10 minutes of the last audit.",
      "Turns away unsigned calls once you save a secret."
    ],
    steps: [
      "Turn on monitoring for the site.",
      "Open its report, go to the Pages tab, find Audit this site each time you ship and create a deploy hook URL.",
      "In Netlify, add an HTTP POST deploy notification for Deploy succeeded and paste the URL."
    ],
    plan: "Comes with Pro or Agency Workspace.",
    docs: "/docs/deploy-hooks"
  },
  {
    slug: "gmail-outlook",
    name: "Gmail and Outlook",
    category: "leads",
    status: "live",
    needs: "mail",
    summary: "Send link outreach from your own Gmail or Outlook mailbox, with scheduled follow-ups.",
    does: [
      "Sends from your Gmail or Outlook address, so replies land in your inbox.",
      "Follow-ups stop when the prospect replies or you mark them as replied, and each prospect is tracked as contacted, replied, won or lost."
    ],
    steps: [
      "Open a report's Who to ask for a link next panel and click Connect Gmail or Connect Outlook.",
      "Approve sending for that mailbox.",
      "Pick prospects and send."
    ],
    plan: "Comes with Pro or Agency Workspace."
  },
  {
    slug: "audit-widget",
    name: "Audit widget",
    category: "leads",
    status: "live",
    summary: "Embed a free SEO check on your agency site and get each lead by email.",
    does: [
      "Visitors enter their site and email and get a quick check.",
      "Each lead is emailed to you and listed under Leads."
    ],
    steps: [
      "Open Alerts & API and find Audit widget.",
      "Click Get the widget, then Copy embed code.",
      "Paste it into any page of your site."
    ],
    plan: "Comes with Agency Workspace.",
    docs: "/docs/audit-widget"
  },
  {
    slug: "highlevel",
    name: "HighLevel",
    category: "leads",
    status: "soon",
    summary:
      "Turn audit widget leads into HighLevel contacts and opportunities, and put each client's score in merge fields.",
    does: [
      "Creates or updates a contact and an opportunity in the pipeline you choose, with the score and top problems in a note.",
      "Keeps score, critical problems, report link and last audit as custom values for emails, SMS and funnels."
    ],
    steps: ["The app is built and waiting for its HighLevel Marketplace listing."],
    plan: "Comes with Agency Workspace."
  },
  {
    slug: "chrome-extension",
    name: "Chrome extension",
    category: "developers",
    status: "live",
    summary: "Check the page in your current tab in one click, then open a full audit.",
    does: [
      "Checks title, description, canonical, noindex, headings, structured data, alt text, Open Graph, hreflang and more.",
      "Connected, it shows the page's open problems, who owns them, its Google clicks and AI fixes waiting for you."
    ],
    steps: [
      "Add the extension to Chrome.",
      "Click it on any page.",
      "Optional: click Connect account to see your audit data for that page."
    ],
    plan: "The page check is free. Your audit data needs a paid plan.",
    docs: "/docs/chrome-extension"
  },
  {
    slug: "google-docs",
    name: "Google Docs",
    category: "developers",
    status: "soon",
    soonLabel: "Awaiting publish",
    summary: "Check a draft for search before you publish it, without leaving Google Docs.",
    does: [
      "Checks word count, section headings, title width in pixels and where the search term appears.",
      "Scores the draft against the pages that rank for its search term and lists the terms and sections it is missing.",
      "Rescores after your edits against the same saved brief, with no new search.",
      "Reads only the document it is opened in."
    ],
    steps: [
      "The add-on is built and waiting to be listed in the Google Workspace Marketplace.",
      "Today: copy its three files into a new Apps Script project, install it as a test deployment, then paste an API key in its sidebar. The guide shows each click."
    ],
    plan: "Needs an API key, which comes with a paid plan.",
    docs: "https://github.com/Nishfleet/seo-fix-kit/tree/main/integrations/google-docs"
  },
  {
    slug: "github-action",
    name: "GitHub Action",
    category: "developers",
    status: "live",
    summary: "Fail a pull request when its preview deploy adds critical SEO problems.",
    does: [
      "Checks each path on the preview and on your live site, or a saved baseline.",
      "Posts one comment on the pull request and updates it every run.",
      "Works with Vercel, Netlify, Cloudflare Pages or any preview URL."
    ],
    steps: [
      "Create an API key under Developer API.",
      "Add it as the repository secret SEOFIXKIT_API_KEY.",
      "Add the workflow from the guide."
    ],
    plan: "Needs an API key, which comes with a paid plan.",
    docs: "https://github.com/Nishfleet/seo-fix-kit/tree/main/integrations/github-action"
  },
  {
    slug: "gitlab-ci",
    name: "GitLab CI",
    category: "developers",
    status: "live",
    summary: "Fail a merge request when its review app adds critical SEO problems.",
    does: [
      "Runs the same check as the GitHub Action in a merge request pipeline.",
      "Can post the result as a merge request note."
    ],
    steps: [
      "Add your API key as the masked CI/CD variable SEOFIXKIT_API_KEY.",
      "Copy the job from the template into .gitlab-ci.yml and set your preview and live URLs."
    ],
    plan: "Needs an API key, which comes with a paid plan.",
    docs: "https://github.com/Nishfleet/seo-fix-kit/blob/main/integrations/gitlab-ci/seo-check.gitlab-ci.yml"
  },
  {
    slug: "zapier",
    name: "Zapier",
    category: "developers",
    status: "soon",
    soonLabel: "In review",
    summary:
      "Connect audits to thousands of apps: start an audit from a form, or post a fixed problem that came back to any tool.",
    does: [
      "Triggers for every webhook event, for every site or just one: audits, broken pages, ranking and traffic drops, fixes, reviews, lost links, client activity and more.",
      "Actions: start an audit, check a page, add a site, send review requests, create or email a client report, record outreach, submit URLs to Bing, track AI questions and run AI visibility checks.",
      "Searches: latest audit, audit issues and a site's AI visibility, with mention and citation rates."
    ],
    steps: [
      "The app is built and waiting for Zapier's review.",
      "Today: add a Webhooks by Zapier trigger and point an SEO Fix Kit webhook at it. Every event the app will offer is already sent as a webhook."
    ],
    docs: "/integrations/api-webhooks"
  },
  {
    slug: "n8n",
    name: "n8n",
    category: "developers",
    status: "soon",
    soonLabel: "Awaiting publish",
    summary:
      "Run n8n workflows when an audit finishes or a page breaks, and start audits or read issues from any workflow or AI agent.",
    does: [
      "Trigger: any SEO Fix Kit event, for every site or just one, with each delivery's signature checked.",
      "Actions: audits and issues, page checks, sites, prospects, review requests, client reports, outreach, chart notes, Bing submissions, questions about an audit, and AI visibility questions, checks and results."
    ],
    steps: [
      "The community node is built and waiting to be published.",
      "Today: add an n8n Webhook node and point an SEO Fix Kit webhook at it. Every event the node will offer is already sent as a webhook."
    ],
    docs: "/integrations/api-webhooks"
  }
];

export const SWITCHING_ON = "Switching on soon";

/** @param {(typeof INTEGRATIONS)[number]} item @param {Set<string>} ready */
export function integrationAsServed(item, ready) {
  if (!item.needs || ready.has(item.needs)) return item;
  return {
    ...item,
    status: "soon",
    soonLabel: SWITCHING_ON,
    steps: [
      `The ${item.name} integration is built and is waiting for its production setup. This page shows how to set it up as soon as it is switched on.`
    ]
  };
}
