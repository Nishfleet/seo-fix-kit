export const COMPARISONS = [
  {
    slug: "ahrefs-webmaster-tools",
    rival: "Ahrefs Webmaster Tools",
    rivalUrl: "https://ahrefs.com/webmaster-tools",
    summary:
      "Ahrefs Webmaster Tools is free for sites you verify and gives you Ahrefs' site audit and a view of your backlinks from its own index. SEO Fix Kit renders every page in a real browser, shows the evidence behind each problem, and ships the fix.",
    theyWin: [
      "Free for verified sites, with no purchase at all.",
      "Backlink data from Ahrefs' own live crawler, much larger than Common Crawl's monthly graph.",
      "Keyword data from Ahrefs' database across the rest of the Ahrefs suite, if you pay for it."
    ],
    weWin: [
      "Every audited page is loaded in Chromium and compared with its raw HTML, so JavaScript sites don't get false alarms and AI-crawler blind spots show up.",
      "Each problem comes with its fix: code to paste, a GitHub pull request, or a previewed WordPress, Shopify or Webflow change you can undo.",
      "A rerun proves what got fixed, with a before-and-after record.",
      "AI answer readiness checks, plus citation tracking across ChatGPT, Claude, Gemini and Perplexity on Pro.",
      "A one-time Fix Pack for a single report, with no subscription needed."
    ],
    bestFor:
      "Use Ahrefs Webmaster Tools if you want a free monthly health check and its backlink index. Use SEO Fix Kit when you want the problems fixed and proven fixed, or your site relies on JavaScript."
  },
  {
    slug: "semrush-site-audit",
    rival: "Semrush Site Audit",
    rivalUrl: "https://www.semrush.com/siteaudit/",
    summary:
      "Semrush Site Audit is part of the Semrush suite: a large set of checks alongside keyword, competitor and advertising research. SEO Fix Kit focuses on finding real problems with browser evidence, then fixing and re-checking them.",
    theyWin: [
      "Semrush's own keyword, traffic and competitor databases in the same tool.",
      "Advertising, content marketing and social tools in one subscription.",
      "A long track record and a large set of integrations."
    ],
    weWin: [
      "Real-browser rendering of every audited page, with false positives ruled out and shown as such.",
      "Fixes delivered as files, a GitHub pull request or a previewed CMS change, then a rerun that confirms them.",
      "No monthly subscription needed: a one-time Fix Pack unlocks one report.",
      "AI answer readiness and multi-engine AI citation tracking built in.",
      "Uses your own Search Console, GA4 and Bing data to rank fixes by the traffic behind them."
    ],
    bestFor:
      "Pick Semrush if you need its keyword and competitor databases every day. Pick SEO Fix Kit if you mainly need a site that's technically right and want the fixes done."
  },
  {
    slug: "screaming-frog",
    rival: "Screaming Frog SEO Spider",
    rivalUrl: "https://www.screamingfrog.co.uk/seo-spider/",
    summary:
      "Screaming Frog SEO Spider is a desktop crawler for SEO specialists: free up to 500 URLs, with a yearly licence (£199 on its pricing page) for unlimited crawling and advanced features. SEO Fix Kit runs in the cloud and is built for site owners who want answers and fixes, not a spreadsheet.",
    theyWin: [
      "Unlimited crawl size on your own machine with a licence.",
      "Deep configuration for specialists: custom extraction, crawl comparison, many exports.",
      "Runs offline and inside private networks."
    ],
    weWin: [
      "Nothing to install: audits run in the cloud and keep running on a schedule.",
      "Plain-language findings with evidence, ranked by the traffic behind each page when Search Console is connected.",
      "Fixes as code, a GitHub pull request or a previewed CMS change, and a rerun that proves them.",
      "AI answer readiness, AI citation tracking, backlinks and keyword data in the same report.",
      "White-label client reports and an audit widget on Agency Workspace."
    ],
    bestFor:
      "Choose Screaming Frog if you are an SEO specialist who wants full control on your desktop. Choose SEO Fix Kit if you want the problems explained and fixed without learning a crawler."
  }
];

