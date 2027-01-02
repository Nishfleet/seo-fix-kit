import { AI_VIEWS } from "./ai-views.js";
import { INSIGHT_TOOLS } from "./insight-tools.js";
import { REPORT_TABS } from "./report-tab-list.js";
import { SHARE_PANELS } from "./share-panels.js";
import { SITE_TABS } from "./site-tabs.js";

/** @typedef {{ words?: string, names?: string[] }} Holds what a place is also called, and the headings and main actions
 * it draws, worded as the page words them */

const APPEARANCE = ["Appearance", "Language and region", "Save language and region", "Save"];

/** @type {Record<string, Holds>} */
const EXISTING = {
  "section-overview": {
    names: [
      "Home",
      "Your sites",
      "Fix next",
      "Set up your account",
      "Review and share the fixes",
      "Add and verify the site",
      "Turn on weekly checks",
      "Run your first audit",
      "Run an audit",
      "What one audit shows",
      "Pages worth the most points",
      "Since the last check",
      "My fixes"
    ]
  },
  "new-audit": {
    words: "scan check a page url",
    names: [
      "New audit",
      "Run your first audit",
      "Run an audit",
      "Start an audit",
      "More options",
      "Crawl settings",
      "Checking your site",
      "Your site is checked",
      "Loading your pages in a browser",
      "Change the address",
      "Try again"
    ]
  },
  "section-reports": {
    words: "audit history list",
    names: ["Reports", "Saved reports", "Fix Packs", "Run your first audit", "Run an audit", "My fixes"]
  },
  "section-sites": {
    names: [
      "Sites",
      "Your sites",
      "Add a site",
      "Every page, by section",
      "Fix next",
      "Notes on this trend",
      "What happened during this trend",
      "Connected accounts",
      "Add all",
      "Verify",
      "Run an audit"
    ]
  },
  "section-agency": {
    words: "white label agency workspace",
    names: [
      "Clients",
      "Add a client",
      "Run your agency from one place",
      "See Agency Workspace",
      "Review and send report",
      "Latest report",
      "See archived clients",
      "Fix proposal",
      "Biggest problem",
      "Start first audit with these answers",
      "Client recipients",
      "Save"
    ]
  },
  "section-aiVisibility": {
    words: "llm answer engines share of voice",
    names: [
      "AI visibility",
      "See what AI answers say about you",
      "See plans",
      "Competitors show after the next check",
      "No competitors yet",
      "Start tracking",
      "Who gets named",
      "Cited as a source",
      "Next step",
      "Questions",
      "Questions in the first check",
      "Questions waiting for the first check",
      "Add questions",
      "Save"
    ]
  },
  "section-developers": {
    words: "api integrations",
    names: ["Developers", "Audit widget", "Integrations", "Quick start"]
  },
  "section-billing": { names: ["Settings"] },
  "section-leads": {
    words: "social posts reddit",
    names: ["Leads", "People asking for SEO help", "Search", "Draft a reply", "I replied", "Scan now", "Save"]
  },
  "section-settings-general": {
    names: ["Sign-in email"]
  },
  "section-settings-appearance": { names: APPEARANCE },
  "section-settings-billing": {
    words: "subscribe downgrade",
    names: [
      "Your plan",
      "What your plan includes",
      "Agency Workspace",
      "Upgrade Pro to Agency",
      "Upgrade now",
      "Pay and upgrade",
      "Start day free trial",
      "Pause instead",
      "Switch to Pro instead",
      "Pay yearly instead",
      "Get Pro",
      "Cancel your plan",
      "What’s the main reason optional",
      "Keep my plan",
      "Resume now",
      "Payment history",
      "Fix Packs",
      "Open delivery",
      "Give percent, get percent",
      "Student and nonprofit discount",
      "Paid data and add-ons",
      "Paid data",
      "Agency add-ons"
    ]
  },
  "section-settings-notifications": {
    names: [
      "Email updates",
      "Site alerts and audit results",
      "Tips and offers",
      "Lost links",
      "New links",
      "Every new link",
      "Fixes due",
      "Push notifications",
      "Alert me when"
    ]
  },
  "section-settings-team": {
    words: "colleague seats",
    names: [
      "Teammates",
      "Invite",
      "Add a teammate",
      "Add teammate",
      "Send invite",
      "Sites",
      "Teammate sign-in",
      "Require a passkey for teammates",
      "Require single sign-on",
      "Check DNS"
    ]
  },
  "section-settings-security": {
    words: "2fa two-factor two factor authentication two-step 2-step mfa multi-factor verification login",
    names: [
      "Sign-in and security",
      "Passkeys",
      "Where you're signed in",
      "Allowed networks",
      "Recovery contact",
      "Account activity"
    ]
  },
  "section-settings-privacy": {
    words: "gdpr",
    names: ["Your data", "Download my data", "Delete account", "Share search terms anonymously"]
  },
  "section-developers-keys": { names: ["API keys", "Create API key"] },
  "section-developers-webhooks": {
    names: [
      "Alerts and webhooks",
      "Only for these sites",
      "Which alerts go here",
      "Events",
      "Save alerts",
      "Signing secret",
      "Copy the signing secret now you won’t be able to see it again"
    ]
  },
  "section-developers-widget": { names: ["Audit widget", "Get the widget", "Leads", "Preview"] },
  "section-developers-integrations": {
    words: "gitlab bitbucket jira linear slack",
    names: [
      "Integrations",
      "HighLevel",
      "Connect HighLevel",
      "Add sub-accounts",
      "Google data",
      "Connect Google",
      "Reconnect Google",
      "Social accounts in Search Console",
      "AI search history",
      "Top pages in the latest import",
      "Top grounding queries in the latest import",
      "Traffic without GA4",
      "Backlinks from Bing Webmaster Tools",
      "Save key",
      "Microsoft Advertising",
      "Connect Microsoft Advertising",
      "ChatGPT ads (OpenAI Ads)",
      "Large crawl",
      "Connect",
      "Reconnect"
    ]
  },
  "section-developers-docs": { names: ["Quick start"] },
  "section-clients-prospects": {
    names: [
      "Find businesses to pitch",
      "Check a list of prospects",
      "Check a list",
      "Check these sites",
      "Who needs you most"
    ]
  },
  "section-clients-proposals": { names: ["Proposals"] },
  "section-clients-widget": {
    names: [
      "Getting found",
      "Site health",
      "AI and ads",
      "Other",
      "Problems your widget shows",
      "Areas",
      "Send leads to your CRM",
      "Widget",
      "Problems it shows",
      "Where leads go"
    ]
  },
  "section-clients-settings": {
    names: ["New client form", "Client emails", "Your sending domain"]
  },
  "section-site-connections": {
    words: "gitlab github connect tools",
    names: [
      "Site connections",
      "Integrations",
      "Recommended",
      "Traffic and speed",
      "Google data",
      "Traffic without GA4",
      "Your visitors’ speed",
      "Microsoft Clarity",
      "Server logs",
      "CallRail",
      "AI visits",
      "AI crawlers",
      "AI search history",
      "Agent desk",
      "Send problems to",
      "Issue trackers and Google Sheets",
      "Exports",
      "BigQuery",
      "Shops and channels",
      "YouTube and marketplaces",
      "After a deploy",
      "Vercel and Netlify",
      "How fast your pages are for your own visitors, updated with every visit",
      "Real-visitor speed by device",
      "Pages where many visitors wait",
      "Visits from AI answers in days",
      "Visitors who landed on a missing page 404",
      "Pages that frustrate visitors, and visits from AI answers",
      "Pages that frustrate visitors",
      "Of sessions came from AI answers",
      "See what Googlebot and AI crawlers actually request",
      "AI agents browsing like Chrome",
      "Crawlers in this log",
      "Count phone calls as leads",
      "Calls from CallRail",
      "Calls from organic search",
      "Organic calls before and after the fixes",
      "Organic calls per page",
      "See every visit from ChatGPT, Claude, Perplexity and Google, as it happens",
      "Why AI crawlers came",
      "Pages read for training but never by AI search",
      "Bing AI queries where others are cited and you aren’t",
      "Bing AI citations",
      "Crawls per visit, by AI engine days",
      "Access policy AI bots to change",
      "Access policy your robots.txt already matches what each AI bot is worth",
      "robots.txt lines",
      "Content signal for robots.txt",
      "AI crawlers got errors on these pages",
      "Pages AI crawlers read but no AI answer cites of",
      "Audited pages no AI crawler fetched in days",
      "Let AI agents ask your site directly, and see what they ask",
      "Questions no page answers: write these next",
      "Most asked",
      "Put the desk on your own domain",
      "Put these problems where your team already works",
      "Problems already in a tracker",
      "Connect GitHub Issues, GitLab, Linear, Jira, Asana, ClickUp, Trello, monday.com, Notion or HubSpot",
      "Sign in with GitLab.com",
      "Google Sheets and Looker Studio",
      "Send audits, rankings, local results and AI answers to BigQuery",
      "BigQuery export",
      "Change the key or dataset",
      "Connect BigQuery",
      "YouTube, Pinterest and marketplace listings",
      "YouTube, Pinterest and marketplaces",
      "YouTube channel",
      "Videos to link back from",
      "Videos embedded nowhere",
      "Top YouTube searches per video, last days",
      "Pinterest",
      "Etsy shop",
      "Amazon listings",
      "Audit this site each time you ship",
      "Connect"
    ]
  },
  "add-site": { names: ["Add a site", "Add all"] },
  "add-client": { names: ["Add a client", "Start an audit"] }
};

