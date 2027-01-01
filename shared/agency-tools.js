export const AGENCY_TOOLS_PATH = "/best-seo-tools-for-agencies";

export const AGENCY_TOOLS_CHECKED = "2026-12-24";

export const AGENCY_TOOLS_LEFT_OUT = ["Screaming Frog"];

export const AGENCY_TOOLS = [
  {
    name: "Ahrefs",
    bestFor: "Keyword, backlink and competitor research",
    entry: "Lite at $129 a month for 1 user, per its pricing page.",
    url: "https://ahrefs.com/",
    vsSlug: "ahrefs-site-audit",
    suits:
      "Agencies whose daily work is keyword research, backlink analysis and competitor research, with a site audit in the same subscription.",
    startsAt:
      "Ahrefs' pricing page lists Lite at $129 a month with 1 user, and up to 2 more users at $40 a month each. Ahrefs Free costs nothing for sites you verify, according to its Ahrefs Free page.",
    theyWin: [
      "Its own web index: backlink, keyword and traffic data that SEO Fix Kit does not have.",
      "Keyword research, rank tracking and AI prompt tracking in the same subscription, according to its pricing page.",
      "Unlimited verified projects on every plan, and a free plan for sites you verify.",
      "Report Builder turns Ahrefs data into PDF reports that clients can read without an Ahrefs login."
    ],
    weWin: [
      "Each problem comes with the fix written out, and a rerun confirms it on the live page. Ahrefs' Site Audit page describes fixing instructions and exports to send to your developers.",
      "Agency Workspace includes 10 team seats. Ahrefs' plans include 1 user, with extra users billed each month.",
      "Every audited page is loaded in a real browser and compared with its raw HTML, with the evidence for each problem.",
      "Client reports, share links and PDFs carry your logo, colours and domain."
    ],
    sources: [
      { label: "pricing page", url: "https://ahrefs.com/pricing", checked: "2026-12-24" },
      { label: "Ahrefs Free page", url: "https://ahrefs.com/webmaster-tools", checked: "2026-12-24" },
      { label: "Site Audit page", url: "https://ahrefs.com/site-audit", checked: "2026-12-24" },
      { label: "Report Builder page", url: "https://ahrefs.com/report-builder", checked: "2026-12-24" }
    ]
  },
  {
    name: "AgencyAnalytics",
    bestFor: "Cross-channel client reporting",
    entry: "$20 per client a month, billed annually, per its pricing page.",
    url: "https://agencyanalytics.com/",
    vsSlug: "agencyanalytics",
    suits:
      "Agencies whose main job is cross-channel client reporting: SEO, ads, social and more in white-labelled dashboards and reports.",
    startsAt:
      "AgencyAnalytics' pricing page lists its core plan at $20 per client a month, billed annually, with volume pricing for agencies managing 25 or more clients.",
    theyWin: [
      "90+ marketing integrations and unlimited reports and dashboards for every client, according to its pricing page.",
      "A white-labelled client portal with your logo, colours, custom domain and custom email on its core plan.",
      "Unlimited staff and client users, according to its pricing page.",
      "Report scheduling, approvals, roll-up reports and AI summaries, plus MCP access from ChatGPT and Claude."
    ],
    weWin: [
      "A technical SEO audit that loads every page in a real browser and shows the evidence for each problem.",
      "Each fix is written out and confirmed by a rerun, so the client report shows what was fixed, not only metrics.",
      "A lead-capture audit widget that runs a real check on a visitor's own site.",
      "One plan covers up to 25 client sites, rather than a price for each client."
    ],
    sources: [{ label: "pricing page", url: "https://agencyanalytics.com/pricing", checked: "2026-12-24" }]
  },
  {
    name: "Alli AI",
    bestFor: "Site-wide changes on many client sites, on any platform",
    entry: "Business at $299 a month for 5 sites, per its pricing page.",
    url: "https://www.alliai.com/",
    vsSlug: "alli-ai",
    suits:
      "Agencies that want one install to apply SEO and AI search changes across many client sites on any platform, and to resell it under their own brand.",
    startsAt:
      "Alli AI's pricing page lists Business at $299 a month billed monthly, or $2,990 billed annually, for 5 sites and 5 team members. The same pricing page lists Agency at $599 a month for 15 sites and 15 team members.",
    theyWin: [
      "Site-wide rules: its home page says a rule written once goes live on every page it fits, on one site or on every client site you run.",
      "Any platform: its pricing page names WordPress, Shopify, Wix, Squarespace, Webflow and any site that can add one line of code.",
      "Pre-rendering for 200+ AI bots and a live monitor of AI bot traffic, on every plan.",
      "A 10-day free trial and a 30-day money-back guarantee, according to its pricing page."
    ],
    weWin: [
      "Each audited page is rendered in a real browser next to its raw HTML, so JavaScript false alarms are ruled out and shown as such.",
      "A rerun marks every fix fixed, still open, new or regressed, so the client sees the proof.",
      "A one-time Fix Pack unlocks a single client report, for clients who don't want another subscription.",
      "Agency Workspace takes up to 25 client sites and 10 team seats on one plan."
    ],
    sources: [
      { label: "pricing page", url: "https://www.alliai.com/pricing", checked: "2026-12-24" },
      { label: "home page", url: "https://www.alliai.com/", checked: "2026-12-24" }
    ]
  },
  {
    name: "Search Atlas",
    bestFor: "One suite for SEO, content, links and ads",
    entry: "Starter at $99 a month for 1 project, per its pricing page.",
    url: "https://searchatlas.com/",
    vsSlug: "search-atlas-otto",
    suits:
      "Agencies that want one suite for SEO, content, link building, AI visibility and ads, with on-page fixes deployed by its OTTO tool.",
    startsAt:
      "Search Atlas's pricing page lists Starter at $99 a month billed monthly for 1 project, 1 seat and 1 site powered by OTTO. The same pricing page lists white-label dashboards and reporting from its $399-a-month Pro plan, which has 4 seats, and 20% off for annual billing.",
    theyWin: [
      "One suite: its pricing page lists OTTO next to content writing, rank tracking, AI visibility tracking and, from Growth up, Meta and Google ad tools.",
      "Its OTTO page says fixes ship through a Cloudflare Worker or native connectors for WordPress, HubSpot, Webflow, Shopify, Contentful and Duda.",
      "OTTO runs on autopilot or in an approval mode, and its OTTO page says every optimisation stays live even after cancellation.",
      "Client portals and branded dashboards on its Agency plan, according to its pricing page."
    ],
    weWin: [
      "Every audited page is loaded in a real browser and compared with its raw HTML, with the evidence for each problem.",
      "A rerun after each fix gives the client a before-and-after record of what changed on the live page.",
      "White-label client reports and 10 team seats come in one plan, Agency Workspace.",
      "A focused tool: you pay for the technical audit and its fixes, not a content, links and ads suite."
    ],
    sources: [
      { label: "pricing page", url: "https://searchatlas.com/pricing/", checked: "2026-12-24" },
      { label: "OTTO page", url: "https://searchatlas.com/otto-seo/", checked: "2026-12-24" }
    ]
  },
  {
    name: "SE Ranking",
    bestFor: "Research and rank tracking at a lower entry price",
    entry: "Core at $129 a month for 10 projects, per its pricing page.",
    url: "https://seranking.com/",
    vsSlug: "se-ranking",
    suits:
      "Agencies that want rank tracking, research and a website audit at a lower entry price, with white-label reporting and client seats as an add-on.",
    startsAt:
      "SE Ranking's pricing page lists Core at $129 a month billed monthly, for 10 projects and 1 manager seat. The same pricing page lists the Agency Pack, with white label for the platform and reporting and 30 client seats, at $69 a month, billed annually only.",
    theyWin: [
      "Rank tracking, keyword and backlink research and a website audit in one plan, according to its pricing page.",
      "AI visibility tracking across 5 AI engines on every plan, according to its pricing page.",
      "Its Agency Pack adds a white-labelled platform, client seats, unlimited scheduled reports and a lead generator.",
      "A free 14-day trial with no credit card, according to its pricing page."
    ],
    weWin: [
      "Each problem comes with the fix written out, and a rerun confirms it on the live page.",
      "Agency Workspace includes 10 team seats. SE Ranking's Core plan includes 1 manager seat, with extra seats sold separately.",
      "Every audited page is loaded in a real browser and compared with its raw HTML, with the evidence for each problem.",
      "White-label client reports come in the plan itself, billed monthly, not as an annual-only add-on."
    ],
    sources: [{ label: "pricing page", url: "https://seranking.com/subscription.html", checked: "2026-12-24" }]
  },
  {
    name: "Semrush",
    bestFor: "Keyword, competitor and AI search research",
    entry: "SEO plan at $139 a month for 5 websites, per its pricing page.",
    url: "https://www.semrush.com/",
    vsSlug: "semrush-site-audit",
    suits:
      "Agencies that want keyword, competitor and AI search research, rank tracking and a site audit in one platform, with white-label reports as an add-on.",
    startsAt:
      "Semrush's pricing page lists its SEO plan at $139 a month billed monthly, for 5 websites and 500 tracked keywords. The same pricing page lists extra users from $45 a month, and branding and white-labelling in a $20-a-month Pro Report add-on.",
    theyWin: [
      "Keyword research, competitor analysis, position tracking and a site audit in one platform, according to its pricing page.",
      "AI visibility tracking, with daily prompt tracking from its Starter plan up, according to its pricing page.",
      "A free plan with no credit card, and a 7-day free trial of paid plans, according to its pricing page.",
      "Reports with branding and white-labelling, delivery at a set time and sharing by link, as a paid add-on."
    ],
    weWin: [
      "Each problem comes with the fix written out, and a rerun confirms it on the live page.",
      "Agency Workspace includes 10 team seats and white-label client reports in the plan. Semrush's pricing page sells extra users and white-label reports as add-ons.",
      "Every audited page is loaded in a real browser and compared with its raw HTML, with the evidence for each problem.",
      "Up to 25 client sites on one plan. Semrush's entry plan monitors 5 websites."
    ],
    sources: [{ label: "pricing page", url: "https://www.semrush.com/pricing/seo-ai-search/", checked: "2026-12-24" }]
  }
];
export const SEO_FIX_KIT_ENTRY = {
  name: "SEO Fix Kit",
  bestFor: "Technical audits, proven fixes and client reports under your brand",
  suits:
    "Agencies that look after up to 25 client sites, mostly need the technical audit and its fixes, and want proof each fix worked in a report under their own brand.",
  strengths: [
    "Every audited page is loaded in a real browser and compared with its raw HTML, and each problem shows its evidence.",
    "Each fix is written out, applied only once you approve it, and confirmed by a rerun of the live page.",
    "Agency Workspace: up to 25 client sites and 10 team seats, with your logo, colours and domain on client reports, share links and PDFs.",
    "The lead-capture audit widget and an agency API come with Agency Workspace, and a one-time Fix Pack unlocks a single report."
  ],
  gaps: [
    "No backlink index or keyword database of its own: Ahrefs is far ahead there.",
    "No content writing, link building or ad tools: Search Atlas covers those in one suite.",
    "Agency Workspace stops at 25 client sites and 10 seats on one plan; past that, you email us."
  ]
};