export const CHANGELOG = [
  {
    date: "2026-12-05",
    items: [
      "Your Search Console in Claude Code, Cursor and Codex: one command, sign in in the browser, no Google Cloud setup. Striking distance, CTR leaks, unindexed pages and more, fixed against your codebase.",
      "Search Console reports now find comparison searches (vs, alternatives, switch from) and unanswered questions, with a page outline or FAQ fix for each."
    ]
  },
  {
    date: "2026-12-04",
    items: [
      "Security checks: SSL certificate expiry, SPF and DMARC, exposed .git and .env files, Content-Security-Policy, cookie flags, vulnerable JavaScript libraries and security.txt.",
      "Speed checks: server response time, compression, cache lifetimes, HTTP/2, web fonts, oversized images and lazy loading.",
      "Merchant listing fields on Product schema, page language, analytics tags and WCAG 2.2 tap targets.",
      "Visits from ChatGPT, Perplexity, Gemini, Copilot and Claude in the Google Analytics panel.",
      "Status page history for the last 90 days, with an incident feed.",
      "Install from the Shopify App Store with Shopify Billing, a WordPress.org-ready plugin, and the MCP server in the official MCP Registry.",
      "Terms for Pro and Agency Workspace, a data processing agreement, and a privacy policy that names every processor."
    ]
  },
  {
    date: "2026-12-03",
    items: [
      "Audits fetch raw HTML first and render only the pages that need a browser: a 300-page audit went from 49 to 15 seconds.",
      "Up to 20 audits at once with a fair share per customer, and 1,000-page audits that resume across runs.",
      "Backlinks with anchor text from Common Crawl, an authority score and the link gap against competitors.",
      "Google rank tracking, keyword difficulty and keyword ideas in paid reports.",
      "Manage, cancel and download invoices for your plan."
    ]
  },
  {
    date: "2026-12-02",
    items: [
      "Fix Pack delivery runs itself: re-audits every 3 days and a before-and-after proof email.",
      "An MCP server and a page-check API, with custom extraction rules for audits.",
      "GitHub fix pull requests that edit your site's own templates.",
      "Backlinks from your own Bing Webmaster Tools on every audit.",
      "Standard audits start without DNS checks; connecting Search Console or your CMS verifies the site."
    ]
  },
  {
    date: "2026-12-01",
    items: [
      "One-click CMS fixes for WordPress, Shopify and Webflow, previewed first and undoable.",
      "Search Console, GA4 and Bing Webmaster Tools connections that rank fixes by traffic.",
      "AI visibility tracking across ChatGPT, Claude, Gemini and Perplexity."
    ]
  }
];

export const DOC_SECTIONS = [
  {
    id: "start",
    title: "Run your first audit",
    body: [
      "Check one page free at /check, with no account. To audit a whole site, sign in with the email link and enter the site's address; standard audits of up to 10 pages start straight away.",
      "Bigger audits need proof that you own the site. Connecting Search Console or your CMS proves it automatically; otherwise add the DNS record or meta tag the app shows you.",
      "A report is ready in about a minute for small sites. You get an email when it finishes."
    ]
  },
  {
    id: "report",
    title: "Read a report",
    body: [
      "The score starts at 100 and loses points for each problem, more for critical ones. Repeats of the same template problem count less, so one bad template doesn't sink the score.",
      "Each finding shows why it matters, the evidence from the page, the fix and how to check it worked. Findings the browser ruled out are listed as false alarms, so you know they were checked.",
      "With Search Console or GA4 connected, fixes on pages that bring clicks and sales come first."
    ]
  },
  {
    id: "fixes",
    title: "Ship the fixes",
    body: [
      "Download the fix files: a checklist, a tracker CSV, per-page code, sitemap and robots.txt changes, and an AI prompt for your developer.",
      "Connect GitHub to get a pull request against your site's templates, or connect WordPress, Shopify or Webflow to apply a previewed change you can undo.",
      "After the fixes ship, rerun the audit. The repair queue marks each item fixed only when the rerun confirms it."
    ]
  },
  {
    id: "connect",
    title: "Connect your data",
    body: [
      "Google: Search Console and GA4, read-only. Bing Webmaster Tools: with an API key from Bing. GitHub: the SEO Fix Kit GitHub App on the repositories you choose.",
      "Disconnect any of them from Sites in your account. Disconnecting Google also revokes access at Google."
    ]
  },
  {
    id: "plans",
    title: "Plans and billing",
    body: [
      "The audit is free and shows the score and problem counts. A Fix Pack unlocks one report. Pro unlocks every report and adds weekly re-audits, AI visibility, keyword and rank data. Agency Workspace adds client branding, report domains, the audit widget and 25 client sites.",
      "Manage, cancel or download invoices under Billing. The terms page has the refund rules."
    ]
  },
  {
    id: "api",
    title: "API and MCP",
    body: [
      "Create an API key under Developers in your account and send it as Authorization: Bearer <key>.",
      "POST /v1/page-check checks one page. POST /v1/audits starts a site audit; GET /v1/audits/{id}, /issues and /report read it. GET and PATCH /v1/audits/{id}/repair-queue manage the repair queue. GET /v1/links returns authority, referring domains and the link gap. GET /v1/looker/audits returns flat score rows per site for dashboards.",
      "Webhooks: audit.completed, audit.failed and the repair_action.* lifecycle events, signed with an HMAC header.",
      "MCP: run claude mcp add --transport http seofixkit https://seofixkit.com/mcp (or add the URL in Cursor, Codex or Windsurf) and sign in in the browser. No API key and no Google Cloud setup. npx skills add seofixkit.com installs the matching skill.",
      "With Search Console connected, the gsc_ tools find striking-distance pages, CTR leaks, comparison and question searches, cannibalization and unindexed pages, so your coding agent can fix them in your codebase. The same data is at /v1/search-console/*.",
      "Without a paid plan, results are a teaser: the score and problem counts by area and severity."
    ]
  }
];