/** @type {Record<string, Holds>} */
const REPORT_TAB_HOLDS = {
  problems: {
    words: "problems issues findings errors",
    names: [
      "Fix these first points",
      "Then",
      "Nothing was checked",
      "Nothing to fix",
      "No problems match these filters",
      "Filter",
      "What we saw pages and more",
      "More details",
      "More pages",
      "The fix",
      "Comments",
      "Step by step in pages",
      "Get the fix files"
    ]
  },
  fixed: {
    words: "resolved ignored",
    names: [
      "Fixed since the last check",
      "Problems fixed since the last check, one row per problem",
      "Nothing fixed yet",
      "Ignored",
      "False alarms filtered out"
    ]
  },
  pages: {
    words: "crawl urls sitemap",
    names: [
      "Every page we checked",
      "Every page, by section",
      "Raw HTML and the loaded page",
      "Columns",
      "URLs in your sitemaps",
      "No sitemap URLs found",
      "URLs queued for browser checks",
      "Internal links, duplicates and orphan pages",
      "How each part of the site is doing",
      "Score and problems by page segment",
      "Save segments",
      "What your rules found on pages",
      "PageSpeed Insights results",
      "Load time from our browser",
      "No request timing for this page",
      "Requests, file sizes and slow files",
      "Slow requests",
      "Large files",
      "Render blockers"
    ]
  },
  history: {
    words: "score history trend over time progress compare",
    names: [
      "Score history",
      "Score over checks no change since",
      "Each check of this site, newest first",
      "No history yet",
      "Fewer or more pages affected",
      "Fixed everywhere",
      "New",
      "Group history",
      "Score up points",
      "Score down points",
      "Score unchanged since the last audit",
      "Not compared",
      "First audit of this site",
      "Fixed between these audits",
      "Fixed since last audit",
      "New between these audits",
      "New since last audit",
      "Found by new checks",
      "Other changes to titles, descriptions, H1s, canonicals and schema"
    ]
  },
  repair: {
    words: "tasks assign autopilot pull request gitlab github cms wordpress shopify webflow apply fixes",
    names: [
      "Assign, draft and track each fix",
      "Page fixes",
      "Loading this fix",
      "Export",
      "Save",
      "Approve the fixes you want made",
      "What you get",
      "Get every fix ready to ship, plus a guided repair pass",
      "Nothing here needs a Fix Pack",
      "Hand it off",
      "No priority fixes",
      "Apply the fixes in your CMS",
      "WordPress",
      "Shopify",
      "Webflow",
      "Other CMS",
      "Connect WordPress",
      "Connect Shopify",
      "Connect Webflow",
      "Connect a site on Webflow EU hosting",
      "Preview fixes",
      "Apply changes",
      "Fix es need a hand edit",
      "Autopilot",
      "Autopilot is on",
      "Autopilot is off",
      "Turn Autopilot on",
      "Turn Autopilot off",
      "What Autopilot may change",
      "Approve fixes",
      "Before you uninstall",
      "Undo every change",
      "WordPress dashboard and Google Analytics",
      "Broken addresses and site schema addresses returning",
      "Addresses visitors hit that don’t exist",
      "Redirect all to the suggested pages",
      "Your redirects",
      "Site-wide schema",
      "Add to every page",
      "Live on every page",
      "No CMS access? Ship the fixes that live in your pages HTML at the edge instead",
      "Titles, descriptions and alt text, written for you",
      "Nothing to write",
      "Start structured data from another page",
      "Templates by page type",
      "Save templates",
      "In this audit",
      "Save and approve",
      "Pages that show up but don’t get clicked",
      "Write from top searches",
      "Held back until indexing or canonicals are fixed",
      "Get the fixes as a pull request",
      "Open pull request",
      "Ghost",
      "Contentful",
      "Sanity",
      "BigCommerce",
      "Magento",
      "Strapi",
      "Storyblok",
      "Duda",
      "Payload",
      "DatoCMS",
      "Earlier merge requests",
      "Everything you need to ship the fixes",
      "Download fix files zip",
      "Questions about your audit, answered from its findings",
      "Ask",
      "Checking fields Connect",
      "Connect"
    ]
  },
  insights: {
    words: "opportunities research analysis",
    names: ["Insights", "See what your fixes change", "See the Fix Pack"]
  },
  share: {
    words: "client link pdf export send white label",
    names: [
      "Share and white-label",
      "Send this report to a client",
      "Share this report with a client",
      "More ways to share",
      "Create link",
      "Options"
    ]
  }
};

/** @type {Record<string, Holds>} */
const INSIGHT_HOLDS = {
  search: {
    words: "google search console clicks impressions",
    names: [
      "Pages that gained or lost the most clicks",
      "Pages that moved on the day vs the week before",
      "The fixes are ordered by the traffic and conversions behind them",
      "AI Overviews and AI Mode"
    ]
  },
  "update-impact": { words: "core update algorithm", names: ["Did the latest Google updates move you?"] },
  "bing-organic": {
    names: ["How your site does in Bing search", "Search", "Page", "Bing found crawl problems on pages"]
  },
  callrail: {
    words: "callrail leads",
    names: ["Count phone calls as leads", "Calls from CallRail", "Organic calls before and after the fixes"]
  },
  "consent-gap": {
    words: "cookie ga4 analytics",
    names: [
      "How many search visits does GA4 miss?",
      "GA4 is missing some of your search visits",
      "GA4 sees your search visits",
      "What the GA4 API can’t tell us"
    ]
  },
  "search-opportunities": { names: ["Where your next clicks are hiding", "Sitemaps"] },
  "content-refresh": { names: ["Pages to refresh first", "Where your search traffic lands"] },
  "quality-audit": {
    words: "eeat e-e-a-t helpful content",
    names: [
      "Content quality",
      "Helpful content score",
      "E-E-A-T profile",
      "Passages AI answers can quote",
      "Pages that don’t match the search",
      "First screen on key pages"
    ]
  },
  "buying-psychology": { names: ["Buying psychology"] },
  "content-policy": { names: ["Of rules broken", "Your own content rules"] },
  benchmark: { names: ["Competitors scores points higher", "You match or beat every competitor checked"] },
  playbook: {
    names: [
      "What brings your competitors their search traffic, and what to publish next",
      "Page groups on a competitor",
      "From",
      "Content calendar",
      "Most valuable gaps first. Each row links to the competitor page to beat."
    ]
  },
  "content-inventory": { names: ["How your busiest pages grade", "Monthly content grades"] },
  "content-score": {
    words: "content editor brief writer outline",
    names: [
      "Compare a page with the pages that outrank it",
      "Terms the competing pages use",
      "Sections they have that you don’t",
      "Pages compared",
      "Write with a live score",
      "Your briefs",
      "The brief",
      "Customise the brief",
      "Terms",
      "Outline",
      "Competing pages",
      "Fact coverage",
      "Inclusive language",
      "Search term placement",
      "Next",
      "Sections to consider",
      "Notes for the writer",
      "Link to it from",
      "AI answers for",
      "Pages AI cites instead",
      "Citations lost on this topic",
      "Earlier versions"
    ]
  },
  migration: {
    words: "redirects replatform",
    names: [
      "Move to a new site without losing traffic",
      "Build the redirect map",
      "Redirect map",
      "Before and after, page by page",
      "Old addresses and where they should redirect",
      "Live pages are missing on the new site",
      "Pages changed",
      "New pages only on the new site",
      "Add sure and likely redirects to Shopify"
    ]
  },
  ai: {
    words: "aeo geo answer engine",
    names: ["Fixes for AI search readiness", "No AI search readiness problems found"]
  },
  "brand-authority": { names: ["Brand authority", "Profiles worth adding", "What would raise it most"] },
  "fan-out": { names: ["What AI searches before it answers", "Find the follow-up searches", "Check again"] },
  growth: { names: ["Content briefs drafted", "No content briefs for this report"] },
  geo: {
    words: "llms.txt agents nlweb",
    names: [
      "Homepage basics for AI search",
      "Agents can",
      "Agents can't yet",
      "llms.txt found",
      "No llms.txt found",
      "Of tools are hard for agents to use",
      "Of tool is hard for agents to use",
      "All tools are clear to agents",
      "The only tool is clear to agents",
      "NLWeb /ask answers with schema.org",
      "NLWeb /ask answers without schema.org items",
      "No NLWeb /ask endpoint"
    ]
  },
  ranks: {
    words: "rankings positions keywords tracker",
    names: ["Where your site ranks on Google", "Your keywords", "Bring your history", "Over time", "Rankings by day"]
  },
  "rank-depth": { names: ["Google rankings", "Where each keyword ranks in Google's top 10"] },
  "keyword-trends": {
    names: ["How demand for your keywords moves", "Show as a table", "Monthly searches and your average position"]
  },
  "serp-insights": {
    words: "serp people also ask snippets",
    names: [
      "What Google shows for your keywords",
      "What Google shows for each keyword",
      "Groups by rule",
      "Dropped since the last check",
      "Moved up since the last check",
      "People also ask questions your page doesn't answer",
      "What kind of page ranks",
      "Google ranks the wrong page",
      "Our rank check vs your Search Console",
      "Keyword groups",
      "Topic clusters",
      "Group keywords and set alerts"
    ]
  },
  "ai-overviews": {
    names: ["Does Google's AI Overview cite your site?", "AI Mode answers, keyword by keyword"]
  },
  links: {
    words: "backlinks domains authority",
    names: [
      "Who links to your site",
      "Authority",
      "Backlinks",
      "Link gap",
      "Lost links",
      "Broken pages",
      "New pages",
      "You"
    ]
  },
  research: {
    words: "keyword explorer competitor research ads",
    names: [
      "Find keywords and check any site’s links",
      "Keywords rank for where you’re behind",
      "Worldwide searches",
      "Your keywords",
      "Page one for",
      "Pages about",
      "What app ranks for on",
      "What ranks for",
      "Google ads runs",
      "Top pages on",
      "In Google",
      "Traffic estimate for",
      "Domains compared"
    ]
  },
  "link-engine": {
    words: "link building outreach",
    names: [
      "Who to ask for a link next",
      "In conversation",
      "Your Google positions over time",
      "Mentions without a link",
      "Journalist requests",
      "Open the request",
      "Their reply see a suggested answer",
      "What lets the writer say yes",
      "Email",
      "Follow-ups, sent only if they don’t reply",
      "Send from",
      "Connect a mailbox to send",
      "Do-not-contact list",
      "Add to list",
      "Connect"
    ]
  },
  "data-assets": { names: ["Data worth publishing so links come to you", "Who links and what to publish"] },
  "power-links": {
    names: ["Lift pages that are almost on page one", "Preview links", "Add links"]
  },
  "post-stack": {
    words: "social syndication",
    names: [
      "Share each keyword's page on your own channels",
      "Keywords to start with",
      "Of posted",
      "Read the draft",
      "Publish in one click from your own accounts of connected",
      "Publish to",
      "Draft posts"
    ]
  },
  backlinks: {
    names: [
      "Backlink problems to fix",
      "No problems with your backlinks",
      "No problems with your imported backlinks",
      "Since your import on"
    ]
  },
  local: { names: ["Local SEO problems to fix", "Local SEO checks passed for the details you entered"] },
  "crux-history": {
    words: "core web vitals lcp inp cls",
    names: [
      "How fast real visitors find your site, week by week",
      "Field speed by site",
      "Where your Largest Contentful Paint time goes"
    ]
  },
  "rank-grid": { words: "google maps", names: ["Where your business shows on Google Maps nearby"] },
  "review-request": {
    words: "reviews ask customers",
    names: ["Ask every customer for a review", "Send it for you", "Send to customers", "Send requests"]
  },
  "local-pack": {
    words: "google maps competitors directory",
    names: [
      "What the businesses beating you on Maps have that you don't",
      "Directory listings",
      "Where your Maps rivals are listed and you aren't"
    ]
  },
  "local-depth": {
    words: "google business profile gbp reviews posts hours",
    names: [
      "Your Google profile, map share and reviews",
      "Profile status",
      "Share of local voice",
      "What your Google profile sent you",
      "Against the same months before",
      "Searches that showed your profile",
      "Ask Maps readiness",
      "Reply to reviews",
      "Post reply",
      "Answer your Google reviews",
      "Local AI answers",
      "What reviewers say",
      "Baseline and week",
      "Edit your Business Profile",
      "Holiday hours",
      "Attributes",
      "Message and menu links",
      "Book or order link",
      "Additional categories of",
      "Opening hours",
      "Locations",
      "Send to Google",
      "Google's empty",
      "Post to your Google profile",
      "Schedule post",
      "Post now"
    ]
  },
  "review-sources": {
    names: ["Reviews on other sites", "Answer reviews", "Post on"]
  },
  locations: { names: ["Your Google listings, one by one"] },
  keywords: { names: ["Keyword problems to fix", "No problems with your imported keywords"] },
  volumes: { names: ["Monthly Google searches for your keywords"] },
  ideas: { names: ["Keywords you don't target yet"] },
  "paid-ads": {
    words: "ppc google ads advertising",
    names: [
      "Paid ads readiness",
      "ChatGPT ads (OpenAI Ads)",
      "Ad account",
      "Negative keywords from your search terms",
      "Changes we can make for you",
      "Ads written for your keywords",
      "You already rank top 3 for these",
      "Worth bidding on while SEO catches up",
      "Negative keywords to add",
      "Responsive search ad draft",
      "Ads in ChatGPT answers",
      "Competitors’ ads"
    ]
  },
  platform: { names: ["Platform checks"] },
  proof: {
    words: "results goals split tests forecast",
    names: [
      "Clicks a month if these searches reach the top",
      "What your fixes did",
      "Before and after each fix",
      "Goals",
      "Save goal",
      "Split tests",
      "Start a split test"
    ]
  },
  store: {
    words: "shopping merchant product schema",
    names: ["Free Shopping listings", "How your free listings perform"]
  },
  "amazon-search": {
    names: ["Where your products show on Amazon", "Your listings and page 1, keyword by keyword"]
  },
  verticals: {
    words: "news discover jobs video",
    names: [
      "Discover and Google News",
      "Discover",
      "Google News",
      "Tell Google about job and livestream changes",
      "Google favorites button"
    ]
  },
  "visual-search": { names: ["Google Lens and Circle to Search", "From Lens and Circle to Search"] }
};

/** @type {Record<string, Holds>} */
const SHARE_HOLDS = {
  summary: {
    names: ["Client summary", "How this site compares", "Add what you did lately"]
  },
  proposal: {
    words: "quote price",
    names: ["SEO repair plan", "Make a proposal", "Fixes in scope", "Create proposal", "What your client sees"]
  },
  branding: { words: "white label logo colours agency name", names: [] },
  domain: { words: "white label cname dns", names: [] },
  badge: { words: "widget embed", names: ["Show off your score", "Get my score badge"] }
};

/** @type {Record<string, Holds>} */
const AI_HOLDS = {
  scores: {
    names: ["Over time", "by check", "Named in answers over the last checks", "By area", "Top questions, checked daily"]
  },
  competitors: {
    names: [
      "Share of voice",
      "How strongly answers recommend each brand",
      "Where each site sits in the answers source lists",
      "Google rank and AI answers, by topic"
    ]
  },
  sources: {
    names: [
      "Sites the answers cite most",
      "Where to get cited, best value first",
      "Do other sites back up what you say?",
      "What the ChatGPT app did behind its answers",
      "Your pages it read but didn't cite",
      "Competitor pages it read but didn't cite",
      "Searches it ran",
      "Where ChatGPT stops for each question"
    ]
  },
  next: {
    names: [
      "Your products in AI answers",
      "Coding agents",
      "What helps agents pick you: of",
      "You and your rivals",
      "Each task",
      "How answers talk about you",
      "What answers get wrong",
      "Citations lost since the last check",
      "Forum threads AI cites",
      "Your spot on the lists AI cites",
      "Page types the answers cite",
      "Community and social sources cited",
      "How steady inclusion is",
      "By persona and place",
      "Draft reply",
      "Check before you post",
      "Draft to win it back",
      "Tone by engine",
      "Topics where answers judge you most harshly",
      "Every topic, you and your competitors",
      "What drives negative opinions"
    ]
  },
  followups: { names: ["Questions about your brand", "Questions people ask"] },
  demand: {
    names: [
      "How often people ask AI",
      "AI searches a month in your market",
      "Mentions won and lost",
      "Look up any brand in AI answers",
      "Look it up",
      "Question types branded or not and intent"
    ]
  },
  answers: { names: ["Each question, per engine", "What each engine answered", "Answers"] },
  settings: { words: "brand name prompts", names: ["Local business optional", "AI engines to ask", "Save"] },
  add: { words: "new site brand", names: ["Start tracking"] }
};

/** @type {Record<string, Holds>} */
const SITE_TAB_HOLDS = {
  overview: { names: ["Fix next", "Every page, by section"] },
  reports: { names: [] },
  pages: { names: ["Every page, by section"] },
  settings: {
    words: "delete domain schedule",
    names: [
      "Weekly checks",
      "Verify that you own it",
      "Remove this site",
      "Large crawl",
      "Easiest: paste a tag into your homepage",
      "Or: DNS TXT record",
      "Or: file on your site",
      "Verify"
    ]
  }
};

/** @typedef {{ id: string, label: string, hint: string, path?: string, keywords: string, names: string[],
 *   run?: () => void }} Place */

/** @param {string} id @param {string} label @param {string} hint @param {string} path @param {Holds} [holds]
 * @returns {Place} */
const place = (id, label, hint, path, holds = {}) => ({
  id,
  label,
  hint,
  path,
  keywords: holds.words || "",
  names: holds.names || []
});

/** @param {{ report: string, onReport: boolean, site: string, agency: boolean }} where the address of the report on screen or the newest
 *   one, "" for an account with none; whether that report is on screen; the address of the one site, "" otherwise;
 *   whether the account has the Agency Workspace
 * @returns {Place[]} every place the search can open beyond the sections and tabs already listed */
export function searchPlaces({ report, onReport, site, agency }) {
  const inReport = (tail) => (report ? `${report}${tail}` : "/beta/reports");
  const reportHint = onReport ? "This report" : report ? "Latest report" : "Reports";
  return [
    ...(onReport
      ? []
      : Object.entries(REPORT_TABS).map(([key, label]) =>
          place(
            `section-report-${key}`,
            label,
            reportHint,
            inReport(key === "problems" ? "" : `#${key}`),
            REPORT_TAB_HOLDS[key]
          )
        )),
    place("section-report-actions", "Report actions", reportHint, inReport(""), {
      words: "download fix files zip export share rerun",
      names: [
        "Download fix files",
        "Download fix files zip",
        "Get the fix files",
        "Download PDF",
        "Download brief",
        "Check again",
        "This list",
        "Export",
        "Copy client link",
        "Keep it this way",
        "Where the problems are",
        "Pages by section"
      ]
    }),
    place("section-report-unlock", "Unlock the fixes", reportHint, inReport(""), {
      words: "fix pack buy pay",
      names: [
        "Unlock all fixes",
        "Pages",
        "Score after the first fixes",
        "Score after the first 3 fixes",
        "We found no problems on",
        "We found problems on",
        "Fix the critical problems on",
        "Problems found, locked until you unlock the fixes"
      ]
    }),
    ...Object.entries(INSIGHT_TOOLS).map(([key, { label }]) =>
      place(
        `section-insight-${key}`,
        label,
        onReport ? "Insights" : reportHint,
        inReport(`#insight-${key}`),
        INSIGHT_HOLDS[key]
      )
    ),
    ...Object.entries(SHARE_PANELS)
      .filter(([key]) => agency || key === "badge")
      .map(([key, label]) =>
        place(`section-share-${key}`, label, "Share", inReport(`?panel=${key}#share`), SHARE_HOLDS[key])
      ),
    ...Object.entries(AI_VIEWS).map(([key, label]) =>
      place(`section-ai-${key}`, label, "AI visibility", `/beta/ai-visibility?view=${key}`, AI_HOLDS[key])
    ),
    ...SITE_TABS.filter(([key]) => key !== "connections").map(([key, label]) =>
      place(
        `section-sitetab-${key}`,
        `Site ${label.toLowerCase()}`,
        site ? "Sites" : "Pick a site",
        site ? `${site}#${key}` : "/beta/sites",
        SITE_TAB_HOLDS[key]
      )
    ),
    place("section-fix-packs", "Fix packs", "Reports", "/beta/reports?tab=fixpacks", {
      words: "fix pack orders delivery purchases",
      names: ["Fix Packs", "No fix packs yet"]
    })
  ];
}

/** @type {Holds} what the Clients page draws for an account without the Agency Workspace */
const CLIENTS_LOCKED = { names: ["Clients", "Run your agency from one place", "See Agency Workspace"] };

/** @param {{ id: string, keywords?: string, names?: string[] }[]} items
 * @param {{ look: boolean, agency: boolean }} account look: whether the new look draws Appearance inside General
 * @returns the items, each with the words and names this catalogue adds to it */
export function withNames(items, { look, agency }) {
  /** @type {Holds | undefined} */
  const general = look ? { names: [...EXISTING["section-settings-general"].names, ...APPEARANCE] } : undefined;
  return items.map((item) => {
    const tab = String(item.id).startsWith("tab-") ? REPORT_TAB_HOLDS[String(item.id).slice(4)] : undefined;
    const holds =
      tab ||
      (item.id === "section-settings-general" && general) ||
      (item.id === "section-agency" && !agency && CLIENTS_LOCKED) ||
      (String(item.id).startsWith("section-site-connections") && EXISTING["section-site-connections"]) ||
      EXISTING[item.id];
    return holds
      ? {
          ...item,
          keywords: [item.keywords, holds.words].filter(Boolean).join(" "),
          names: [...(item.names || []), ...(holds.names || [])]
        }
      : item;
  });
}
