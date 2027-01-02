import { CRAWL_DEPTH_TIERS } from "./crawl-depth.js";
import { KEYWORD_VOLUME_CAPS } from "./keyword-volume.js";
import { BETA_AGENCY_LIMITS, FIX_PACK_RERUN_SENTENCE, PAID_AGENCY_LIMITS, PAID_MONITOR_LIMIT } from "./offers.js";
import { RANK_TRACKING_CAPS } from "./rank-tracking.js";
import { EXPLORE_DAILY_ANSWERS } from "./ai-visibility-depth.js";
import { DAILY_DEPTH, RANK_ADDON_DAILY, SEARCH_CONSOLE_MOVE, rankPlan } from "./rank-plan.js";

const TIER = Object.fromEntries(CRAWL_DEPTH_TIERS.map((tier) => [tier.id, tier]));
/** @param {number} count */
const pages = (count) => count.toLocaleString("en-US");

export const HELP_CATEGORIES = [
  { id: "start", title: "Getting started", description: "Add a site, prove you own it and run your first audit." },
  { id: "report", title: "Reports", description: "Read the score, share it with a client and export it." },
  { id: "fixes", title: "Ship the fixes", description: "Fix files, GitHub pull requests, CMS changes and reruns." },
  { id: "connect", title: "Connect your data", description: "Google, Bing, ads accounts, alerts and monitoring." },
  { id: "growth", title: "Rankings, links and AI search", description: "Track keywords, backlinks and AI answers." },
  {
    id: "local",
    title: "Local businesses",
    description: "Maps rankings, your Business Profile, and getting and answering reviews."
  },
  { id: "agency", title: "Agencies", description: "White label, report domains, the audit widget and teammates." },
  {
    id: "plans",
    title: "Plans and billing",
    description: "What each plan unlocks, invoices, cancelling and refunds."
  },
  { id: "api", title: "API, webhooks and MCP", description: "Automate audits from code, Zapier or your AI assistant." }
];

const UPDATED = "2026-12-05";

export const HELP_ARTICLES = [
  {
    slug: "first-audit",
    category: "start",
    title: "Run your first audit",
    summary: "Check one page free, or sign in and audit a whole site in about a minute.",
    keywords: [
      "create report",
      "new audit",
      "start audit",
      "start a scan",
      "check my website",
      "run audit",
      "start",
      "begin",
      "new",
      "scan",
      "crawl",
      "check"
    ],
    steps: [
      "To check a single page with no account, open [Check one page](/check) and paste its address.",
      "To audit a site, [sign in](/beta) with the link or the 6-digit code from the email. Nothing to install, no password. See [Sign in and keep your account safe](/docs/sign-in).",
      `Enter the site's address and start the audit. A ${TIER.quick.label} of up to ${TIER.quick.pages} pages starts straight away, even before you prove you own the site.`,
      "Small sites finish in about a minute. You get an email when the report is ready."
    ],
    body: [
      { heading: "Bigger audits" },
      `${TIER.site.label}s (${TIER.site.pages} pages) and ${TIER.deep.label.toLowerCase()}s (${pages(TIER.deep.pages)} pages), competitor comparisons, keywords, custom extraction and password-protected staging sites need a site you have verified. See [Verify that you own a site](/docs/verify-site).`,
      "Audits are rate limited per account and per site. If you hit a limit, the app tells you when you can start the next one.",
      { heading: "What you see without a plan" },
      "The free audit shows the site's score and names every problem it found, by area and severity. A Fix Pack, Pro or Agency Workspace unlocks the pages, evidence and fix for each one. See [Plans and what they unlock](/docs/plans)."
    ],
    related: ["verify-site", "read-report", "plans"]
  },
  {
    slug: "sign-in",
    category: "start",
    title: "Sign in and keep your account safe",
    summary:
      "Sign in with the email link, the 6-digit code or a passkey, sign out other devices and change your sign-in email.",
    keywords: [
      "email didn't arrive",
      "not receiving email",
      "no email",
      "never got the email",
      "code not received",
      "code not arriving",
      "magic link expired",
      "link expired",
      "can't log in",
      "cannot sign in",
      "login email",
      "log out",
      "reset password",
      "change password",
      "forgot password",
      "two factor",
      "sign in",
      "log in",
      "login",
      "code",
      "magic link",
      "passkey",
      "face id",
      "touch id",
      "sign out",
      "sessions",
      "change email",
      "password",
      "2fa",
      "authentication"
    ],
    steps: [
      "Open [sign in](/beta), type your email and click **Email me a sign-in link**. New emails get a free account.",
      "Open the email and click the link, or type its 6-digit code on the sign-in page.",
      "That's it. There's no password to remember."
    ],
    body: [
      { heading: "Use the code on another device" },
      "The code helps when the email is on your phone but you're signing in on a laptop, or in the installed app. On the sign-in page, type your email and click **I have a code**. The code box opens straight away, without sending another email. After signing up on the homepage, click **Enter the code instead**.",
      "Any code from the last 15 minutes works, even if you asked for another email since. Each code works once, and signing in cancels every other code and link we sent you. After 3 wrong tries a code stops working; ask for a new one.",
      "Nothing arrived? Check spam, then click **Resend link** on the sign-in page.",
      { heading: "Passkeys" },
      "A passkey signs you in with Face ID, Touch ID, Windows Hello or your phone, with no email. Add one under **Billing**, **Sign-in and security**, **Passkeys**, then choose **Sign in with a passkey** next time. Add one on each device you use. The email link keeps working too, except for opening a team workspace whose owner requires a passkey.",
      { heading: "Sign out other devices" },
      `**Billing**, **Sign-in and security**, **Where you're signed in** lists every browser and app that's signed in. Sign out one, sign out all the others, or **Sign out everywhere**. A sign-in lasts 7 days unless you sign out.`,
      { heading: "Change your sign-in email" },
      "Under **Billing**, **Sign-in email**, enter the new address. We email a confirmation link to it, and nothing changes until you open it. Your reports, sites, plan, teammates and connections move with you.",
      { heading: "Work accounts and locked networks" },
      "Agency teams can sign in with Google Workspace or Microsoft, and require it for their domain. See [Sign in with Google Workspace or Microsoft](/docs/company-sso). To allow sign-ins only from your office or VPN, see [Only allow sign-ins and API keys from approved networks](/docs/ip-allowlist)."
    ],
    related: ["first-audit", "company-sso", "ip-allowlist", "delete-account"]
  },
  {
    slug: "verify-site",
    category: "start",
    title: "Verify that you own a site",
    summary:
      "Prove ownership with a meta tag, a DNS record or a file, or automatically by connecting Search Console or your CMS.",
    keywords: ["verification", "ownership", "dns", "txt", "meta tag", "claim", "domain", "dns txt"],
    steps: [
      "Open **Sites** in the app and add the domain under **Add a site**.",
      "Under **Your sites**, open the site's verification steps and pick one method.",
      "Add the record, then click **Verify**."
    ],
    body: [
      { heading: "The three methods" },
      {
        list: [
          '**Meta tag** (easiest): add `<meta name="seofixkit-site-verification" content="YOUR-TOKEN" />` to your homepage\'s head.',
          "**DNS TXT record** on `_seofixkit.yourdomain.com` with the value `seofixkit-site-verification=YOUR-TOKEN`.",
          "**File** at `/.well-known/seofixkit.txt` containing the same value."
        ]
      },
      "The app shows your token. example.com and www.example.com count as the same site.",
      { heading: "Verify automatically" },
      "Connect Google with a Search Console property for the site, or connect the site's WordPress, Shopify or Webflow, and the site counts as verified with no record to add.",
      {
        note: "Not verified yet? Leave the record in place. We keep checking in the background, so DNS that is slow to update still goes through."
      },
      `Verified sites unlock crawls of up to ${pages(TIER.deep.pages)} pages and weekly checks.`
    ],
    related: ["first-audit", "google-search-console", "add-sites-in-bulk"]
  },
  {
    slug: "crawler",
    updated: "2026-12-10",
    category: "start",
    title: "Let SEO Fix Kit through your firewall or bot protection",
    seoTitle: "SEO Fix Kit's crawler: user agents and allow rules",
    summary:
      "Every user agent we send, how we treat robots.txt, and the Cloudflare rule that lets audits through a bot check.",
    keywords: [
      "403 error",
      "blocking",
      "bot",
      "crawler",
      "user agent",
      "firewall",
      "waf",
      "allowlist",
      "whitelist",
      "cloudflare",
      "bot check",
      "blocked",
      "403",
      "challenge"
    ],
    body: [
      "If a firewall, CDN or bot check answers our requests instead of your page, the audit and the free tools can't read it. The report then says **Plain requests can't read this page** or **A bot challenge stopped some of our link checks**. Allow our user agents below, then rerun the audit.",
      { heading: "Our user agents" },
      "Every request we make for you names itself with one of these tokens. Match on the token, not the full string, because the version number changes.",
      {
        list: [
          "`SEOFixKit`: audits, rendered-page checks, content scores, migration checks and key page monitoring.",
          "`SEOFixKitTools`: the free tools on [seofixkit.com/tools](/tools).",
          "`SEOFixKitBot`: the backlink crawler, which checks that links to your site are still live, and link-building checks on other sites.",
          "`SEOFixKitVerifier` and `SEOFixKit-Verify`: checks that a fix went live, and that your ownership tag or file is in place.",
          "`SEOFixKitUptime`: uptime and certificate expiry checks.",
          "`SEOFixKit-LeadFinder`: the agency lead finder, which reads a prospect's home page once.",
          "`SEOFixKit-Webhooks`: the webhooks we send to your own endpoints."
        ]
      },
      "If you changed **User agent** in a site's crawl settings to Chrome, Googlebot or Bingbot, audits of that site send that user agent instead, so a rule that matches `SEOFixKit` doesn't cover them. Switch it back to **SEO Fix Kit**, or allow that site's audits another way.",
      "A few audit checks also fetch your page as Chrome, Googlebot, Bingbot and the AI crawlers, to compare what each one gets. Those requests are meant to look like the real thing, so a wall that stops them is part of what the audit reports. Don't allow fake Googlebots to make them pass.",
      "The browser that renders your page runs on Cloudflare Browser Run. It sends an ordinary Chrome user agent and signs each request with Web Bot Auth, so a user-agent rule doesn't cover it. A wall rarely stops it, because it runs a real browser.",
      { heading: "robots.txt" },
      "Audits obey robots.txt for `SEOFixKit`, or for `*` when you name no group for us, and honour `Crawl-delay` up to 10 seconds. The backlink crawler obeys it for `SEOFixKitBot`. To keep an audit away from part of your site, add a group such as `User-agent: SEOFixKit` with `Disallow: /private/`.",
      { heading: "Allow us on Cloudflare", id: "cloudflare" },
      {
        steps: [
          "In the Cloudflare dashboard, open your domain, then **Security**, then **Security rules**, and create a custom rule.",
          "Name it **Allow SEO Fix Kit** and use **Edit expression** to enter the expression below.",
          "Set the action to **Skip**. Tick **All remaining custom rules**, **All rate limiting rules**, **All managed rules** and **All Super Bot Fight Mode rules**.",
          "Save it, drag it to the top of your custom rules, then rerun the audit."
        ]
      },
      { code: '(http.user_agent contains "SEOFixKit")' },
      {
        note: "On the free plan, Bot Fight Mode ignores Skip rules. If it's on, turn it off under **Security**, then **Settings**, or upgrade to Super Bot Fight Mode, which the rule above can skip."
      },
      "Our requests leave from Cloudflare's own network, which is shared with many other services, so we don't publish IP ranges to allow. Match the user agent instead.",
      { heading: "Other firewalls", id: "firewalls" },
      {
        anchors: true,
        list: [
          "**Vercel**: in the project's **Firewall**, add a custom rule where **User Agent** contains `SEOFixKit`, with the action **Bypass**. Attack Challenge Mode, while it's on, challenges everyone.",
          "**WordPress security plugins** (Wordfence, Solid Security, All-In-One Security): their block log names the rule that stopped us. Allow `SEOFixKit` where the plugin takes a user-agent allowlist, or relax that rule.",
          "**SiteGround**: its anti-bot system answers with a captcha page at /.well-known/sgcaptcha/. Open **Site Tools**, then **Security**, then **Blocked Traffic**, and if our requests are listed, ask SiteGround support to allow user agents containing `SEOFixKit`.",
          "**Anubis**: add a rule to its bot policy file that allows user agents matching `SEOFixKit` (action `ALLOW`), above the rule that challenges browsers.",
          "**Others** (Sucuri, Akamai, Imperva, AWS WAF, Fastly): add an allow or skip rule for requests whose user agent contains `SEOFixKit`, placed before your bot rules. Where the firewall only allows by IP address, ask its support to allow the user agent."
        ]
      },
      "After you change a rule, rerun the audit. If the finding stays, the page is still walled for our requests: check which rule matched in your firewall's event log."
    ],
    related: ["first-audit", "read-report", "verify-site"]
  },
  {
    slug: "add-sites-in-bulk",
    category: "start",
    title: "Add many sites at once",
    summary: "Paste a list of domains or upload a CSV, and see what was added, skipped or over your plan's limit.",
    keywords: ["multiple sites", "bulk upload", "domains", "bulk", "import", "csv", "list", "clients", "many"],
    steps: [
      "On **Sites**, open **Add a site** and expand **Add many sites at once**.",
      "Paste domains one per line, or upload a .csv or .txt file. Only the first column is read and a header row is skipped.",
      "Each row comes back as added, already there, duplicate, invalid or over your plan's limit."
    ],
    body: [
      `Up to 200 rows per upload. Accounts can hold ${BETA_AGENCY_LIMITS.clientSites} sites, or ${PAID_AGENCY_LIMITS.clientSites} client sites with Agency Workspace.`,
      "Each new site still needs verifying. See [Verify that you own a site](/docs/verify-site).",
      "Developers can do the same with `POST /v1/projects/bulk`. See [API keys and the REST API](/docs/api-keys)."
    ],
    related: ["verify-site", "agency-white-label"]
  },
  {
    slug: "read-report",
    category: "report",
    title: "Read a report",
    summary: "How the score works, what each problem shows, and why some findings are listed as false alarms.",
    keywords: [
      "false positive",
      "severity levels",
      "what does the score mean",
      "why is my score low",
      "low score",
      "bad score",
      "poor score",
      "score dropped",
      "score went down",
      "score go down",
      "improve my score",
      "seo score",
      "this issue is wrong",
      "score",
      "problems",
      "findings",
      "severity",
      "false alarm",
      "evidence",
      "tabs",
      "core web vitals",
      "page speed"
    ],
    body: [
      "The score starts at 100 and loses points for each problem, more for critical ones. Repeats of the same template problem count less, so one bad template doesn't sink the score. Past the first 15 points of warnings and 5 of notices, each further batch counts half as much as the last, so minor problems alone never take a site below 60. Critical problems always count in full.",
      "Each problem shows why it matters, the evidence from the page, the fix and how to check it worked. Findings that the real browser render ruled out are listed as false alarms, so you know they were checked.",
      "With Search Console or GA4 connected, fixes on pages that bring clicks and sales come first.",
      { heading: "Tabs" },
      {
        list: [
          "**Problems**: every finding, with filters and **Download CSV**.",
          "**Repair board**: assign, draft and track each fix until a rerun proves it.",
          "**Pages**: per-page scores.",
          "**Insights**: rankings, keywords, links, AI visibility and paid ads, where your plan includes them.",
          "**Share**: client links, PDF and white label."
        ]
      },
      { heading: "Report language" },
      "Paid plans can switch a report into Español, Deutsch, Français, Português, Italiano, Nederlands, 日本語, हिन्दी, Polski, Svenska, Türkçe, Bahasa Indonesia, 한국어, 简体中文, العربية, עברית, فارسی or اردو (the last four right to left) with the **Report language** picker. Evidence, URLs and code stay as they are."
    ],
    related: ["share-report", "repair-queue", "fix-files", "report-history"]
  },
  {
    slug: "report-history",
    category: "report",
    title: "How long reports are kept, and compare two reports",
    summary: "Reports are kept 30 days, 12 months on Pro and Agency Workspace, and Fix Pack reports for good.",
    keywords: [
      "comparison",
      "keep",
      "kept",
      "retention",
      "expire",
      "delete",
      "history",
      "compare",
      "old report",
      "12 months"
    ],
    body: [
      {
        list: [
          "**Free check**: each report is kept for 30 days.",
          "**Fix Pack**: the report you bought it for is kept for good. Other reports are kept for 30 days.",
          "**Pro and Agency Workspace**: every report is kept for 12 months after it runs, including reports from before you joined that are still kept.",
          "**Score history**: each report's address, score, problem count and date are kept for 12 months on every plan."
        ]
      },
      "The report header shows **Kept until** with the exact date.",
      { heading: "When a plan ends" },
      "Cancel, or let a plan lapse, and reports you made on it stay readable for 14 days and are kept for 30 days, then deleted. Start a plan again within those 30 days and they are kept for 12 months again. A paused plan, or one waiting on a failed payment, keeps everything.",
      { heading: "Compare two reports" },
      "On Pro and Agency Workspace, open a report and pick an earlier or later audit of the same site under **Compare with** on the **Insights** tab. You see the score change, what got fixed, what is new and which pages changed between the two. Download the list as a CSV."
    ],
    related: ["read-report", "billing", "plans"]
  },
  {
    slug: "share-report",
    category: "report",
    title: "Share a report, download a PDF or export CSV",
    summary: "Client links with an optional password and expiry, PDFs, and CSV exports of problems.",
    keywords: [
      "password protect",
      "share",
      "link",
      "pdf",
      "csv",
      "export",
      "client",
      "password",
      "expire",
      "download",
      "download pdf"
    ],
    steps: [
      "Open the report's **Share** tab.",
      "Under **Client link**, enter the client's name and, if you like, a password (10 characters or more) with a hint and an expiry in days.",
      "Click **Create link**, then **Copy link** or **Open**."
    ],
    body: [
      `Each link has its own **PDF** and **Revoke** buttons and shows when it was last viewed. A report holds ${BETA_AGENCY_LIMITS.clientLinksPerReport} client links, or ${PAID_AGENCY_LIMITS.clientLinksPerReport} with Agency Workspace.`,
      "The report header also has **Copy link**, **Download PDF** and **Download brief** (Markdown for a developer or an AI assistant).",
      "**Download CSV** on the To fix tab exports the problems you have filtered to.",
      "A link stops working when it expires, when you revoke it, or when the report itself expires.",
      "Without Agency Workspace, client links and PDFs carry SEO Fix Kit branding. See [White label your reports](/docs/agency-white-label)."
    ],
    related: ["agency-white-label", "read-report"]
  },
  {
    slug: "fix-files",
    category: "fixes",
    title: "Download the fix files",
    summary:
      "A checklist, tracker CSV, per-page code, sitemap and robots.txt changes, llms.txt and an AI prompt for your developer.",
    keywords: [
      "where is my fix pack",
      "where is my download",
      "fix pack",
      "download",
      "zip",
      "code",
      "checklist",
      "developer",
      "ai prompt"
    ],
    body: [
      "Unlocked reports include a fix-files bundle: a fix checklist, a tracker CSV, code for each page, sitemap.xml and robots.txt changes, an llms.txt, the broken-link list, and a prompt you can paste into an AI coding assistant.",
      "Prefer not to copy files by hand? Ship the same fixes as a [GitHub pull request](/docs/github-pull-requests) or [apply them in WordPress, Shopify or Webflow](/docs/cms-fixes).",
      "When the fixes are live, [rerun the audit](/docs/repair-queue) to confirm them."
    ],
    related: ["github-pull-requests", "cms-fixes", "repair-queue"]
  },
  {
    slug: "github-pull-requests",
    category: "fixes",
    title: "Get the fixes as a GitHub pull request",
    summary:
      "Install the GitHub App on your repository and open a pull request with the fixes. Nothing goes live until you merge it.",
    keywords: ["github", "pull request", "pr", "repository", "git", "code"],
    steps: [
      "On an unlocked report, open the fix kit and find **Or get the fixes as a pull request**.",
      "Click **Connect GitHub** and install the SEO Fix Kit app on the repositories you choose.",
      "Pick the site's **Repository** and click **Open pull request**."
    ],
    body: [
      { heading: "What the pull request contains" },
      {
        list: [
          "Edits to your page templates where they are safe: titles, descriptions, canonicals and structured data.",
          "robots.txt, sitemap.xml or llms.txt at the root, if missing.",
          "Nothing else: FIXES.md, per-page code and the AI prompt stay in the Fix Kit download, linked from the pull request.",
          'A list of what\'s left for you, and a checklist ending in "deploy, then rerun the audit".'
        ]
      },
      "We never merge. Review the pull request like any other, then merge and deploy.",
      "Pull requests come with a Fix Pack for that report, and with Pro and Agency Workspace on every report. Disconnect GitHub from the same panel at any time."
    ],
    related: ["cms-fixes", "repair-queue", "fix-files"]
  },
  {
    slug: "cms-fixes",
    category: "fixes",
    title: "Apply fixes in your CMS",
    summary: "Connect your CMS, preview every change, apply it, check it worked, and undo it if you need to.",
    keywords: [
      "autopilot",
      "automatic fixes",
      "404",
      "wordpress",
      "shopify",
      "webflow",
      "wix",
      "hubspot",
      "bigcommerce",
      "cms",
      "apply",
      "undo",
      "plugin",
      "yoast",
      "rank math",
      "translated",
      "multilingual",
      "translate and adapt",
      "contentful",
      "magento",
      "webflow localization",
      "locale",
      "internal links",
      "power pages"
    ],
    body: [
      "On Pro and Agency Workspace, [Autopilot](/features/autopilot) can apply the safe fixes you allow after each audit of a connected site, check each one on the live page and undo any that did not show.",
      "The **Apply the fixes in your CMS** panel appears on unlocked reports.",
      {
        whenOff: "shopifyFixes",
        text: "Fixes in Shopify aren't switched on yet. The Shopify steps below apply once they are. Until then, copy each fix from the report into your Shopify admin."
      },
      {
        whenOff: "webflowFixes",
        text: "Fixes in Webflow aren't switched on yet. The Webflow steps below apply once they are. Until then, copy each fix from the report into Webflow."
      },
      { heading: "Connect your CMS" },
      {
        list: [
          "**WordPress**: install the free SEO Fix Kit Connector plugin (Plugins, Add New, Upload, using the zip the panel links to), then click **Connect WordPress** and approve access on your site. It writes into Yoast, Rank Math, SEOPress, AIOSEO and The SEO Framework. With Slim SEO, Squirrly or SmartCrawl, title, description, canonical and social tags are shown as hand edits for that plugin, so no page gets two. It needs Application Passwords turned on.",
          "**Updating the WordPress connector**: version 1.13 and later update like any other plugin (Dashboard, Updates, or the **Update now** link on the Plugins screen). On 1.12 or older, download the zip again from the panel, go to Plugins, Add New, Upload Plugin, and choose **Replace current with uploaded** when WordPress asks. Your settings and applied fixes stay. The panel shows which version you have. While a version older than 1.12 runs next to The SEO Framework, Slim SEO, Squirrly or SmartCrawl, description, canonical, social and robots fixes show as hand edits that say **Update the SEO Fix Kit Connector to 1.12.0 or later first**, so no page gets a second tag; update, then preview again.",
          "**Shopify**: enter your-store.myshopify.com and click **Connect Shopify**.",
          "**Webflow**: click **Connect Webflow** and approve the site. You can choose to publish the site after applying. Structured data fixes go into the page's **Schema markup** (Page settings), next to any schema you already have there, so crawlers see them without running JavaScript; on a site whose plan doesn't include that field, we add the JSON-LD with a small site script instead. A site on Webflow EU hosting (Enterprise) signs in at eu.webflow.com: use **Connect a site on Webflow EU hosting** instead.",
          "**Webflow CMS items** (blog posts, case studies and other collection pages): we write the item's own SEO fields, such as **SEO Title**, **Meta Description** or **OG Image**, and image alt text, then publish just that item if you choose to publish. The preview names the CMS field each change goes to. Make sure your template binds its SEO settings to those fields. Already connected Webflow before 7 December 2026? Reconnect it once (Disconnect, then Connect Webflow) so we can reach your CMS items.",
          "**Wix**: click **Wix** and add the SEO Fix Kit app to your site. Blog posts and store products (on both the older and the newer Wix Stores catalogue) update directly; other Wix pages get step-by-step instructions with the exact text to paste.",
          "**HubSpot**: click **HubSpot** and approve SEO Fix Kit. We update the page title, meta description, canonical and head code of your site pages, landing pages and blog posts.",
          "**Ghost, Contentful, Sanity, BigCommerce, Magento, Strapi, Storyblok, Duda, Payload or DatoCMS**: fill in your CMS's form in the same panel (each form says where to find the details) and click **Connect**."
        ]
      },
      { heading: "Preview, apply, undo" },
      {
        steps: [
          "Click **Preview fixes** to see each change before and after. Edit any of them and untick the ones you don't want.",
          "Click **Apply changes**. Fixes that can't be automated are listed as needing a hand edit.",
          "Click **Check it worked** for a live check. A re-audit then shows how many problems are fixed.",
          "Changed your mind? Click **Undo**."
        ]
      },
      "Translated pages are pages under a language folder such as /fr/ or /en-ca/, or a Wix page with ?lang=fr. Fixes never overwrite your main language with them. What happens depends on the CMS:",
      {
        list: [
          "**Shopify and Wix:** the preview lists translated pages under **need a hand edit** with the text to copy and a link to Shopify's Translate & Adapt or Wix Multilingual's Translation Manager. Where it is switched on for Shopify, the SEO title and description of a page under a plain language folder (like /fr/) are saved as that language's translation instead, and **Undo** removes it.",
          "**Contentful, Strapi, Payload and DatoCMS:** a translated page is a hand edit that names where that language is edited in your CMS. A folder for the CMS's own default language (such as /en/ on an English Contentful space) is still written as normal. When the CMS doesn't say which language is its main one, we read it from your home page.",
          "**Sanity:** when each language is its own document (the document internationalization plugin), every page is matched to the document in its own language, so translated pages are fixed in their own document and never overwrite another language.",
          "**Magento:** each address is matched to its store view, whether by store code in the URL (such as /fr_fr/) or by a country domain (such as acme.fr). Fixes are written to the default store view only; a page from any other store view is a hand edit for that store view's scope in the Magento admin. If we can't tell which store view serves an address, nothing is changed.",
          "**Webflow with Localization:** a static page under a language folder (such as /fr/about) gets its SEO and Open Graph title and description written to that language, and **Undo** puts the language's own text back. Translated CMS item pages and schema on translated pages are hand edits in the Designer's Localization view."
        ]
      },
      "Links on your site that return a 404 or 410 come with a suggested 301 redirect to the closest live page. Tick it in the preview to apply it. It works on WordPress, Shopify (as a URL redirect), HubSpot (as a URL redirect) and the edge worker, and **Undo** removes the redirect or puts back the one that was there before. On Shopify, if the panel asks, approve SEO Fix Kit's updated permissions in your Shopify admin and reconnect once.",
      "AI assistants can do the same through the MCP tools `get_cms_fixes`, `get_cms_fix_preview`, `apply_cms_fixes`, `verify_cms_fix` and `rollback_cms_fix`, or the `/v1/audits/{id}/cms-fixes` API. They show you the preview and apply only what you approve.",
      "For redirects, `list_redirects` lists the audit's redirected pages, chains, 302s and links that point at a redirect, `get_redirect_trace` follows one URL hop by hop, and `get_redirect_preview` then `set_redirect` add or change one redirect in the CMS after you approve it. The API is `/v1/redirects/trace` and `/v1/audits/{id}/redirects`.",
      { heading: "Link your strongest pages to pages almost on page one" },
      "When the report has Search Console data, the **Lift pages that are almost on page one** panel suggests internal links from your most-linked pages (the most internal links in the crawl, plus backlinks where we have them) to pages ranking 5 to 15 in Google. Each link uses the target page's top search as its words, and skips pages that already link there. Up to 3 links go to each page and 20 in all.",
      {
        list: [
          "**Links the words where the page already says them**: the search already appears in the text, so those words become the link.",
          "**Adds a sentence**: otherwise a short sentence, like Read more about [widget pricing]., goes after the paragraph that shares the most words, or at the end. Edit it first if you like, keeping the link words in [square brackets]."
        ]
      },
      "Untick any you don't want, click **Preview**, then **Add links**. It writes through your WordPress connection, and **Undo** takes the links and any added sentence out again. The MCP tool is `get_power_links`, and the API is `/v1/audits/{id}/power-links`."
    ],
    related: ["github-pull-requests", "repair-queue", "verify-site"]
  },
  {
    slug: "repair-queue",
    category: "fixes",
    title: "Rerun an audit and track each fix",
    summary: "Use Check again after you ship, and the repair board marks each fix fixed only when a rerun proves it.",
    keywords: [
      "did my fix work",
      "track fixes",
      "rerun",
      "re-audit",
      "check again",
      "repair board",
      "fixed",
      "regressed",
      "assign",
      "comments",
      "mention"
    ],
    body: [
      "Click **Check again** in the report header once your fixes are live.",
      `With a Fix Pack you don't have to start it yourself. ${FIX_PACK_RERUN_SENTENCE}`,
      { heading: "The repair board" },
      "The **Repair board** tab tracks each fix through open, in progress, drafted, approved, applied and fixed. Assign items to teammates and add notes.",
      "An item is marked fixed only when a rerun report no longer finds the problem. If it comes back later, it's marked regressed and you're alerted.",
      { heading: "Change many at once" },
      "Tick the box beside each item, or **Select all**, and a bar appears. Assign, set a status or a due date, ignore, draft changes, have AI write titles, descriptions and alt text, or send them to your connected Jira, Linear, ClickUp or other tracker in one go.",
      { heading: "Comments and mentions" },
      "Open any item to discuss it. Type **@** to mention a teammate: they get an email, your Slack, Teams or Discord alert channel gets a message, and the comment shows in your activity log.",
      "Tick **Client can see this** to share a comment in your client portal. Clients can reply there, and you get an email when they do. Other comments stay inside your team.",
      "Viewers can read comments but not post. You can delete your own comments, and the owner or an admin can delete any.",
      { heading: "Saved views" },
      "Filters on the problem list and the repair board live in the page address, so a bookmark or a pasted link opens the same list. Click **Save view** to name it, and tick **Share with the team** so every teammate sees it too. On the repair board, **Assigned to: Me** shows only your fixes.",
      "Pro and Agency Workspace re-audit verified sites every week. See [Weekly checks and alerts](/docs/monitoring-and-alerts)."
    ],
    related: ["monitoring-and-alerts", "github-pull-requests", "cms-fixes"]
  },
  {
    slug: "keyboard-shortcuts",
    category: "start",
    title: "Keyboard shortcuts",
    summary: "Jump to any site or report with Cmd+K, and work through problems without the mouse.",
    keywords: ["keyboard", "shortcuts", "hotkeys", "cmd k", "ctrl k", "command menu", "jump"],
    body: [
      "Press **Cmd+K** (Ctrl+K on Windows) anywhere in the app to jump to a site, a report, a section or a report tab. Type part of a name, then press Enter.",
      "Press **?** to see every shortcut.",
      {
        list: [
          "**/** searches the problem list.",
          "**J** and **K** move to the next or previous problem, and **Enter** opens it.",
          "**X** selects the problem you're on for bulk changes, **A** picks an assignee, **S** sets the status and **I** ignores it.",
          "**G** then the first letter of a place goes there: **G H** Home, **G R** Reports, **G S** Sites, **G A** AI visibility, **G C** Clients, **G D** Developers and **G ,** Settings (the comma, as in most apps). On a report, **G F** opens To fix, **G B** the repair board, **G P** Pages and **G I** Insights."
        ]
      },
      "Shortcuts never fire while you're typing in a field. Press **Esc** to leave the field first."
    ],
    related: ["repair-queue"]
  },
  {
    slug: "google-search-console",
    category: "connect",
    title: "Connect Search Console and Google Analytics",
    summary: "One read-only Google connection ranks every fix by your real clicks, conversions and revenue.",
    keywords: [
      "google",
      "gsc",
      "search console",
      "ga4",
      "analytics",
      "oauth",
      "business profile",
      "merchant center",
      "is my page on google"
    ],
    steps: [
      "On **Sites**, find **Google data** and click **Connect Google**.",
      "Approve read-only access to Search Console and Google Analytics. Sitemap submission is optional and asks for edit access to Search Console only when you turn it on.",
      "Link each site to its Search Console property and GA4 property."
    ],
    body: [
      "Every audit after that, including weekly checks, uses the last 28 days of queries and pages, plus organic landing pages with sessions, key events and revenue. Reports then add striking-distance pages, CTR leaks, cannibalisation, pages that lost all impressions and unindexed pages.",
      {
        whenOff: "sitemapSubmit",
        text: "Submitting sitemaps to Google from SEO Fix Kit isn't switched on yet. Submit them in Search Console for now; Bing sitemap submits already work."
      },
      "From the same card you can add Business Profile, Google Ads and Merchant Center.",
      "Connecting Google needs a Fix Pack, Pro or Agency Workspace. It also verifies the site for you.",
      "Disconnect from Sites at any time. Disconnecting also revokes our access at Google."
    ],
    related: ["bing-webmaster-tools", "ads-accounts", "verify-site"]
  },
  {
    slug: "search-console-numbers",
    category: "connect",
    title: "Why do these numbers differ from Search Console or GA4?",
    seoTitle: "Why numbers differ from Search Console or GA4",
    summary:
      "Time zones, fresh versus final data, hidden queries, property type, GA4 thresholds and Lens traffic explain most gaps.",
    keywords: [
      "numbers don't match",
      "clicks are different",
      "discrepancy",
      "different numbers",
      "mismatch",
      "doesn't match",
      "search console",
      "ga4",
      "analytics",
      "clicks",
      "sessions",
      "anonymized queries",
      "time zone",
      "lens",
      "multimodal"
    ],
    body: [
      "Your report reads the same Google data you see in Search Console and GA4, but a few settings decide which slice you get. Check these in order. Most gaps come from the first two.",
      { heading: "Date range and time zone" },
      'Search Console counts each day in Pacific Time, whatever your own time zone is. GA4 counts days in the time zone set on the property. The same "last 28 days" can therefore start and end a few hours apart in each tool. Your report shows the exact start and end dates under **Search Console and GA4**. Set the same dates in Google before you compare.',
      { heading: "Fresh versus final data" },
      "Search Console keeps updating the last two or three days. Audit totals use only final data, so they leave out days Google is still counting. The live charts include fresh data, so their latest days can still rise.",
      { heading: "Query rows add up to less than the total" },
      "Google hides rare queries to protect searchers' privacy. Those clicks count in the site total but appear on no query row, so a table of queries always sums to less than the total. Totals by page are closer, because they include clicks from hidden queries. Very large sites can also hit Google's limit on how many rows one request returns.",
      { heading: "Domain or URL-prefix property" },
      "A domain property, such as `sc-domain:example.com`, covers every subdomain and both http and https. A URL-prefix property, such as `https://www.example.com/`, covers only that exact start. If the report and Search Console use different properties, the totals differ. The report names its property under **Search Console and GA4**. To change it, open **Sites**, find **Google data** and link the other property.",
      { heading: "GA4: organic only, thresholds and consent" },
      {
        list: [
          "The report counts only sessions in the **Organic Search** channel, by landing page. GA4's home screen shows all traffic.",
          "GA4 can hide or round small numbers (data thresholds) when Google signals is on, and large explorations can be sampled. The report reads standard report data, which usually is not.",
          "Visitors who decline cookies are not counted unless consent mode models them, so sessions are usually lower than Search Console clicks.",
          "Search Console counts clicks; GA4 counts sessions that load your tag. Blocked scripts, redirects that drop the tag and quick back-outs all lower sessions."
        ]
      },
      { heading: "Google Lens and other image searches" },
      "Search Console reports searches that start from an image, such as Google Lens and Circle to Search, as the separate **Multimodal** search type. Your report reads the **Web** search type, so those visits are not in its clicks or impressions. Select Web in Search Console when you compare.",
      {
        note: "Still more than a few percent apart after matching dates, property and search type? Email support@seofixkit.com with the report link and a screenshot of the Google view."
      }
    ],
    related: ["google-search-console", "read-report", "share-report"]
  },
  {
    slug: "bing-webmaster-tools",
    category: "connect",
    title: "Connect Bing Webmaster Tools",
    summary: "Paste your Bing API key to add Bing's backlinks and keyword data to your reports.",
    keywords: ["bing", "webmaster", "api key", "backlinks", "microsoft"],
    steps: [
      "In Bing Webmaster Tools, open Settings, then API access, and copy your API key.",
      "In the app, open **Sites**, find **Backlinks from Bing Webmaster Tools**, paste the key and click **Save key**."
    ],
    body: [
      "Access is read-only. Click **Remove key** to disconnect.",
      "If Bing lists none of your sites, add and verify them in Bing first. Bing can import them from Search Console in one step.",
      "Needs a Fix Pack, Pro or Agency Workspace."
    ],
    related: ["google-search-console", "backlinks"]
  },
  {
    slug: "ads-accounts",
    category: "connect",
    title: "Connect Google Ads or Microsoft Advertising",
    summary: "Audit recent ad spend for wasted searches, and apply approved changes or paused ad drafts.",
    keywords: [
      "google ads",
      "microsoft ads",
      "chatgpt ads",
      "openai ads",
      "ppc",
      "paid ads",
      "negative keywords",
      "adwords",
      "bing ads"
    ],
    body: [
      "Add Google Ads from the **Google data** card on Sites, or click **Connect Microsoft Advertising** on its own card. For ChatGPT ads, paste an OpenAI Ads API key (Ads Manager, Settings) on the **ChatGPT ads** card.",
      "Reports then show spend on searches that never convert, negative keywords to add, paid searches you already rank top 3 for, low Quality Score keywords, limited campaigns and broken conversion tracking.",
      "Nothing changes in your account unless you approve it in the report's paid ads panel. New ads are always added paused. You can also download everything for Google Ads Editor."
    ],
    related: ["google-search-console", "competitor-ads", "mcp"]
  },
  {
    slug: "competitor-ads",
    category: "growth",
    title: "See competitors' ads",
    summary: "Who runs Google ads on your keywords, their ad copy over time, and the ads they show in ChatGPT answers.",
    keywords: [
      "competitor ads",
      "spy",
      "ad spy",
      "ad library",
      "ads transparency",
      "meta ads",
      "facebook ads",
      "tiktok ads",
      "chatgpt ads",
      "ppc competitors"
    ],
    steps: [
      "Open a report and find **Competitors' ads** under Paid ads.",
      "The list shows who runs Google ads on the keywords you track, how many of your keywords each one bids on and its latest ad. It comes from your rank checks, so it costs nothing extra.",
      "Pick a competitor, or type its domain and click **See their ads**. You get every headline and description it showed on your keywords, with first and last seen dates, kept for 180 days.",
      "On paid plans the same lookup reads Google's Ads Transparency library for that domain: up to 40 ads with format, how long each has run and whether it ran in the last week. That is one paid lookup from your data allowance, and asking again within 7 days is free.",
      "Click **Check ChatGPT ads** to see which ads show in ChatGPT answers for your top 5 tracked keywords. Each new keyword costs about $0.004 from your data allowance and is kept for 7 days."
    ],
    body: [
      {
        whenOn: "metaAds",
        text: "On paid plans the same lookup also shows the competitor's Facebook and Instagram ads, searched in your site's search country."
      },
      {
        whenOn: "tiktokAds",
        text: "On paid plans it also shows the competitor's TikTok ads. TikTok's ad library only holds ads shown in Europe (the EEA, Switzerland and the UK), so brands that don't advertise there show none."
      },
      {
        whenOn: "adLibraries",
        text: "Each ad library call costs about $0.002 from your data allowance, and answers are kept for 7 days."
      },
      "Every row also links to the competitor's page in Meta's Ad Library and Google's Ads Transparency Center, so you can open them yourself.",
      "Agents and scripts get the same data from the `competitor_ads` MCP tool and `POST /v1/audits/{id}/competitor-ads`."
    ],
    related: ["ads-accounts", "keyword-research", "rank-tracking"]
  },
  {
    slug: "monitoring-and-alerts",
    category: "connect",
    updated: "2026-12-10",
    title: "Weekly checks, uptime and alerts",
    summary:
      "Re-audit verified sites every week, watch uptime, and get alerts by email, Slack, Teams, Discord or Google Chat.",
    keywords: [
      "notify my team",
      "team notifications",
      "monitor",
      "weekly",
      "schedule",
      "uptime",
      "down",
      "alerts",
      "slack",
      "teams",
      "discord",
      "google chat",
      "email",
      "language",
      "time zone",
      "send alerts",
      "post to slack",
      "stop emails",
      "turn off emails",
      "unsubscribe"
    ],
    body: [
      { heading: "Weekly checks" },
      `On **Sites**, click **Turn on weekly checks** for a verified site, or turn them on for every verified site at once. Pro covers ${PAID_MONITOR_LIMIT} sites and Agency Workspace ${PAID_AGENCY_LIMITS.clientSites}.`,
      "Weekly checks, uptime, domain and SSL expiry, traffic-drop, crawler and connection alerts, and outreach sending keep running, so they come with Pro and Agency Workspace. A Fix Pack is one-time and doesn't include them.",
      { heading: "Uptime" },
      "Every site with weekly checks on is checked about every 15 minutes. After two failed checks in a row we email you that the site is down, and again when it's back. A Down badge shows on Sites.",
      { heading: "Email" },
      "On **Alerts & API**, the email toggle sends a note when an audit finishes and after each weekly check: what got fixed, what's new and what to do next.",
      "Sign-in, weekly check, audit, billing, Fix Pack, team and account emails go out in your email language. It follows the app's **Language** menu, which asks before changing a different saved one. **Billing** > **Language and region** sets what your clients get and the time zone for the 8 AM send time; it never changes your own emails. Client reports and the client portal use the client's own language, else the one saved under **Language and region**, else English; the app's **Language** menu never changes what your clients get. Uptime, traffic and other alerts, and lead notifications, are in English for now. An email whose translation isn't ready yet goes out in English.",
      { heading: "Chat alerts" },
      "Paste a Slack, Microsoft Teams (Workflows), Discord or Google Chat webhook URL under **Alerts and webhooks**. By default you hear about finished and failed audits, fixes that are confirmed or that regress, ranking drops, gains and page changes, traffic drops, AI visibility, citation, topic and tone drops, silent crawlers, broken connections, expiring domains, content grade drops, low-star reviews, rejected review replies, Business Profile status changes, and lost and new links. Alerts we add later reach the channel too. Click **Edit alerts** on a channel to pick only some events, or every event. Traffic drops, silent crawlers, broken connections and @mentions always reach your chat channel. Any other HTTPS URL gets signed JSON. See [Webhooks](/docs/webhooks)."
    ],
    related: ["repair-queue", "webhooks"]
  },
  {
    slug: "chrome-extension",
    category: "connect",
    title: "Use the Chrome extension",
    summary: "Check the page in your current tab in one click, then open a full audit.",
    keywords: ["plugin", "add-on", "chrome", "extension", "browser", "toolbar"],
    body: [
      { install: "chrome", label: "Add to Chrome" },
      "The extension checks the tab you're on: title, meta description, canonical, noindex, headings, viewport, language, structured data, image alt text, Open Graph, hreflang and more. One click opens a full audit of that page.",
      "It asks only for access to the active tab when you click it. Until you connect your account, it sends nothing anywhere.",
      { heading: "Connect your account" },
      "Connecting is optional. Click **Connect account** in the extension and approve it on seofixkit.com. For the page in your tab you then see the open problems from your last audit, who they're assigned to, its Google clicks over the last 28 days, and AI fixes waiting for you, with **Approve** and **Re-check** buttons.",
      "Connected, the extension sends the tab's URL to seofixkit.com to look these up. Its key only works for the extension, and **Disconnect** removes it."
    ],
    related: ["first-audit"]
  },
  {
    slug: "ai-visibility",
    updated: "2026-12-21",
    category: "growth",
    title: "Track your brand in AI answers",
    summary:
      "See each week whether AI answer engines mention and cite your site, and who they pick instead. The status page shows which engines are switched on.",
    keywords: [
      "ai search",
      "ai answers",
      "mention my brand",
      "ai",
      "chatgpt",
      "claude",
      "perplexity",
      "gemini",
      "geo",
      "aeo",
      "citations",
      "share of voice",
      "llm",
      "sentiment",
      "tone",
      "coding agents",
      "claude code",
      "cursor",
      "consensus",
      "claims"
    ],
    body: [
      "Open **AI visibility** in the app. Add the questions your buyers ask and the competitors you want to compare against.",
      "Every week we ask each engine and record whether your site is mentioned or cited, your share of voice against competitors, and the gaps to close. Your top questions are also checked daily, so a lost citation shows up the next day.",
      "Each question is tagged as **Branded** (it names you, an alias or your domain) or **Non-branded**, and by intent: informational, commercial or transactional. Use the **Branded or not** switch and the intent filter to see how often you are named and cited in each group. Non-branded questions show whether answers find you when buyers don't already know you, so the client report leads with them. If a tag is wrong, open **Question types** and correct it; your choice is kept, and new questions are tagged automatically.",
      "**What drives negative opinions** shows how answers talk about you. Each answer that names you is read once for its tone and for every opinion it gives about you or a tracked competitor, by topic: price, quality, features, ease of use, support, reliability, speed, integrations, and trust and safety. The card lists the topics where answers judge you most harshly next to the competitor rated best on that topic, the tone by engine, and every topic for you and your competitors. Competitor opinions come only from answers that also name you.",
      "When you trail the best competitor by 20 points or more on a topic, **Fix how answers judge your …** joins your next steps. If the share of negative or mixed answers rises 15 points or more since the last full check, you get an email and the `ai_visibility.sentiment_dropped` webhook. Tone and the top negative topics also appear in the client report and the Looker Studio AI dataset. Agents read the same data with `get_ai_sentiment`, and the API with `GET /v1/ai-visibility/sites/{id}/sentiment`.",
      "**Where to get cited, best value first** ranks the other sites the answers cite by cost per citation. Each row shows how many answers and questions cite the site and on which engines, and whether its most cited page already names you. Forums and social sites are free to post on, review sites and directories have free listings, and other sites count as free editorial unless their page links to a write-for-us, guest-post, sponsored-post or advertise page. Those are marked **Paid post**: the price comes from their own page when it states one, otherwise it is an estimate of $300. **Citations per $100** counts free placements as $25 of your time. Agents read the list with `get_ai_cited_sources`, and the API with `GET /v1/ai-visibility/sites/{id}/cited-sources`.",
      "**Forum threads AI cites** lists the Reddit and Quora threads the answers use as sources, with the questions and engines that cite each one, and flags threads whose answers never name you. The top three come with a **Draft reply** written from your own site's facts. It says you work for the company, answers the question first and names other good options, so it fits forum rules; check the thread and the community's self-promotion rules before you post it.",
      "**What the ChatGPT app did behind its answers** shows the searches ChatGPT actually ran for each question, your pages it read but didn't cite, competitor pages it read but didn't cite, and brands it named that you don't track. A page it read but skipped is the quickest win: put a clear, quotable answer near the top. The searches it ran also show up as question ideas.",
      "**Do other sites back up what you say?** lists the claims your main pages make about you, like who you're for, prices, awards and what you're best at, and checks whether other sites say the same: sites cited by AI answers that repeat the claim, mentions of your brand we found, and the text of links you imported. A claim marked **Only your site says this** is one AI has no outside source for. Each comes with 3 to 5 sites to pitch, picked from sites AI already cites for related questions, list and review pages first. Agents use `get_ai_consensus_check`, and the API `GET /v1/ai-visibility/sites/{id}/consensus`.",
      "**Google rank and AI answers, by topic** compares your Google position with how often AI answers cite you, topic by topic. Where an answer stopped citing you, open **Draft to win it back** for text and schema to copy.",
      `Agents and the API can ask a question you don't track once, with \`ai_visibility_explore\`. It shows the cost first, and Pro gets ${EXPLORE_DAILY_ANSWERS.proof_monitoring} of these answers a day, Agency Workspace ${EXPLORE_DAILY_ANSWERS.agency_workspace}.`,
      "**Suggest questions** offers questions from People also ask, the follow-up searches AI answers run, and your own Search Console queries (marked Search Console). Click **Add** to track one. A Search Console query you add is then sent, like every tracked question, to the AI engines you check, including the ChatGPT and Gemini apps, whose consumer terms can let them learn from questions. Nothing from Search Console is sent until you add it.",
      "**Questions AI suggests next** lists the follow-up questions engines offer after answering your tracked questions: Perplexity's related questions, People also ask in Google AI Mode results and Brave's FAQ questions. Each shows how many answers suggested it, which engines and when it was first and last seen. Click **Track this prompt** to add it to your tracked questions (up to 25 a site). Tick the box to track the most suggested ones automatically after each check: up to 2 a check on Pro and 5 on Agency Workspace. They come from answers we already pay for, so they cost nothing extra.",
      "**How often people ask AI** shows the monthly AI search volume for each question you track, in your search country, so you can drop questions nobody asks and add the ones people do. Click **Show AI search volume** on the site card. It costs about a cent from your monthly data allowance, and the same list is free for 30 days.",
      "**Look up any brand in AI answers** shows how Google AI Overviews or ChatGPT mention any brand or domain, yours or a competitor's, even one you don't track: how many answers name it, the sites those answers cite most, its pages that get cited, brands named alongside it and mentions won and lost each month. Each lookup costs about $0.30 from your monthly data allowance, shown before you confirm, and repeats are free for 7 days. ChatGPT data covers the US in English only. Agents use `ai_prompt_volumes` and `ai_mentions_lookup`.",
      "ChatGPT and Gemini answers come from the ChatGPT and Gemini apps themselves (ChatGPT with web search on), so you see what real users see. Each one takes about $0.001 from your monthly data allowance, the same allowance rank tracking uses, so a site with 20 questions and daily top questions uses well under $1 of it a month. The engine list marks these engines **from the app**. If your allowance runs out, the remaining app answers for that month show as errors instead of being asked, and they start again when the allowance resets or you add data credits.",
      '**Coding agents.** If your site looks like a developer tool, SaaS API or SDK (it links to a package on npm or PyPI, or has docs, API and GitHub pages), each weekly check also gives up to five developer tasks, like "Add auth to this Next.js app", to the engines as a coding agent would get them (Claude Code, Cursor, Codex), and counts how often the answer picks you, installs your package or just names you, next to your competitors, each with its likely range. The tasks are written from your site the first time; change them or switch tracking on or off under **Coding agents** on the site card. The card also checks what helps agents choose you: an llms.txt file, docs served as Markdown, a published npm or PyPI package, an official MCP server in the MCP Registry and a quickstart whose install command is in the page\'s HTML. These answers come from the same monthly allowance and are kept out of your other AI visibility numbers.',
      "Pro and Agency Workspace each cover a set number of sites; the AI visibility page shows how many you have left.",
      "Questions are asked from your site's **Search country**, the one you pick above the device buttons in rank tracking (it starts on your domain's country), so a UK site sees what answers show people in the United Kingdom. ChatGPT, Claude, Perplexity, Brave and Google AI Mode search from that country; a persona place or a local area still wins. The page shows **Asked from** next to the last check. After you change the country, the trend and alerts start fresh, so countries are never mixed. One-off questions asked through the API or an agent use the site's country too, or the `country` you send.",
      "Reports separately score AI answer readiness for every audit: content an AI crawler can read without JavaScript, helpful schema, and clear structure."
    ],
    related: ["rank-tracking", "backlinks"]
  },
  {
    slug: "ai-search-history",
    updated: "2026-12-10",
    category: "growth",
    title: "Import Google AI Mode and Bing AI reports",
    summary:
      "Keep Google's AI Overviews and AI Mode report and Bing's AI Performance report past their own limits. See AI's share of your search traffic.",
    keywords: [
      "ai mode report",
      "ai overviews",
      "generative ai report",
      "search console",
      "ai performance",
      "bing",
      "copilot",
      "export",
      "import",
      "ai search history",
      "ai share"
    ],
    body: [
      "**Google, automatically.** When the site's Google connection includes Search Console, we pull its generative AI numbers (AI Overviews and AI Mode together, web search) from the Search Console API every day, going back to 18 May 2026 when Google's data starts, and re-read the last week each day to pick up Google's corrections. Pulled days replace imported ones for the same days, a later import never overwrites them, and **Clear imported data** leaves them in place. The API gives clicks and impressions by day but no position or query text.",
      "Bing Webmaster Tools has no API for its AI Performance report, and imports still fill Google days the daily pull has not reached (or sites without a Google connection). On **Sites**, open the **AI search history** card on a verified site.",
      "**Google.** In Search Console, open **Performance**, then **Generative AI**, pick a date range and choose **Export**. The CSV, the Excel file and the zip of CSVs all work. We read impressions and clicks by day, plus the top pages, countries, devices and queries in the export. When the chart splits AI Overviews and AI Mode into separate columns, each is kept and they are added up.",
      "**Bing.** In Bing Webmaster Tools, open **AI Performance** and export it as CSV. We read how often Copilot and Bing's AI answers cited your site each day, and the top grounding queries and pages.",
      "**Daily exports are exact.** Importing the same days again replaces them, so you can re-import a longer range at any time. A day the export skips between its first and last day had no AI impressions, so it is saved as 0. Dates written day-first (01/12/2026) are read by the order that gives consecutive past days, or month starts one month apart for a monthly export; when both orders could be right (for example 01/01/2026 to 01/12/2026 under a Date column, which could be 12 January days or 12 month starts), the import asks for the CSV with dates written 2026-12-01. Days are kept after Google's 16-month cutoff.",
      "**Weekly and monthly exports.** Each total is kept, and spread evenly over the days it covers (using the date range in the export, up to the next row and never past today) that have no exact numbers yet: the days you already imported exactly are taken out of the total first, so the week or month still adds up to what Search Console shows. A finer export (a week) wins over a coarser one (a month) for the days it covers, and an exact daily import later replaces the estimates and spreads what is left of the total over the remaining days. A newer weekly total whose week starts on a different day replaces the older one (weeks and months that only share a month end are both kept), and a week or month that was still running when you exported it is replaced when you import it again in full. Estimated days are marked in the card, the API, Looker Studio and BigQuery. If a daily export's dates fall exactly a week apart, they are kept as single days and the card asks whether the export was weekly. Switch the report to daily before exporting for exact days.",
      "**24-hour exports.** The 24-hour view covers the last 24 hours in your browser's time zone, so it holds parts of two days. Hours are added up per day and each part-day remembers which hours it holds, so the next 24-hour export adds the missing hours, updates the hours it repeats with its fresher numbers, and the day counts as whole once every hour is in (23 on the spring clock change, 25 in the autumn). A day that already has exact numbers is kept. Part-days are left out of AI share of search, and client reports end their AI totals at the last whole day. Export the daily view for whole days.",
      "**Comparison exports.** When you compare two periods, only the current one is imported, and the card says so. That works for the built-in comparisons, for custom dates in any date style (for example 28/11/2026, 11/28/2026 or 1–28 Nov 2026) and for this week against last week. If the current period can't be told apart, the first column is imported and the card says so.",
      "**AI share of search.** For Google imports, the card compares the AI days with your site's own Search Console totals for the same days: AI's share of impressions and clicks, and the AI click rate against your overall click rate, by month. It needs the site's Google connection to have stored daily totals.",
      '**API and agents.** `POST /v1/search-console/query` takes `scope: "generativeAi"` for live generative AI rows by date, page, country or device (no query dimension; searchType web, webMultimodal or discover), and the MCP tool `gsc_query` takes the same `scope`. `GET`, `POST` and `DELETE /v1/sites/{host}/ai-search-performance` read, import and clear (send the file as the body, or JSON with `csv` or `base64`, and `?source=google` or `bing`). Agents use the MCP tools `gsc_ai_performance`, `import_ai_performance` and `clear_ai_performance`. The AI traffic rows for Looker Studio and BigQuery carry the same numbers, with `ai_estimated` on spread days. Paid plans.',
      "**Clearing an import.** If an export went into the wrong site or was read wrongly, choose **Clear imported data** on the card. It removes that source's whole AI history for the site so you can import the right file. The API takes `DELETE /v1/sites/{host}/ai-search-performance` with optional `source`, `from` and `to`; a range clears the days in it and any weekly or monthly total that touches it, and totals it leaves (such as weeks inside a cleared month) are spread over their days again. Agents use `clear_ai_performance`."
    ],
    related: ["ai-visibility", "google-search-console"]
  },
  {
    slug: "content-briefs",
    category: "growth",
    title: "Save, plan and share content briefs",
    summary:
      "Keep every brief and draft in your account, plan briefs from opportunities, and hand one to a writer with a link.",
    keywords: [
      "write an article",
      "writing",
      "content",
      "brief",
      "draft",
      "writer",
      "share",
      "freelancer",
      "plan",
      "editor",
      "surfer",
      "frase"
    ],
    body: [
      "In a report's **Content score** panel, **Your briefs** lists every brief for the site with its status (planned, writing, done), the draft's score and when it last changed. Click a search term to reopen it.",
      "Drafts save to your account a moment after you stop typing, so they follow you to another computer and to your team. This browser keeps a copy too, in case you lose your connection.",
      "**Plan a brief** sits on search opportunity rows, keyword research and keyword gap rows, and topic clusters. Planning costs nothing; the top pages are read when you first open the brief.",
      "**Share to write** makes a link a writer can open without an account: they see the brief, the outline and the live score, and their draft saves straight back to you. **Share to view** is read-only, for clients. A new link replaces the old one, and **Turn off** stops it at once. If someone saves the draft while you have it open, the editor stops and asks whether to use their version or keep yours, so nobody's work is overwritten. **Earlier versions** under the draft keeps up to 20 versions, with who saved each, and **Restore** brings one back. A version is kept when someone else saves over the draft, when a save removes 30% or more of it, or after 10 minutes of edits, and each writer's newest version stays even when the list is full.",
      "**Customise this brief** adds notes for the writer, a word target, terms to add or drop, and your own sections and questions. The live score follows your changes, and writers see the notes on a shared link. Paste other competing pages and press **Re-read these pages** to rebuild the brief from them: notes, changes and the draft carry over, and you make a new share link.",
      "Writers in Google Docs or WordPress can work from the same brief. In Google Docs, paste the writer link (no account or API key needed) or the brief ID from **Copy ID for Docs or WordPress** into the add-on. In WordPress, pick the brief under **Or use a saved brief** in the content score sidebar. Both show your notes, word target and added sections, and a writer link saves the draft back to you.",
      "Agents and the API can save drafts and statuses too: `POST /v1/content-briefs/{id}/draft`, or MCP `content_brief` with `save_draft`. `GET /v1/content-briefs/{id}/drafts` lists the earlier versions those saves replaced (send `keep_previous: true` to keep the replaced draft whatever the timing), and sending `restore_at` with one's `at` to the draft endpoint brings it back while keeping the current draft. In MCP, `get_brief_draft` reads the draft and its versions and `restore_brief_draft` restores one. `PATCH /v1/content-briefs/{id}` and the `content_brief` notes, exclude_terms, add_terms, add_headings, add_questions and target_words options change a brief."
    ],
    related: ["content-inventory", "rank-tracking"]
  },
  {
    slug: "content-inventory",
    category: "growth",
    title: "Grade your busiest pages every month",
    summary: "A monthly content grade for your top Search Console pages, with an email when one falls behind.",
    keywords: ["content", "inventory", "grade", "score", "decay", "refresh", "pages", "clearscope"],
    body: [
      "On Pro and Agency Workspace, every site linked to Search Console gets a **Content inventory** in its report. Each month, its 25 (Pro) or 100 (Agency Workspace) busiest pages are matched to the search that brings them the most clicks and graded 0 to 100 against the pages ranking for that search.",
      "80 and up is **strong**, 60 to 79 is **close**, under 60 is **behind**. Each row shows clicks, the grade, last month's grade and the change, and the table exports to CSV.",
      "When a page drops 10 or more points from the month before, you get an email, and connected webhooks, chat apps and push get `content.grade_dropped`. Open the page in the content editor to see which topics and facts it lost.",
      "Grades use your plan's data allowance for the top results, cached for a week, so pages that share a search cost one check."
    ],
    related: ["rank-tracking", "google-search-console"]
  },
  {
    slug: "rank-tracking",
    category: "growth",
    title: "Track rankings and keyword volumes",
    summary: "Google positions for your top keywords against your competitors, with search volumes and difficulty.",
    keywords: [
      "rank",
      "ranking",
      "position",
      "keywords",
      "serp",
      "volume",
      "difficulty",
      "competitors",
      "tags",
      "groups",
      "multi-source",
      "sources",
      "volumes"
    ],
    body: [
      "On paid plans, a report's **Insights** tab shows where you rank in Google's top 10 for your top keywords, next to your competitors, with keyword difficulty and how each position moved.",
      `Keywords tracked per audit: ${RANK_TRACKING_CAPS.fix_pack} with a Fix Pack, ${RANK_TRACKING_CAPS.proof_monitoring} with Pro, ${RANK_TRACKING_CAPS.agency_workspace} with Agency Workspace.`,
      `Each audit checks your busiest ${rankPlan("proof_monitoring").live} keywords (${rankPlan("agency_workspace").live} on Agency Workspace) in Google straight away, and the rest within a few hours. Turn on **daily checks** in the "Google rankings" panel to check your busiest ${rankPlan("proof_monitoring").daily} (Pro) or ${rankPlan("agency_workspace").daily} (Agency Workspace) keywords every day, with drop alerts. Need more? The **${RANK_ADDON_DAILY} daily keywords** add-on under Billing, billed monthly, raises that to ${RANK_ADDON_DAILY}.`,
      `Google checks read the top ${DAILY_DEPTH}. Past that, positions come free from your Search Console, and with daily checks on, a keyword whose Search Console position moves by ${SEARCH_CONSOLE_MOVE} or more gets an extra Google check that day.`,
      "**Group history:** in Google results insights, pick a keyword group to chart its average position, top 3 and top 10 counts and share of clicks week by week. The `serp_insights` MCP tool and the API return the same as `tagHistory`.",
      "Once there are two checks, **Over time** charts your visibility (the share of clicks you'd get across your keywords, where #1 everywhere is 100%), your average position (keywords you don't rank for count as just past the deepest position checked) and how many keywords sit in the top 3, 10 and 20. It follows the 30-day, 90-day or 12-month range and marks Google updates and your own notes, which you can add under the chart. With keyword groups set up, pick one under **Keyword group** to see the chart and the period numbers for just those keywords. Client reports show the visibility line above the rankings table, then each group's keywords, average position, top 10 count and change. Looker Studio's keyword rankings carry a **Keyword groups** field and a **Keyword group** filter.",
      "Google announces significant ranking changes, such as core updates, ahead of time on its Search Status Dashboard, and the chart marks each one. When a rank or traffic drop alert names a Google update, it also says how to tell Google about it: in Search Console, press **Submit feedback** and include the update's hashtag, such as #NovemberCoreUpdate2026. Google reads that feedback together and won't change one site's ranking because of it. For a manual action, fix the problem and request a review from the **Manual actions** report in Search Console. From 17 December 2026, the UK's [fair ranking rules](https://www.gov.uk/find-digital-markets-measures/google-search-fair-ranking-conduct-requirement) make Google give notice before significant ranking changes in UK search: at least 30 business days before changes site owners can act on, and at least 15 business days before other significant changes. From the same day, a site serving UK users that Google removed from its index by hand can appeal through a link on [Google's feedback page](https://developers.google.com/search/docs/ranking/submit-feedback).",
      "Under **Your keywords** in the rankings panel, add the keywords you want checked on every audit, even ones you don't rank for yet, and remove ones you no longer care about. Keywords you paste when starting an audit are saved there too. Your top Search Console searches fill the rest of your plan's keyword limit.",
      "Pick **Desktop**, **Mobile** or **Desktop and mobile** above the keyword list. Both checks half as many keywords on each device, so your plan's checks stay the same, and mobile positions keep their own history. Daily checks split the same way, and a mobile drop alert says **Google (mobile)**.",
      "Turn on **Also Bing** or **Also Yahoo** to check your tracked keywords' top 10 there too after each audit. Bing feeds Copilot and ChatGPT search. Each engine gets its own list, history and drop alerts, and the checks come from your plan's data allowance.",
      "Pick the **Search country** above the device buttons when your site's domain doesn't say where your customers are, such as a UK business on a .com. Rank checks, search volumes, keyword research and content briefs then use Google in that country. Positions from before the change stay in the old country's history.",
      "Type a city or ZIP code under **Also check from a city or ZIP code** to see where you rank in Google for searches made there. If more than one place has that name, pick the right one from the list. It has its own list, history and drop alerts, and uses your data allowance like other checks. With Business Profile connected, its town is offered as a one-click choice, and client reports show the place as its own column.",
      "A Fix Pack is one-time: its paid data (rankings, volumes, AI Overviews, the Maps grid) and the data from your connected Search Console, Bing Webmaster Tools, analytics and ads accounts run on audits of that site for the 30 days after you buy it, then stop. Pro and Agency Workspace cover every report.",
      `Monthly search volumes come from Bing keyword data, Google Ads Keyword Planner and DataForSEO (paid per call from your plan's data allowance), calibrated with your own Search Console: ${KEYWORD_VOLUME_CAPS.fix_pack}, ${KEYWORD_VOLUME_CAPS.proof_monitoring} or ${KEYWORD_VOLUME_CAPS.agency_workspace} keywords per audit by plan. Each keyword lists the sources behind its number. When sources disagree, the range covers all of them, and a gap of more than 3x lowers the confidence. The long-run trend chart draws each keyword from one source only and says which. To check rankings and volumes, the text of your keywords and Search Console queries, with the search country, goes to DataForSEO, Serper, Litescrape and our own Google Ads and Microsoft Advertising accounts. They never receive your clicks, impressions or pages.`,
      "Rank alerts email you and post to your webhooks and chat apps after each check: when a keyword falls or rises by your chosen number of places (3 by default), enters or leaves the top 3 or top 10, or starts ranking a different page of your site. Change them under **Group keywords and set alerts** in the Google results section; you can pick other top positions, like 1 and 20, or turn rises and page changes off.",
      "Moving from another rank tracker? Under the keyword list, click **Upload a CSV export** and pick an export from Semrush, SE Ranking, AccuRanker, AgencyAnalytics or Wincher. Its positions join your history, marked as imported, and use none of your plan's checks. If the file has a Tags, Group or Labels column, your keywords keep those groups.",
      'Group keywords to see share of clicks, top 3 and average position per product line or client. Three ways: in the "Google rankings" table, tick keywords and click **Add to group** or **Remove from group**. In **Your keywords**, write a keyword, a comma, then its groups separated by semicolons, like `plumber leeds, local; emergency`. Or add a **rule** under "Groups by rule": keywords containing some words, matching a pattern, ranking with a page under a path like /blog/, in a position band like 1-3, or with at least some monthly searches. Rule groups update themselves as rankings change and are marked **auto**. Each keyword holds up to 5 groups you set, and a site can have 50 rules.'
    ],
    related: ["google-search-console", "ai-visibility", "keyword-research"]
  },
  {
    slug: "backlinks",
    category: "growth",
    title: "Backlinks and link opportunities",
    summary: "Your strongest linking pages, new and lost links, and a ranked list of sites worth asking for a link.",
    keywords: [
      "backlinks",
      "links",
      "referring domains",
      "authority",
      "outreach",
      "link building",
      "anchor",
      "do not contact",
      "unsubscribe"
    ],
    body: [
      "**Your link target:** next to link opportunities you see your site's authority and the median of the top 3 organic and map rivals for your main keywords, with the gap to close. Prospects from your own area (local clubs and events to sponsor, local press) come first, then niche sites in your trade.",
      "Paid reports list the strongest pages linking to you, with anchor text and nofollow flags, plus links you gained or lost. Links are re-checked weekly.",
      "Link opportunities joins sites that link to your competitors but not to you, sites ranking for your keywords, and sites AI engines cite for your buyers' questions, into one ranked list. Mark each as contacted, replied, won or lost to track outreach.",
      '**Do-not-contact list:** one list for your whole account, across every site and client. Outreach is never sent to an address on it, or to any address at a domain on it, and scheduled follow-ups to them are cancelled. A reply that asks to be removed ("unsubscribe", "remove me", "stop emailing me") adds the address on its own and closes the prospect. Press **Never contact** on a site to add its domain, or open **Do-not-contact list** under Link opportunities to add or import addresses and domains (paste them or upload a CSV) and to remove one when they\'ve agreed to hear from you. When you write to a site another of your sites emailed in the last 30 days, the composer says so. Agents use the MCP tool `do_not_contact`; the API is `/v1/outreach/do-not-contact`, and Zapier has **Add to Do-Not-Contact List**.',
      "Data comes from Common Crawl's public web graph, our own crawler's re-checks and news scans, DataForSEO on paid plans, your own Bing Webmaster Tools, and links you import. They are merged into one list, and each link says which sources found it (**found by**), so a link Bing knows about but Common Crawl missed still shows. To check any other domain's backlink totals and 12-month history, use [Keyword and link research](/docs/keyword-research)."
    ],
    related: ["bing-webmaster-tools", "ai-visibility", "keyword-research"]
  },
  {
    slug: "keyword-research",
    category: "growth",
    title: "Research keywords and any site's backlinks",
    summary:
      "Find keyword ideas and questions, see what any domain ranks for, its top pages and traffic, and check its links.",
    keywords: [
      "keyword research",
      "keyword gap",
      "related keywords",
      "keyword suggestions",
      "questions",
      "top pages",
      "traffic overview",
      "backlink history",
      "referring domains",
      "cpc",
      "difficulty",
      "paid keywords",
      "competitor ads",
      "traffic estimate",
      "competitor traffic",
      "compare traffic",
      "amazon keywords",
      "youtube keywords",
      "app store keywords",
      "google play keywords",
      "aso",
      "worldwide volume",
      "global volume",
      "search volume by country"
    ],
    steps: [
      "Open a report and go to **Insights**, then **Find keywords and check any site's links**.",
      "Pick what to look up and click **Look up**. From a seed keyword: phrases that contain it, questions people ask, related keywords or ideas on the topic. From a domain: the keywords it ranks for, its top pages by traffic, or its traffic overview with 12 months of history. **Our keyword library (free)** searches every keyword customers have looked up before, at no cost. **Pages on a topic (content explorer)** lists up to 100 pages on other sites about a topic, strongest sites first, and marks the ones whose site already links to you, so the rest are outreach targets. **Keyword gap against up to 5 rivals** lists the keywords your rivals rank for and you don't, with each rival's position, brand searches left out. **Searches and difficulty for my list** takes up to 100 keywords, one per line. **Worldwide searches by country for my list** takes up to 100 keywords and shows each one's estimated monthly searches across all countries, from clickstream panels, with the countries searching most; it has no Country picker because it covers every country. **Page one for a search term** shows the top 10 results, where you sit and which sites the AI Overview cites. Pick the **Country** to research another market. It starts on the site's search country, which you set in the rank panel; without one it uses your domain's ending. Keyword rows show monthly volume, difficulty, cost per click and intent, and you can filter and sort them.",
      "**A site's traffic estimate (all sources)** puts every traffic signal for a domain side by side, each labelled with where it comes from: DataForSEO's modelled Google visits a month with 12 months of history, Tranco's and Cloudflare Radar's public popularity ranks, and for your own site your measured Search Console clicks and visits from AI assistants. These are third-party models and popularity ranks, not measured visits, so the modelled figure is shown as a range (half to double). When your Search Console is connected, we compare your real clicks with the model's figure for your site and use that ratio to correct a rival's figure, which narrows its range. Paste up to 20 domains under **Compare with** to see them all side by side in one extra paid lookup.",
      "Beyond Google: **Amazon searches for a seed** lists related Amazon searches with their monthly Amazon search counts. **YouTube suggestions for a seed** lists what YouTube suggests as people type, in YouTube's order, because YouTube publishes no search counts. **Keywords an App Store app ranks for** and **Keywords a Google Play app ranks for** take an app's store link, App Store number or Google Play id, and list the store searches it shows up for, with search volume and the app's position.",
      "To track keywords you found, tick their rows (the box at the top picks every row that matches your filters) and click **Track selected**. They join **Your keywords** in the Google rankings panel and are checked from your next audit. Rows you already track say **Tracked**, and **Hide tracked** leaves them out. Your plan caps how many keywords a site can track: if you pick more than fit, the first ones in the table are added and the message says how many were left out.",
      "Pick a backlinks report, type a domain and click **Check backlinks**. **Overview and trend** shows referring domains and backlinks with 12 months of new and lost referring domains. **Best backlinks**, **Referring domains**, **Anchor text** and **New and lost, last 30 days** list up to 100 rows each. **Sites that link to rivals, not you** takes up to 3 rival domains and lists the sites that link to them but not to you. **Compare up to 200 domains** takes a list of domains, one per line, and shows each one's rank, referring domains, monthly organic visits and keyword count side by side, so you can sort a long prospect or competitor list by strength. **A rival's dead pages that still get links** takes a rival domain and lists pages on it that now return a 404 but are still linked from other sites, with each dead page's old title. Those linking sites join **Who to ask for a link next**, and their draft email names the dead link and offers your matching page as the replacement."
    ],
    body: [
      "**Keywords a site buys ads on** lists up to 100 search terms a domain runs Google ads for, with the cost per click, where the ad shows, its headline and text, the landing page and an estimate of monthly ad clicks and spend. Spend is an estimate from search volume and CPC, not the advertiser's real bill.",
      "Each new keyword, domain or backlinks report uses one paid lookup from your plan's monthly data allowance, usually $0.01 to $0.03. Worldwide searches by country cost more: about $0.18 a lookup whatever the number of keywords, and only when the list has keywords nobody looked up in the last 30 days. Answers are kept for a week to a month, so asking again is free.",
      "To grow the free library, turn on **Share search terms anonymously** under **Account**. Your sites' Search Console queries are added without your site or email, and a query only shows once 3 different sites report it. Turning it off removes what you shared.",
      "The data comes from DataForSEO, paid per lookup; the traffic estimate's Tranco and Cloudflare Radar ranks are free. It is included with a Fix Pack (for that site, for 30 days), Pro and Agency Workspace. Comparing a list of domains uses three paid lookups, about $0.08 for 200 domains. Agents can run the same lookups with the `keyword_research`, `keyword_metrics` (`global: true` for worldwide searches by country), `backlink_report`, `bulk_domains` and `backlink_history` MCP tools."
    ],
    related: ["rank-tracking", "backlinks"]
  },
  {
    slug: "post-stack",
    category: "growth",
    title: "Share a keyword's page on your own channels",
    summary: "Get a different post for each channel you own, each linking to your page, then check they stay live.",
    keywords: [
      "post stack",
      "linkedin",
      "facebook",
      "github gist",
      "google doc",
      "youtube",
      "reddit",
      "instagram",
      "parasite"
    ],
    steps: [
      "Open a report and go to **Insights**, then **Share each keyword's page on your own channels**.",
      "Pick a keyword from **Keywords to start with**. We write a different, useful post for LinkedIn, your Facebook Page, a public Google Doc, a GitHub Gist, a YouTube community post, your subreddit and Instagram, each linking to your page.",
      "Post each one from your own account and paste its link back. We check it stays live with your link and watch for it in Google results."
    ],
    body: [
      "We never post for you and never use third-party indexing services. If Bing Webmaster Tools is connected, we also ask Bing to recrawl your page.",
      "Agents can do the same with `create_post_stack`, `record_post` and `check_posts`."
    ],
    related: ["backlinks", "bing-webmaster-tools"]
  },
  {
    slug: "amazon-search",
    category: "growth",
    title: "See where your products show on Amazon",
    summary: "Your spot in Amazon search for each keyword, organic and sponsored, and the brands on page 1 with you.",
    keywords: ["amazon", "asin", "amazon search", "amazon rank", "sponsored", "marketplace", "seller"],
    steps: [
      "Open a report for your store and find **Where your products show on Amazon**. It appears when the report finds products on your pages.",
      "Choose **Add Amazon keywords**. Enter the searches shoppers use, your brand name as it shows on Amazon and, if you have them, your ASINs. Pick the marketplace.",
      "Choose **Check now**. Each keyword shows your best organic spot, your best sponsored spot and the brands that hold the most of page 1."
    ],
    body: [
      "We read the first 100 Amazon results for each keyword. A listing counts as yours when its ASIN is on your list, its brand matches yours, or its title matches a product on your site. Amazon doesn't always give a brand, so a rival's brand is the first word of its title.",
      "Each keyword check is a paid lookup from your plan's monthly data allowance, about $0.004. A keyword checked in the last 20 hours is free. With **Check every week** on, we check every keyword once a week. A Fix Pack covers 10 keywords, Pro 25 and Agency Workspace 100.",
      "We don't show what Amazon's shopping assistant says about your products. No provider offers those answers in a way we can stand behind.",
      "Agents can use the MCP tools `get_amazon_search`, `set_amazon_search` and `check_amazon_search`, or `GET` and `PUT /v1/audits/{audit_id}/amazon-search` and `POST /v1/audits/{audit_id}/amazon-search/check`."
    ],
    related: ["rank-tracking", "keyword-research"]
  },
  {
    slug: "maps-rankings",
    category: "local",
    title: "Track your Google Maps rankings",
    summary: "See where your business ranks on Maps from a grid of points around it, and who beats you there.",
    keywords: [
      "local seo",
      "google maps ranking",
      "maps",
      "google maps",
      "grid",
      "local rank",
      "map pack",
      "local pack",
      "share of voice",
      "near me"
    ],
    steps: [
      "Add your business name, and ideally its address, under the report's local details. Connecting your Google Business Profile fills them in for you.",
      "Enter up to 3 local keywords, such as *dentist* or *emergency plumber*. Pick the grid size (3 by 3 up to 13 by 13) and the spacing between points (0.25 to 10 km).",
      "Run the audit. Each keyword gets a coloured grid that shows where you rank at every point."
    ],
    body: [
      "**Share of local voice** shows how often you're in the top 3 for each keyword, which rival leads where you don't, and how that changed since the last run.",
      "**What your Google profile sent you** shows calls, website clicks, directions, messages and bookings for the last 28 days against the 28 before, plus the searches that showed your profile. You need a connected Business Profile for this.",
      "**What the businesses beating you on Maps have that you don't** compares your profile and reviews with the rivals at the top of the grid, and lists directories they're on and you aren't.",
      "Each grid point is a paid Maps lookup that comes out of your plan's monthly data allowance. A bigger grid costs more, so the audit checks only as many keywords as fit in what's left and tells you how many it skipped. A Fix Pack covers 1 keyword; Pro and Agency Workspace cover 3.",
      "Agents can read the grid with the MCP tool `get_local_grid` or `GET /v1/audits/{audit_id}/local-grid`."
    ],
    related: ["business-profile", "get-reviews", "rank-tracking"]
  },
  {
    slug: "business-profile",
    category: "local",
    title: "Run your Business Profile from the report",
    summary: "Edit your Google listing, set holiday hours and publish posts without opening Google.",
    keywords: [
      "local seo",
      "business profile",
      "gbp",
      "google my business",
      "listing",
      "holiday hours",
      "opening hours",
      "posts",
      "offer",
      "event",
      "recurring posts",
      "suspended",
      "verification",
      "duplicate listing",
      "attributes",
      "category",
      "whatsapp",
      "message button",
      "booking link",
      "order link",
      "menu link"
    ],
    steps: [
      "[Connect Google](/docs/google-search-console) and add Business Profile.",
      "Open the report's local section and find **Edit your Business Profile**.",
      "Pick what to change, such as the description, website, opening hours, holiday hours, attributes, primary category, additional categories, services, message and menu links, a Book or Order link, or a new photo. Click **Preview** to see the before and after, then apply it."
    ],
    body: [
      "One change can go to every location on your account whose website is this site, up to 50 at a time.",
      "Every change is logged with its previous value, and **Undo** puts it back. The log shows whether each edit was sent, is waiting for Google's review, is live, or was changed on Google's side. If Google changes a field itself, you see both versions and can keep yours or take Google's.",
      "**Holiday hours:** the audit warns you when a public holiday in your country is less than 3 weeks away and your listing has no special hours for it. We know the holidays for 15 countries, including the US, Canada, the UK, Ireland, Australia, New Zealand and India. Upcoming holidays appear in the editor, so you can add a day with one tap and mark it closed or set its hours.",
      "**Message, Book and Order buttons:** a WhatsApp or text number adds a Message button next to Call on Google Maps. Add your own booking or ordering page as a Book or Order link and it's saved as the preferred one, so Maps opens it instead of a third-party site Google added. The audit flags a profile with no Message button, a message link that won't open a chat, a missing Book, Order or menu link for businesses that take them, and a button Google pointed at someone else's site.",
      "**Post to your Google profile** publishes an update, an offer or an event now, or at a time you pick. An offer can add a coupon code, a link to redeem it and terms. Google rejects posts with a phone number in the text, so use the Call now button instead.",
      "**Categories:** the audit flags a broad primary category, such as Law firm or Contractor, when the businesses beating you in the map pack use a more specific one, and suggests it. It also lists additional categories with no matching page on your site, and service pages with no matching category.",
      "**Year over year and a baseline:** the report compares calls, website clicks and directions for the last three full months with the same months a year before. **Save baseline** freezes today's profile calls and clicks, Search Console clicks, map grid and AI answers; from then on the panel shows the week you're in and every number against the baseline, with the 12-week comparison date. The API has the same at `GET` and `POST /v1/audits/{id}/local-baseline`.",
      "Agents can do the same with the MCP tools `schedule_gbp_post`, `get_gbp_edit_preview`, `apply_gbp_edit` and `undo_gbp_edit`. Anything that changes your listing asks you to confirm first."
    ],
    related: ["get-reviews", "maps-rankings", "google-search-console"]
  },
  {
    slug: "get-reviews",
    category: "local",
    title: "Get more reviews and answer them",
    summary:
      "Ask customers for reviews by email or text, answer reviews with AI drafts, and get alerts for low stars on Google, Facebook, Tripadvisor and Trustpilot.",
    keywords: [
      "reviews",
      "review request",
      "ask for reviews",
      "sms",
      "text message",
      "twilio",
      "reply to reviews",
      "low star",
      "facebook",
      "tripadvisor",
      "trustpilot",
      "qr code",
      "rejected reply",
      "zapier",
      "n8n",
      "review themes",
      "complaints",
      "sentiment"
    ],
    steps: [
      "Open **Ask every customer for a review** on the report. Pick where customers leave it (Google, or a Facebook, Trustpilot or Tripadvisor page you've added), then copy the review link or download the QR code for receipts, tables or invoices.",
      "With several locations on one site, the link points to the location whose new Google reviews trail your fastest local rival the most over the last three full months. It's picked again each month, and the reason shows above the link.",
      "To have us send the asks, open **Send it for you**. Paste your customers (name plus email or mobile, or a CSV export), pick email or text message, and send.",
      "Answer reviews under **Reply to reviews**: draft replies with AI, edit them, then post each one. Facebook and Trustpilot reviews have their own **Answer** list under **Reviews on other sites**."
    ],
    body: [
      "**What reviewers say:** in the local section, click **Read my reviews** to sort your last 150 Google reviews into themes, such as staff, wait time, price and quality, next to the top 3 rivals from your Maps rank checks. You see how often each theme is praised or complained about, with an example quote, and the audit flags complaints that come up far more than at your rivals. Each run uses part of your plan's monthly AI and data allowance.",
      "**Email** goes from your own Gmail or Outlook, the same mailbox you connect for link outreach. **Text messages** go through your own Twilio account: paste your Account SID, Auth Token and sending number. Twilio bills you per message, and we add nothing.",
      "We send up to 100 emails and 200 texts a day, plus one optional reminder 3, 5, 7 or 10 days later to anyone who didn't open the link. Every message has an opt-out, and nobody is asked twice for the same site within 90 days.",
      "Google doesn't allow review gating, which means asking only happy customers, offering a reward, or asking for 5 stars. Since April 2026 it also doesn't allow telling customers what to write, such as a staff member's name, keywords, services or your town. Your message is checked for these before anything goes out, and the audit flags pages on your site that do any of them.",
      "**Review alerts:** on Pro, your Google profile is checked daily (hourly on Agency Workspace). A new 1 or 2 star review sends an email, a push alert and any Slack or chat alerts you set up. You can also turn on automatic replies to new 4 and 5 star reviews, up to 20 a day. Every automatic reply is listed so you can remove it. Low-star reviews are never answered automatically.",
      "**When Google holds or rejects a reply:** Google checks replies before showing them. While it checks, the review counts as answered and we tell you how many are waiting. If Google rejects a reply, the review comes back to **Reply to reviews** with Google's reason, so you can write a new one. If Google rejects one of our automatic replies, we pause automatic replies for that site until you turn them back on.",
      "**Other review sites:** under **Reviews on other sites**, add your Facebook Page (sign in with Facebook), your Tripadvisor listing (paste its address) and your Trustpilot page. Online stores see this section even without a Google listing, and Trustpilot finds your page from your domain. Ratings, review counts and new low-star reviews are checked daily and alert the same way. Turning Google review alerts off stops the alerts, but the ratings keep updating.",
      "**Replying on other sites:** Facebook replies post as your Page. If you connected Facebook before replies existed, connect it again and allow replies once. Trustpilot replies need **Sign in with Trustpilot** with your Trustpilot Business account. Tripadvisor only takes owner replies on its own site, from your Management Center.",
      "**Agents and automations:** the MCP tools `get_reviews`, `draft_review_replies` and `post_review_reply` (pass `source` for Facebook or Trustpilot) read and answer reviews, and `get_review_topics` and `run_review_topics` show what reviewers praise and complain about. `get_review_requests`, `send_review_requests` and `set_review_source` ask customers and add review sites. The same actions are on the [API](/docs/api-keys), including `POST /v1/audits/{id}/review-sources/reply`. In Zapier and [n8n](/docs/n8n), **Send Review Requests** can ask a customer when a Shopify or Square order completes."
    ],
    related: ["business-profile", "maps-rankings", "monitoring-and-alerts"]
  },
  {
    slug: "agency-white-label",
    category: "agency",
    title: "White label your reports",
    summary: "Put your agency's name, logo, colours and domain on client links and PDFs.",
    keywords: ["white label", "branding", "logo", "agency", "client", "colours", "colors", "whitelabel"],
    steps: [
      "Open any report's **Share** tab.",
      "Fill in your agency name, logo URL, brand and accent colours, display domain and footer text.",
      "Save. Every client link and PDF from then on carries your brand."
    ],
    body: [
      `White label comes with Agency Workspace, along with ${PAID_AGENCY_LIMITS.clientSites} client sites, ${PAID_AGENCY_LIMITS.teamSeats} teammates and ${PAID_AGENCY_LIMITS.clientLinksPerReport} client links per report.`,
      {
        whenOn: "reportDomains",
        text: `It also includes ${PAID_AGENCY_LIMITS.reportDomains} report domains, so reports can come from your own domain: see [Use your own report domain](/docs/report-domains).`
      },
      "For local clients, the report, PDF, client portal and scheduled email include a **Local results** section when the site has Maps rank checks or a connected Business Profile. It shows the Google Maps top 3 share per keyword with the top rival and the change since the last check, a rank grid map, Business Profile views, calls, website clicks and directions over 28 days, and reviews against the top rivals. Looker Studio has the same Maps data under **Google Maps local results by check**. If you ran **What reviewers say** in the last 45 days, the section adds the top review topics with your praise and complaint shares against the map-pack rivals and one quote each, the email names the most common complaint, and Looker Studio has the topics under **Review topics by check**. Every local check also keeps that day's 28-day Business Profile numbers, so Looker Studio (**Business Profile calls, clicks and views by check**) and the BigQuery export show how calls and clicks move over months, not just the last 28 days."
    ],
    related: ["report-domains", "audit-widget", "teammates"]
  },
  {
    slug: "report-domains",
    category: "agency",
    title: "Use your own report domain",
    summary: "Serve white-label client reports from your own subdomain, such as reports.youragency.com.",
    keywords: ["custom domain", "cname", "subdomain", "report domain", "agency", "dns"],
    steps: [
      "On a report's **Share** tab, enter a report subdomain such as reports.youragency.com and click **Add domain**.",
      "Add the TXT record the app shows on `_seofixkit-report-domain.reports.youragency.com`.",
      "Add a CNAME from the subdomain to the target the app shows.",
      "Once both records are found, client links use your domain."
    ],
    body: [
      {
        whenOff: "reportDomains",
        text: "Report domains aren't switched on yet. Until they are, client links and PDFs carry your logo and colours on a seofixkit.com address."
      },
      {
        whenOn: "reportDomains",
        text: `Agency Workspace includes ${PAID_AGENCY_LIMITS.reportDomains} report domains.`
      }
    ],
    related: ["agency-white-label"]
  },
  {
    slug: "audit-widget",
    category: "agency",
    title: "Add the lead-capture audit widget to your site",
    summary: "Embed a free SEO check on your agency site and get each lead by email.",
    keywords: ["embed audit on my website", "widget", "embed", "lead", "iframe", "agency", "lead generation"],
    steps: [
      "Open **Alerts & API** and find **Audit widget**.",
      "Click **Get the widget**, then **Copy embed code**.",
      "Paste the code into any page of your site. Use **Preview** to see it first."
    ],
    body: [
      "Visitors enter their site and email and get a free check. Each lead is emailed to you and listed under Leads.",
      "Click **Turn off widget** to stop it at any time. The widget comes with Agency Workspace."
    ],
    related: ["agency-white-label"]
  },
  {
    slug: "client-reporting",
    category: "agency",
    title: "Run client reporting",
    summary:
      "Email each client a branded report after every check, with an AI summary you approve, and give them a portal.",
    keywords: [
      "client report",
      "scheduled report",
      "email report",
      "client summary",
      "approve",
      "portal",
      "client login",
      "work log",
      "agency"
    ],
    steps: [
      "On **Sites**, turn on the site's scheduled check, then choose **Email each report to a client** and add up to 5 client addresses.",
      "Pick a plain-language summary mode: none, **Draft it and hold the email for my approval**, or **Write it and send it**.",
      "With approval on, we email you when a report is ready. Open it, edit the summary on the **Agency** panel and press **Approve and send**.",
      "On the **Agency** page, give the client a portal login so they can sign in and see every report and proposal."
    ],
    body: [
      "Each client email carries your branding, a link to the report on your report domain and the PDF. Replies come to you, and clients can unsubscribe themselves.",
      {
        list: [
          "**Summary**: wins, problems and next steps in plain words, in the client's language. Edit any line, add a personal note, and pull in recent work from the work log.",
          "**Approval**: the client email waits until you approve. If you don't within 3 days, we send it without the summary or skip it, whichever you chose. Held reports show under **Awaiting approval** on the Agency page.",
          "**Send now**: email any report to the client from its summary card, up to 20 a day.",
          "**Portal**: clients sign in with their email, see only their own reports and proposals, approve or reject fixes and comment on problems. You get an email and a `portal.comment` webhook.",
          "**Work log**: every audit, applied fix, client link, proposal and note per client, for your monthly call."
        ]
      },
      "Agents can do all of this through the API and MCP: `set_client_report`, `publish_client_summary`, `send_client_report`, `invite_portal_user` and `add_work_log`. Client reporting comes with Agency Workspace."
    ],
    related: ["agency-white-label", "report-domains", "win-clients"]
  },
  {
    slug: "win-clients",
    category: "agency",
    title: "Win clients",
    summary:
      "Find local businesses, check their sites in bulk, send a priced proposal and onboard them with an intake form.",
    keywords: [
      "lead finder",
      "prospects",
      "proposal",
      "pitch",
      "new clients",
      "intake",
      "onboarding",
      "agency",
      "sales"
    ],
    steps: [
      "On the **Agency** page, open **Prospects** and use **Find leads**: pick a type of business and a city.",
      "Send the websites to **Check prospects**. Each gets a one-page check, and the list sorts the neediest first.",
      "Open a prospect's report and use **Make a proposal**: pick the fixes, set a price and add your booking link.",
      "When they say yes, send them the **New client intake** link from the Clients tab."
    ],
    body: [
      "Leads come from OpenStreetMap, with website, phone, email and address where the business listed them. You get 25 new searches a day, and repeating a search within 7 days is free.",
      "You can check 50 prospect sites a day. Download the list as CSV to load it into your CRM.",
      "A proposal page shows the scope, the price, the score the site would reach after the work and your booking link, in your branding. You get an email and a `proposal.viewed` webhook the first time the client opens it in a browser; link previews in Slack or chat apps and mail link scanners don't count. Withdraw a proposal any time from the Agency page.",
      "Each proposal has a next step and a date, two weeks out unless you pick another. The client sees both on the proposal. If the date passes and you haven't marked the client's answer, Home and the Proposals tab remind you to follow up. We never email your client about it. Mark **Client said yes** or **Client said no** from the proposal's menu.",
      "The intake form asks for goals, competitors, keywords and location. The answers land on the Agency page, ready to start the first audit.",
      "If an intake link was shared too widely or brings in junk answers, use **New link** in Clients > Settings or on the client's panel. The old link stops taking answers. **Turn off link** stops it with no replacement.",
      "Agents can run the same flow with `find_leads`, `start_prospects`, `create_proposal`, `create_intake_link` and `revoke_intake_link`. These tools come with Agency Workspace."
    ],
    related: ["client-reporting", "audit-widget", "agency-white-label"]
  },
  {
    slug: "teammates",
    category: "agency",
    title: "Invite teammates",
    summary: "Share your workspace with teammates, pick their role and assign them fixes.",
    keywords: [
      "add a user",
      "invite team member",
      "team",
      "teammate",
      "seats",
      "invite",
      "collaborate",
      "assign",
      "role",
      "viewer",
      "workspace",
      "2fa",
      "two-factor",
      "require passkey",
      "team members",
      "users",
      "permissions",
      "invite a colleague",
      "coworker"
    ],
    body: [
      "Open a report's **Repair board** and invite a teammate by email. They get an email, and once they sign in with that address and choose **Join**, they can open your workspace with your reports, sites and connections. Until then they show as **Invited, not joined yet**, and you can cancel the invite.",
      {
        list: [
          "**Admin**: everything an editor can do, plus adding teammates and changing connections and report domains.",
          "**Editor**: runs audits, assigns problems and marks fixes.",
          "**Viewer**: reads every report and its proof but can't change anything."
        ]
      },
      "Billing, your account, passkeys and API keys stay with you, the owner, whatever the role.",
      { heading: "Require a passkey" },
      "To stop a stolen email inbox from opening your clients' sites, turn on **Billing**, **Sign-in and security**, **Require a passkey for teammates**. Teammates then open your workspace only after signing in with a passkey or your company's single sign-on. Anyone who signs in with an email link stays in their own workspace, and their Overview shows a button to add a passkey and sign in with it. Single sign-on counts only from a company domain you've verified under **Require single sign-on**; a personal Google sign-in doesn't. A teammate who already has a passkey must sign in with it before adding another. A passkey added after an email-link sign-in opens your workspace only once you approve it under **Require a passkey for teammates**, or 24 hours after it was added, the teammate joined or you turned this on, whichever is latest, so you can choose **Block** if it wasn't them. You get an email when someone accepts your invite. Your choice covers your workspace only: other workspaces the teammate belongs to decide for themselves, and Block keeps that passkey out of your workspace without deleting it from their account. Every passkey a teammate adds or removes is emailed to them and to you, and shows in your account activity. Removing a passkey signs out the sessions it started. The setting shows how many teammates have a passkey and who still needs one.",
      "You can assign problems to teammates once they've joined. When you assign a problem, the teammate gets an email with a link to it. Teammates switch between your workspace and their own from **Workspace** at the bottom of the sidebar. Removing a teammate ends their access straight away.",
      `Workspaces hold up to ${PAID_AGENCY_LIMITS.teamSeats} teammates. An open invite takes a seat until it's accepted, declined or cancelled.`
    ],
    related: ["repair-queue", "agency-white-label"]
  },
  {
    slug: "install-app",
    category: "connect",
    title: "Install the app and get push alerts",
    summary: "Add SEO Fix Kit to your phone or desktop and get an alert when something needs you.",
    keywords: [
      "app",
      "install",
      "mobile",
      "iphone",
      "android",
      "push",
      "notifications",
      "pwa",
      "home screen",
      "mobile app"
    ],
    body: [
      {
        list: [
          "**iPhone and iPad**: open seofixkit.com in Safari, tap **Share**, then **Add to Home Screen**. Open SEO Fix Kit from the Home Screen.",
          "**Android**: open it in Chrome and tap **Install app** in the menu.",
          "**Mac and Windows**: in Chrome or Edge, click the install icon in the address bar."
        ]
      },
      { heading: "Push alerts" },
      "Open **Alerts & API** and turn on **Push notifications** on each device you want alerts on. Pick what you hear about: a critical change on a page, a drop in search clicks or rankings, a fixed problem that comes back, a broken connection, crawlers that stop visiting, an expiring domain, a failed audit, or a problem assigned to you.",
      "Each teammate turns push on for themselves. Workspace alerts go to everyone who opted in; assignments go only to the person assigned.",
      "Use **Send a test** to check it works. To stop, turn the switch off or block notifications in your browser."
    ],
    related: ["monitoring-and-alerts", "teammates"]
  },
  {
    slug: "plans",
    category: "plans",
    title: "Plans and what they unlock",
    summary: "The free audit, a one-time Fix Pack for one report, and the Pro and Agency Workspace plans.",
    keywords: [
      "how much is pro",
      "what is a fix pack",
      "what is fix pack",
      "how much",
      "subscribe",
      "agency workspace",
      "pricing",
      "plan",
      "fix pack",
      "pro",
      "agency",
      "free",
      "upgrade",
      "teaser",
      "unlock",
      "trial",
      "price",
      "cost",
      "subscription"
    ],
    body: [
      {
        list: [
          "**Free audit**: the score and the name of every problem found, by area and severity.",
          "**Fix Pack** (one-time): unlocks one report with every problem, its evidence and fixes, the fix files, a GitHub pull request or CMS apply, Google and Bing data, and a rerun. Paid search data covers that site for 30 days.",
          `**Pro** (billed monthly): every report you run unlocked, weekly checks on ${PAID_MONITOR_LIMIT} sites and backlinks, plus AI visibility on 3 sites, rankings and keywords while the pricing page lists them.`,
          `**Agency Workspace** (billed monthly): everything in Pro for ${PAID_AGENCY_LIMITS.clientSites} client sites, plus white label, report domains, the audit widget and ${PAID_AGENCY_LIMITS.teamSeats} teammates.`
        ]
      },
      "**Free Pro trial**: your first Pro plan starts with 7 free days. Add a card at checkout and nothing is charged until the trial ends. We email you two days before, and cancelling under Billing before then costs nothing. During the trial the paid-data allowance is $1 and AI visibility tracks one site. One trial per person. Installed from the Shopify App Store? The same trial runs on your Shopify bill: approve the charge in Shopify, with no card to add, and Shopify charges nothing until the trial ends.",
      { heading: "Upgrade from Pro to Agency" },
      "On **Billing**, choose **Upgrade to Agency**. You see the exact amount due today before anything is charged: the difference for the rest of this billing period, on the same card and subscription. Confirm with **Pay and upgrade**. If the payment fails you stay on Pro and nothing changes.",
      "Upgrading during the free trial costs nothing today. The trial carries on with Agency to its original end date, with the same trial limits and the same reminder email two days before. The first charge is the Agency price when the trial ends. On a Shopify bill it works the same way: approve the Agency charge in Shopify, and it shows the trial days you have left.",
      "Current prices are on [Pricing](/pricing). Checkout is handled by Dodo Payments, which charges any sales tax or VAT due."
    ],
    related: ["billing", "refunds", "referrals"]
  },
  {
    slug: "bigquery-export",
    updated: "2026-12-07",
    category: "connect",
    title: "Send your data to BigQuery",
    summary:
      "Export audits, problems, rankings, Google Maps and Business Profile results, review topics and AI answers to your own BigQuery dataset every day. Pro and Agency Workspace.",
    keywords: ["bigquery", "data warehouse", "export", "google cloud", "looker studio", "sql", "service account"],
    steps: [
      "In Google Cloud, create a service account with the **BigQuery Data Editor** and **BigQuery Job User** roles.",
      "Open the service account, then **Keys**, **Add key**, **Create new key** and choose **JSON**.",
      "Open a report, go to the **Pages** tab and find **Send audits, rankings, local results and AI answers to BigQuery**.",
      "Paste the JSON key. You can also set the project (it defaults to the key's own project), the dataset (`seo_fix_kit`) and the location (`US`), and choose **This site only** or **All my sites**.",
      "Click **Connect BigQuery**. We create the dataset and tables straight away, so a key that doesn't work is turned down at once."
    ],
    body: [
      "We fill eight tables, each partitioned by day: `audits`, `issues`, `ranks`, `local`, `business_profile`, `review_themes`, `ai_visibility` and `ai_traffic`. Problems you chose to ignore are left out. Each `local` row is one Google Maps keyword from a local check: points checked on the map grid, how many were in the top 3 (`top_three`, `top_three_share` from 0 to 1), the average Maps rank and that day's Google review count. Each `business_profile` row is one local check that read your connected Business Profile: views, calls, website clicks, direction requests, messages and bookings over the 28 days ending on `through`. Each `review_themes` row is one topic from a **What reviewers say** run: how many of your reviews mention it, the share that praise or complain about it (0 to 1), and the map-pack rivals' average (empty when no rival had enough reviews). Each `ai_traffic` row is one finished day, site and AI engine: visits from AI assistants counted by the real-visitor snippet (`sessions`), AI crawler visits from the crawler beacon (`crawls`), and imported Search Console AI Overview impressions or Bing Copilot citations (`ai_impressions`) and Search Console clicks from AI Overviews and AI Mode (`ai_clicks`, reported by Google since 1 December 2026). `ai_estimated` is true when those AI search numbers were spread from a weekly or monthly export or come from part of a day in a 24-hour export. `clarity_sessions` is the sessions Microsoft Clarity tagged as coming from that AI engine, when Clarity is connected; it's Clarity's own count and is never added to `sessions`. Late numbers, such as a Search Console or Bing import covering past days or crawler visits that arrive a day or two late, send that day again with a newer `exported_at`, so a day can appear more than once. Query the `ai_traffic_latest` view, which keeps the newest number in each column per day, site and engine. A re-sent day leaves `sessions` empty past 60 days and `crawls` empty past 120 days, because we no longer keep those visits; the view then keeps the number sent earlier. AI search days you clear on the AI search history card, or that a newer weekly or monthly import replaces, are sent again with `ai_impressions` and `ai_clicks` at 0, so the view drops the old numbers. A table that's missing, such as `local` for an export set up before it existed, is created on the next export. Each `ai_visibility` row also carries `branded` and `intent` for the question, the answer's `sentiment`, and the topics it judged negatively or positively (`negative_aspects`, `positive_aspects`), and the `market` (country) it was asked from. Each `ranks` row says which `engine` (google, bing or yahoo) and `device` (desktop or mobile) the check used, its country in `market`, and the city or ZIP in `place` and `place_code` (\"Whole country\" otherwise). `location` keeps the raw market key, such as `US:bing`, and `tags` lists the groups each keyword belongs to. Tables made before these columns existed gain them on the next export.",
      "New rows go out once a day, with up to 1000 rank or AI answer rows, 100 local checks, 100 review topic runs and 10 audits per run. When more is waiting, the next run starts within minutes. Click **Export now** to send new rows straight away (once every 10 minutes).",
      "Streaming rows into BigQuery needs billing switched on in the Google Cloud project. Your key is encrypted when it's saved and never shown again.",
      { heading: "Disconnect" },
      "Click **Disconnect** in the same panel. We delete the key. Data already in BigQuery stays there."
    ],
    related: ["plans", "api-keys"]
  },
  {
    slug: "callrail",
    category: "connect",
    title: "Count phone calls from CallRail as leads",
    summary:
      "Import calls from CallRail to see how many come from organic search, and whether they went up after your fixes.",
    keywords: ["callrail", "phone calls", "call tracking", "leads", "conversions", "organic calls"],
    steps: [
      "In CallRail, open **Settings**, then **API keys**, and create a v3 key.",
      "Open a report, go to the **Pages** tab and find **Count phone calls as leads**.",
      "Paste the key and click **Check key**. If the key can see more than one account, pick the account and, if you like, one company.",
      "Click **Connect**. We import the last 90 days straight away."
    ],
    body: [
      "Calls sync once a day after that, and **Sync now** pulls new calls whenever you need them. A large account can take a few syncs to catch up.",
      "The report's **Insights** tab then shows all calls, calls from organic search, first-time callers and qualified leads (calls CallRail marks as a good lead). It shows organic calls for the 28 days before and after your fixes, and organic calls per landing page.",
      "We only read calls, and only the time, landing page, source, medium, first-call flag and lead status. We store daily counts, never phone numbers or names.",
      "This comes with a Fix Pack, Pro or Agency Workspace.",
      { heading: "Disconnect" },
      "Click **Disconnect** in the same panel. We delete the key and every call count we imported."
    ],
    related: ["google-search-console", "plans"]
  },
  {
    slug: "microsoft-clarity",
    category: "connect",
    title: "Import Microsoft Clarity: frustrated visitors and AI referrals",
    seoTitle: "Microsoft Clarity import: rage clicks and AI referrals",
    summary:
      "Bring Clarity's daily numbers into your report to find pages that frustrate visitors and count visits from AI answers, with history past Clarity's 3-day limit.",
    keywords: [
      "clarity",
      "microsoft clarity",
      "rage clicks",
      "dead clicks",
      "quick backs",
      "script errors",
      "ux",
      "ai referrals",
      "chatgpt traffic",
      "copilot traffic"
    ],
    steps: [
      "In Clarity, open your project's **Settings**, then **Data Export**, and choose **Generate new API token**. Only a project admin can do this.",
      "Open the site's report, go to the **Pages** tab and find **Microsoft Clarity**.",
      "Paste the token and click **Connect Clarity**. We import the last 24 hours straight away."
    ],
    body: [
      "After that we import once a day, shortly after midnight UTC. Each import reads the 24 hours before it and is kept as one day, so your history grows past the 3 days Clarity's export covers. **Import now** pulls again during the day.",
      "Clarity allows 10 exports a day per project. Each import uses 2 of them, and we never use more than 6 in a day, so you keep 4 for your own tools. When today's exports are used up, the next import runs tomorrow.",
      {
        list: [
          "**Pages that frustrate visitors**: pages with at least 20 sessions where many sessions had rage clicks, dead clicks, quick backs, script errors, error clicks or excessive scrolling. Each one links to the page, says what share of sessions were affected and what to fix.",
          "**Visits from AI answers**: sessions Clarity tags with an AI channel or source, such as ChatGPT, Copilot, Perplexity, Gemini or Claude. They're Clarity's own count and are shown apart from Google Analytics and your speed snippet, so nothing is counted twice. The **Your visitors' speed** panel notes them too."
        ]
      },
      "We read totals per page and per channel and source only: sessions, page views, scroll depth, active time, and how many sessions had each kind of friction. We never read recordings, heatmaps or anything about a single visitor. The token is stored encrypted.",
      "**API and agents.** `GET /v1/sites/{host}/clarity?days=28` reads the stored days (1 to 90), and the MCP tool `get_clarity_insights` does the same. Neither calls Clarity, so they never use your daily exports. Looker Studio and BigQuery AI traffic rows carry Clarity's AI sessions in `clarity_sessions`.",
      "This is free on any account.",
      { heading: "Disconnect" },
      "Click **Disconnect** in the same panel. We delete the token and every day we imported for that site. To stop the token working everywhere, delete it in Clarity too."
    ],
    related: ["callrail", "privacy-analytics"]
  },
  {
    slug: "privacy-analytics",
    category: "connect",
    title: "Use Plausible, Matomo, Fathom, PostHog or Umami instead of GA4",
    seoTitle: "Use Plausible, Matomo or Umami instead of GA4",
    summary: "Bring search traffic from a privacy-first analytics tool into your reports, one site at a time.",
    keywords: [
      "plausible",
      "matomo",
      "fathom",
      "posthog",
      "umami",
      "analytics",
      "traffic",
      "privacy",
      "without ga4",
      "ga4 alternative"
    ],
    steps: [
      "Open **Sites & monitoring** and find **Traffic without GA4**. Your site needs to be verified first.",
      "Next to the site, click **Use Plausible, Fathom, Matomo, PostHog or Umami** and pick your tool.",
      "Fill in its details and click **Connect**. We test them by reading last week's search visits."
    ],
    body: [
      {
        list: [
          "**Plausible**: the site domain as Plausible shows it, and a Stats API key (Account settings, API keys, New API key, Stats API). Self-hosted? Add your https address.",
          "**Matomo**: your Matomo address, the site ID and an auth token (Administration, Personal, Security, Create new token). A view-only user is enough.",
          "**Fathom**: the site ID (it's in the embed code) and an API key with read access to the site (Settings, API).",
          "**PostHog**: the project ID (it's in the project's address) and a personal API key with Query read for this project (Settings, Personal API keys). For EU Cloud, add https://eu.posthog.com.",
          "**Umami**: the website ID (Settings, Websites, Edit) and an API key (Settings, API keys). Self-hosted? Add your address and use an API token."
        ]
      },
      "We only read visits from search engines: daily visits, entry pages and which engine sent them, from Google and Bing to DuckDuckGo, Ecosia, Brave and others. Every audit and weekly check reads the latest numbers when it runs. Your details are encrypted when they're saved.",
      "This comes with Pro or Agency Workspace, or with a Fix Pack for the 30 days after you buy it, on that site.",
      { heading: "Switch back" },
      "Click **Switch back to GA4** next to the site. Each site uses one traffic source at a time, so connecting a new one replaces the old one."
    ],
    related: ["google-search-console", "search-console-numbers"]
  },
  {
    slug: "deploy-hooks",
    category: "connect",
    title: "Audit your site after every Vercel or Netlify deploy",
    seoTitle: "Audit after every Vercel or Netlify deploy",
    summary:
      "Rerun the audit each time you ship to production and get the score change in your alert channels. Pro and Agency Workspace.",
    keywords: ["vercel", "netlify", "deploy", "deployment", "ci", "release", "after deploy"],
    steps: [
      "Turn on monitoring for the site.",
      "Open its report, go to the **Pages** tab and find **Audit this site each time you ship**.",
      "Choose **Vercel** or **Netlify** and click **Create my deploy hook URL**. Copy it now: we only show it once."
    ],
    body: [
      { heading: "Vercel" },
      "In your team's **Settings**, open **Webhooks** and click **Create webhook**. Pick the **Deployment succeeded** event and your project, then paste the URL. Copy the secret Vercel shows into **Vercel webhook secret** and click **Save secret**.",
      { heading: "Netlify" },
      "Open the site, then **Site configuration**, **Notifications** and **Deploy notifications**. Add an **HTTP POST request** for **Deploy succeeded** and paste the URL. To have Netlify sign each request, set a JWS secret token there and save the same token here.",
      { heading: "What happens on each deploy" },
      "When a production deploy succeeds, we rerun the site's audit and post the score change, new critical problems and what got fixed to your alert channels. The panel shows the last deploy and links to its report. Preview deploys, deploys for other domains and deploys that arrive within 10 minutes of the last audit are skipped.",
      "Once you save a secret, deploys that aren't signed with it are turned away.",
      { heading: "Remove it" },
      "Click **Remove deploy hook**, then delete it in Vercel or Netlify too. **Get a new URL** replaces the old URL, and the old one stops working."
    ],
    related: ["monitoring-and-alerts", "webhooks", "plans"]
  },
  {
    slug: "send-to-trackers",
    category: "connect",
    title: "Send problems to HubSpot, ClickUp, Trello, monday.com or Notion",
    seoTitle: "Send problems to HubSpot, Trello or Notion",
    summary: "Turn a report's problems into tasks, cards, items or pages in the tool your team already uses.",
    keywords: [
      "hubspot",
      "clickup",
      "trello",
      "monday",
      "monday.com",
      "notion",
      "tasks",
      "tickets",
      "project management",
      "issue tracker"
    ],
    steps: [
      "Open a report, go to the **Pages** tab and find **Put these problems where your team already works**.",
      "Pick your tool under **Issue tracker**, paste its details and click **Connect**.",
      "Click **Send problems**."
    ],
    body: [
      {
        list: [
          "**HubSpot**: a private app token (starts with pat-), your account ID and, if you like, an owner ID. Each problem becomes a CRM task due in 7 days.",
          "**ClickUp**: an API token (starts with pk_) and the list ID (the number after /li/ in the list's address). Each problem becomes a task tagged seo.",
          "**Trello**: an API key from a Power-Up, an API token and the list ID. Each problem becomes a card at the top of the list.",
          "**monday.com**: an access token (your avatar, Developers, My access tokens), the board ID and, if you like, a group ID. Each problem becomes an item, with the details posted as an update.",
          "**Notion**: an internal integration secret and the database link. Add the integration to the database under **Connections** first. Each problem becomes a page."
        ]
      },
      "We send critical problems and warnings, up to 25 per click; click again for the next batch. Each one gets what we saw, how to fix it, when it counts as done and a link back to the report. Problems already sent are skipped, and the panel lists everything that's already in a tracker.",
      "GitHub Issues, GitLab, Linear, Jira and Asana connect from the same panel. Your tokens are encrypted when they're saved.",
      { heading: "Disconnect" },
      "Click **Disconnect** next to the tool. Tasks already created stay where they are."
    ],
    related: ["repair-queue", "webhooks"]
  },
  {
    slug: "site-migration",
    category: "fixes",
    title: "Move to a new site without losing traffic",
    summary:
      "Build a redirect map from your old site to the new one, export it for your server or platform, and compare every page before you switch.",
    keywords: [
      "migration",
      "redirects",
      "redirect map",
      "301",
      "relaunch",
      "redesign",
      "new domain",
      "staging",
      "htaccess",
      "nginx",
      "domain move"
    ],
    steps: [
      "Audit the new or staging site as well as the old one.",
      "Open the old site's report, go to the **Insights** tab and find **Move to a new site without losing traffic**.",
      "Pick the new site's report. If you like, paste more old addresses, one per line.",
      "Click **Build the redirect map**."
    ],
    body: [
      "We collect old addresses from the crawl, Search Console, pages with backlinks, your sitemaps and the Wayback Machine, up to 5000. Each one is matched to a page on the new site as Sure, Likely, Check or No match, with its clicks and backlinks next to it so you fix the valuable ones first. Images and files map one to one. Pages with no match get no rule: rebuild them, or let them return 410.",
      "Export the map as a spreadsheet (CSV), nginx, Apache .htaccess, a Shopify import, Cloudflare bulk redirects, Netlify _redirects, vercel.json or next.config.js. If the old site's Shopify store is connected for fixes, you can add the Sure and Likely redirects to it in one click.",
      { heading: "Before and after, page by page" },
      "Under the map, we compare each old page with its match: whether it still loads and can be indexed, and whether the title, description, heading, text, internal links, structured data or score changed. Pages missing from the new site are listed too, and we warn you if the staging site blocks search engines."
    ],
    related: ["repair-queue", "first-audit"]
  },
  {
    slug: "key-page-watch",
    category: "connect",
    title: "Key-page watch: catch broken pages between weekly checks",
    seoTitle: "Key-page watch: catch broken pages early",
    summary:
      "Pro checks your most important pages every day and Agency every hour, and emails you when one breaks in a way that hurts search.",
    keywords: [
      "key pages",
      "watch",
      "noindex",
      "uptime",
      "monitor pages",
      "page broke",
      "robots",
      "canonical",
      "hourly"
    ],
    body: [
      "Turn on weekly checks for a site and we watch up to 10 key pages on top of the weekly audit: the start page, then the first pages from your latest report. You don't need to pick them.",
      "**Pro** checks them every day and **Agency Workspace** every hour. Each check looks at the status code, redirects, noindex in the page or header, the title, description, first heading, canonical and structured data.",
      "When a page breaks (it turns noindex, starts erroring, loses its title or gets blocked) we load it a second time to make sure, then email you and send a `page.critical_change` webhook to your alert channels. The email says what changed and on which page. If the change was on purpose, ignore the problem in your next report.",
      "On **Sites**, the line under each site shows how many key pages are watched, when they were last checked and the latest change.",
      { heading: "Turn it off" },
      "Turn off weekly checks for the site, or use **Stop audit emails** at the bottom of any alert email."
    ],
    related: ["monitoring-and-alerts", "webhooks", "plans"]
  },
  {
    slug: "ip-allowlist",
    category: "agency",
    title: "Only allow sign-ins and API keys from approved networks",
    seoTitle: "Limit sign-ins and API keys to your networks",
    summary: "Limit your workspace to your office or VPN addresses. It covers you, every teammate and every API key.",
    keywords: ["ip allowlist", "ip whitelist", "allowed networks", "vpn", "office ip", "security", "cidr"],
    steps: [
      "Open **Billing** and find **Sign-in and security**.",
      "Under **Allowed networks**, click **Set up**.",
      "Enter one IP address or range per line, like `203.0.113.0/24` or `2001:db8::/32`. **Add my address** fills in the network you're on now.",
      "Click **Save allowed networks**."
    ],
    body: [
      "After that, signing in and API key calls only work from those networks, for you, every teammate and every API key in the workspace. Teammates on another network land in their own workspace until they connect from an approved one. A change can take up to 30 seconds to apply everywhere.",
      "You can add up to 50 addresses or ranges, IPv4 or IPv6. Lines starting with `#` are notes.",
      "If the list leaves out the network you're on, we warn you before saving, because you'd lock yourself out. Click **Add** to include it, or save anyway if you mean it.",
      "Only the workspace owner can change the list, and each change appears in the activity log.",
      { heading: "Turn it off" },
      "Clear the box and click **Save allowed networks**. Any network works again."
    ],
    related: ["company-sso", "teammates", "api-keys"]
  },
  {
    slug: "company-sso",
    category: "agency",
    title: "Sign in with Google Workspace or Microsoft",
    summary: "Agency teams can sign in with their work account, and require it for everyone on their company domain.",
    keywords: [
      "sso",
      "single sign-on",
      "google workspace",
      "microsoft",
      "entra",
      "azure ad",
      "company domain",
      "work account",
      "saml",
      "okta"
    ],
    body: [
      {
        whenOff: "sso",
        text: "Google and Microsoft sign-in isn't switched on yet. Sign in with the email link for now."
      },
      "On the sign-in page, choose **Continue with Google** or **Continue with Microsoft**. It works for an Agency Workspace owner and their teammates. Everyone else signs in with the email link.",
      { heading: "Require it for your company domain" },
      {
        steps: [
          "Open **Alerts & API** and find **Require single sign-on**.",
          "Turn it on. It uses the domain of your own email address, so it needs a company domain, not Gmail or Outlook.com.",
          "Add the DNS TXT record it shows (name `_seofixkit-sso.yourdomain.com`) at your DNS provider, then click **Check DNS**."
        ]
      },
      "Once the domain is verified, everyone with an address on it signs in with Google Workspace or Microsoft instead of an email link. With Google, the account must be a Workspace account on that domain. Email links keep working until the record is verified.",
      "This comes with Agency Workspace. We only ask Google or Microsoft for your email address and a verified sign-in token.",
      { heading: "Turn it off" },
      "Turn off **Require single sign-on**. Email links work again for your domain."
    ],
    related: ["teammates", "ip-allowlist", "agency-white-label"]
  },
  {
    slug: "meta-templates",
    category: "fixes",
    title: "Fill in titles and descriptions with templates",
    summary:
      "Write one title, description and alt-text pattern per page type, preview the changes, and apply them to new pages every week.",
    keywords: [
      "meta templates",
      "title template",
      "description template",
      "alt text",
      "bulk titles",
      "product titles",
      "category pages"
    ],
    steps: [
      "Open a report and connect your CMS in **Apply the fixes in your CMS**.",
      "Open **Templates by page type** and fill in your shop or site name and brand.",
      "For each page type, write a title, meta description or image alt text pattern, like `{name} | {category} | {shop}`.",
      "Click **Save templates**. The changes join the fix preview, so you can check them before you apply."
    ],
    body: [
      "Patterns can use `{name}`, `{category}`, `{brand}`, `{shop}`, `{excerpt}` (descriptions only) and `{n}` (the image number, for alt text). Each pattern needs at least one of them. Anything a page doesn't have is left out, and a title that would be cut off in search loses its last part.",
      "We only touch titles and descriptions that are missing or weak, unless you tick **Also replace titles and descriptions that are already fine**. Results that come out too short or too long are skipped.",
      "Tick **Each week, apply the templates to new pages in your CMS after the audit runs** to keep new products and posts filled in. The panel shows what the last weekly run changed.",
      "Templates come with a Fix Pack for that report, Pro or Agency Workspace. To stop, untick the weekly box or clear a pattern and save."
    ],
    related: ["cms-fixes", "repair-queue", "index-now"]
  },
  {
    slug: "index-now",
    category: "fixes",
    title: "Tell Bing and other engines about every fix with IndexNow",
    seoTitle: "Tell Bing about every fix with IndexNow",
    summary: "Fixes you apply through a connected CMS are announced to Bing, Yandex, Seznam and Naver straight away.",
    keywords: ["indexnow", "index now", "bing", "yandex", "fast indexing", "recrawl", "key file"],
    body: [
      "Connect your CMS in a report's **Apply the fixes in your CMS** panel. If your site doesn't have its IndexNow key file yet, or it has a different one, a fix called **IndexNow key file** appears in the preview. Apply it like any other fix.",
      "Once the key file is live, the panel says **IndexNow is on**. From then on, every change you apply, by hand or by the weekly template run, is announced through IndexNow, which shares it with Bing, Yandex, Seznam and Naver. You don't need a Bing connection for this.",
      "It works with WordPress, the edge worker and Shopify. On Shopify, if the panel asks, approve SEO Fix Kit's updated permissions in your Shopify admin and reconnect once, so the key file can be added.",
      "Google doesn't use IndexNow. Google picks up changes from your sitemap and its normal crawling.",
      "To stop, undo the key file fix. Without a matching key file, nothing is sent."
    ],
    related: ["cms-fixes", "bing-webmaster-tools", "meta-templates"]
  },
  {
    slug: "excel-export",
    category: "report",
    title: "Download problems and tables as Excel",
    summary:
      "Export a report's problems as an Excel workbook, or any table as Excel, CSV or a paste for Google Sheets.",
    keywords: ["excel", "xlsx", "export", "spreadsheet", "csv", "google sheets", "download"],
    body: [
      "In a report, open the **More actions** menu (the three dots at the top) and click **Download report (Excel)**, just under **Download report (PDF)**. The workbook has a **Problems** sheet with each problem's severity, category, page, evidence, fix and points, plus one sheet per type of problem.",
      "To download only the problems you are looking at, click **Download this list (Excel)** or **Download this list (CSV)** in the same menu. That workbook holds the list on one sheet, also named **Problems**.",
      "Every other table in the app has **Download CSV**, **Download Excel** and **Copy for Sheets**: crawled pages, AI visibility, clients and more. In the new look they sit under **Export** above the table. Each Excel file holds that table on one sheet.",
      "Excel files hold up to 100000 rows. Very long cells are shortened to fit Excel's limit.",
      "Downloads come with the same access as the report itself: a Fix Pack for that report, Pro or Agency Workspace."
    ],
    related: ["read-report", "share-report"]
  },
  {
    slug: "n8n",
    category: "api",
    title: "Automate with n8n",
    summary: "Start audits, read problems and react to alerts in n8n workflows with the SEO Fix Kit community node.",
    keywords: ["n8n", "automation", "workflow", "community node", "zapier alternative", "trigger"],
    body: [
      {
        note: "The community node is built and waiting to be published to n8n. Until it appears, point an n8n Webhook node at our [webhooks](/docs/webhooks) and call the API with an HTTP Request node."
      },
      {
        steps: [
          "In n8n, open **Settings**, **Community Nodes**, **Install** and enter `n8n-nodes-seofixkit`.",
          "Create an API key under **Alerts & API**, **API keys**.",
          "In n8n, add a **SEO Fix Kit API** credential and paste the key."
        ]
      },
      "The **SEO Fix Kit** node can **Start Audit**, **Get Audit**, **Get Issues** (one item per problem), **Find Latest Audit**, **Check a Page**, **Add a Site**, **Check Prospect Sites**, **Send Review Requests**, **Create Client Report Link**, **Email Report to Client**, **Record Outreach**, **Add to Do-Not-Contact** (for example when your CRM marks someone unsubscribed), **Add a Chart Note**, **Submit URLs to Bing**, **Ask About an Audit**, **Track AI Questions**, **Run AI Visibility Check** and **Get AI Visibility**. AI agents in n8n can use it as a tool too.",
      "The **SEO Fix Kit Trigger** node starts a workflow when an event happens, such as an audit finishing, a page breaking, search clicks dropping or a fix being applied. Turning the workflow on creates the webhook for you, turning it off removes it, and every delivery is verified before the workflow runs.",
      "You can have up to 5 API keys at a time, and 5 active webhooks with a Fix Pack, 25 on Pro or 100 on Agency Workspace. Each switched-on Zap or n8n workflow uses one webhook. A webhook can be limited to chosen sites, so each client's alerts can go to their own channel."
    ],
    related: ["api-keys", "webhooks", "mcp"]
  },
  {
    slug: "billing",
    category: "plans",
    title: "Manage billing, cancel or pause your plan",
    summary:
      "Cancel or pause in the app, switch plans, update your card, download invoices and what happens when a payment fails.",
    keywords: [
      "stop being charged",
      "charged twice",
      "billing",
      "invoice",
      "receipt",
      "cancel",
      "pause",
      "downgrade",
      "card",
      "payment",
      "annual",
      "yearly",
      "failed payment",
      "renewal",
      "data allowance",
      "paid data",
      "cancellation",
      "cancel subscription",
      "unsubscribe",
      "invoicing",
      "invoices",
      "upgrade"
    ],
    body: [
      "Open **Billing** in the app. It shows your plan, when it renews and your payment history. Click **Manage billing** to update your card, change your billing details or download invoices.",
      "Plans renew automatically, monthly or yearly. To pay yearly, tick **Pay yearly** when you upgrade. We email you before each yearly renewal.",
      { heading: "Paid data" },
      "Pro and Agency Workspace include a monthly paid data allowance. It covers rank checks, AI Overviews, the Maps grid, search volumes, AI answers from every engine we track, keyword, traffic and backlink research, Amazon search positions, content scores, local citation checks, competitor ads and AI drafts. The **Paid data** card on the Billing page shows how much is left and what used it this month, and the same meter sits on the rankings, AI visibility, research and competitor ads panels. When it runs out, those pause until the 1st, or until you add a top-up. If one day ever uses half the month, which normal use never does, your paid data pauses until midnight UTC so a fault can't use up the rest, and the meter says when it resumes. Your audits, fixes and Search Console data keep working.",
      { heading: "Cancel your plan" },
      "Click **Cancel plan** next to your renewal date on the Billing page. You can tell us why, and depending on the reason you may see one offer before you confirm: a pause, a cheaper plan, yearly billing or a discount. Take it or click **Cancel** anyway: there is only ever one offer.",
      "Your plan stays on until the end of the period you paid for and doesn't renew. Changed your mind? Click **Keep my plan** any time before it ends. Afterwards, reports you made on the plan stay readable for 14 days and are kept for 30 days, then deleted. See [How long reports are kept](/docs/report-history).",
      { heading: "Pause instead" },
      "When a pause is offered, pick 1, 2 or 3 months. You aren't charged while paused, reports you made stay readable, and the plan resumes on its own. Click **Resume now** on the Billing page to come back early.",
      { heading: "Move from Agency Workspace to Pro" },
      "If price is the reason you cancel Agency Workspace, you can switch to Pro instead. Every report stays unlocked and weekly checks and AI answer tracking carry on, while client branding, report domains and the audit widget turn off. The switch happens at your next renewal, so nothing changes until then.",
      { heading: "If a payment fails" },
      "We email you straight away and retry the card. Your reports and settings stay safe. If it still fails we remind you on day 3 and day 7, and the reminders stop as soon as the card works. Update your card under **Billing** and the plan picks up where it left off. Banks sometimes block a first foreign charge, so a quick OK to your bank can also fix it.",
      { heading: "Plans billed through Shopify" },
      "Installed through the Shopify App Store? Your plan is billed on your Shopify bill. Click **Cancel plan** on the Billing page to cancel it here, with no need to uninstall the app or email us. Shopify stops the charge at once and credits the unused days to your next Shopify bill. Shopify has no pause for app plans, so pausing isn't offered. If Shopify freezes the plan because the store's bill is unpaid, pay that bill in Shopify admin and the plan comes back on its own."
    ],
    related: ["refunds", "plans", "delete-account"]
  },
  {
    slug: "refunds",
    category: "plans",
    title: "Refunds",
    summary: "When a Fix Pack or a Pro or Agency plan payment can be refunded, and how to ask for one.",
    keywords: ["charged twice", "refund", "money back", "chargeback", "guarantee", "reimbursement"],
    body: [
      {
        list: [
          "**Fix Pack**: a full refund within 14 days if the repair pass hasn't started. After work starts, we review each request case by case.",
          "**Plans**: your first plan payment is refundable within 14 days, including the first payment after a free trial. Any charge after you cancelled, and any duplicate charge, is refunded in full.",
          "**Installed from the Shopify App Store?** The same rules apply. Ask through Support, and the refund comes back as a credit on your Shopify bill. Once it's refunded, what it paid for turns off: a refunded Fix Pack stops, and a refunded add-on's extra limits or credit end. A refunded Shopify plan ends at once, and Shopify stops billing it. If you cancelled the plan first, Shopify has already credited the unused days, so a refund covers only the days you used."
        ]
      },
      "Email [support@seofixkit.com](mailto:support@seofixkit.com) from your account's address to ask. The full rules are in the [terms](/terms#refunds)."
    ],
    related: ["billing", "plans"]
  },
  {
    slug: "referrals",
    category: "plans",
    title: "Give 20%, get 20%",
    summary: "Share your referral link: friends get 20% off their first Fix Pack, and you get 20% off your next one.",
    keywords: [
      "discount code",
      "affiliate program",
      "referral",
      "refer",
      "affiliate",
      "commission",
      "partner",
      "discount",
      "invite friend",
      "coupon"
    ],
    body: [
      {
        whenOff: "referrals",
        text: "Referrals aren't open yet. When they open, your link appears on the **Billing** page and this page will say so."
      },
      "Your link is on the **Billing** page under **Give 20%, get 20%**. It looks like seofixkit.com/?ref=YOURCODE.",
      "Anyone who signs up through it and hasn't paid before gets 20% off their first Fix Pack, applied at checkout.",
      "When their Fix Pack is paid (and not refunded), you get a one-time 20% discount on your next Fix Pack or first month of Pro."
    ],
    related: ["plans", "billing"]
  },
  {
    slug: "delete-account",
    category: "plans",
    title: "Export your data or delete your account",
    summary: "Download everything stored under your email as JSON, or delete your account and its data.",
    keywords: ["delete", "export", "gdpr", "data", "privacy", "close account", "download my data", "remove account"],
    body: [
      "On **Billing**, **Download my data** gives one JSON file with every record stored under your email, including your content briefs, drafts and recent draft versions. API keys, share links and secrets are left out.",
      "**Delete account** asks you to type your email to confirm. It takes effect at once and removes reports, sites, checks, alerts, API keys, team, widget and settings. Payment records are kept, with personal details removed.",
      "Deleting the account cancels any Pro or Agency plan at once, including a paused or on-hold one, so nothing renews. A plan paid through Shopify is cancelled in Shopify too. There is no refund for the rest of the period. Wait for any Fix Pack in progress or open refund to finish first. The [privacy policy](/privacy) lists every processor."
    ],
    related: ["billing"]
  },
  {
    slug: "api-keys",
    category: "api",
    title: "API keys and the REST API",
    summary: "Create a key, send it as a Bearer token, and start audits, read results and manage sites over HTTPS.",
    keywords: ["api docs", "sdk", "api", "key", "token", "rest", "bearer", "developer", "endpoint", "rate limit"],
    steps: [
      "Open **Alerts & API** and click **Create API key**. Copy it now: it's shown once and starts with `sfk_live_`.",
      "Send it as `Authorization: Bearer sfk_live_...` on every request to `https://seofixkit.com/v1/...`."
    ],
    body: [
      {
        code: 'curl -X POST https://seofixkit.com/v1/audits \\\n  -H "Authorization: Bearer $SEOFIXKIT_KEY" \\\n  -H "content-type: application/json" \\\n  -d \'{"url":"https://example.com/"}\''
      },
      "Poll `GET /v1/audits/{audit_id}` until `status` is `complete`, or subscribe to the `audit.completed` [webhook](/docs/webhooks). Then read `/issues` or `/report`.",
      { heading: "Manage sites" },
      'Add sites with `POST /v1/projects` or `POST /v1/projects/bulk`. Then `GET /v1/sites/{host}/settings` shows verification, the weekly check, uptime and page segments, and `PATCH` the same path changes them, for example `{"weekly_check":{"enabled":true,"interval_days":7}}`. Every endpoint is listed at `/docs/api`.',
      { heading: "Limits" },
      "API audits share your account's audit limits. Page checks: 60 an hour and 500 a day per key. Search Console: 300 queries an hour, 500 URL inspections and 40 opportunity reports a day.",
      "To keep a client or script within budget, choose Set cap next to a key under Alerts & API. Each API call and each MCP tool call uses one unit. Once a key reaches its monthly cap it gets a 429 with code `API_KEY_MONTHLY_LIMIT` until the 1st of next month (UTC), with a Retry-After header. Your other keys keep working. Every key can send up to 300 requests a minute; past that it gets a 429 with code `API_KEY_RATE_LIMIT` and a Retry-After of a few seconds. A request refused for its input (a 400 or 404, for example) doesn't use a unit. Capped keys also get `RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset` headers on every response, and `GET /v1/usage` (or the `get_usage` MCP tool) shows any key's units used this month and how much of your data allowance is left.",
      "When you create a key, choose when it expires: 30 days, 90 days, 1 year or never. The expiry date shows next to the key, and we email you a week before it stops working. An expired key gets a 401 with code `API_KEY_EXPIRED`. Create a new key and swap it in.",
      { heading: "Read-only keys" },
      "Choose **Read only** before you click **Create API key** to make a key that can read everything and run lookups (fix previews, keyword and backlink research, page and draft checks, Search Console queries) but can never change anything. Applying or rolling back fixes, starting audits, changing sites, posting and sending all get a 403 with code `READ_ONLY_KEY`, over the REST API and MCP alike. Use one for scheduled agents and dashboards, so a prompt injection in a page an agent reads can't publish anything.",
      { heading: "Keys that change your connected sites" },
      'A key can read your connected CMS (fix previews, applied changes, redirects) with the `cms:read` scope, which every key from Alerts & API has. Applying fixes, undoing them and setting redirects through the API or MCP also need `cms:write`. Tick **Can change connected sites** when you create the key to add it (`"cms_write": true` in the API). A key without it gets a 403 with code `API_KEY_SCOPE`. Leave it off for keys you paste into the WordPress plugin, a Google Doc or anywhere shared. AI assistants you connect by signing in get both scopes, because you approve each one, unless you tick **Read-only (can\'t change connected sites)** on the approval screen.',
      { heading: "Brand and country filters" },
      'Search Console queries can split branded from non-branded searches with the filter `{"dimension":"brandedClassification","expression":"NON_BRANDED"}`. Google accepts only `equals` here and won’t combine it with a query filter. To match several countries or devices in one call, use `filterLists`, for example `[{"dimension":"device","expressions":["MOBILE","TABLET"]}]`.',
      "Without a paid plan, results are a teaser with `teaser: true` and an `upgrade_url`."
    ],
    related: ["webhooks", "mcp"]
  },
  {
    slug: "webhooks",
    category: "api",
    title: "Webhooks",
    summary: "Get a signed POST when an audit finishes, a page breaks, or a fix is confirmed or regresses.",
    keywords: [
      "webhook",
      "events",
      "signature",
      "hmac",
      "zapier",
      "callback",
      "audit.completed",
      "redeliver",
      "test event",
      "web hook"
    ],
    body: [
      "Add an endpoint under **Alerts and webhooks** on Alerts & API, or with `POST /v1/webhooks`.",
      { heading: "Only for some sites" },
      "To send one client's alerts to their own channel, tick their sites under **Only for these sites** when you add the endpoint, or pass `sites` (like `[\"example.com\"]`) to `POST /v1/webhooks`. Each endpoint in the list shows its sites, or **All sites**. A site-limited endpoint only gets events about its sites, plus account-wide events that aren't about any one site. `connection.broken` reaches it only when the broken connection is about one of its sites; a broken Google or other account-wide connection goes only to endpoints with no site limit. The Zapier and n8n triggers have the same **Only for site** option.",
      { heading: "Limits" },
      "You can have 5 active endpoints, 25 on Pro and 100 on Agency. Zaps and n8n workflows count too, since each one adds an endpoint. Remove one to add another.",
      { heading: "Events" },
      "`audit.completed`, `audit.failed` (the default pair), `page.critical_change`, `large_crawl.created`, `large_crawl.ready_to_merge` (sent when every page is crawled and the site summary is ready), and `repair_action.drafted`, `.approved`, `.applied`, `.fixed`, `.regressed`, `.client_approved` and `.client_rejected` (a client decided on a fix in your portal).",
      "Alerts: `rank.dropped` (a tracked keyword fell more than its allowed positions, or left the top 3 or top 10, listed in `left`; Google drops also carry `google_update` and up to three `google_updates`, each with `name`, `start`, `end` (empty while still rolling out) and `url`, when a Google ranking update ran in the past 7 days; Bing and Yahoo drops never do), `rank.improved` (rose by that many places, or entered the top 3 or top 10), `rank.page_changed` (a different page now ranks), `traffic.dropped`, `ai_visibility.citation_lost`, `ai_visibility.dropped` (AI answers name the brand 10 or more points less often than at the last full check, with the two checks' 95% ranges not overlapping, or a competitor overtook its share of voice, listed in `overtakenBy`), `ai_visibility.area_dropped` (named less in a city or service area in local mode), `ai_visibility.sentiment_dropped` (the share of AI answers that are negative or mixed about the brand rose 15 or more points since the last full check), `crawlers.silent`, `connection.broken`, `review.low_star` (a new 1 or 2 star review on Google, Facebook, Tripadvisor or Trustpilot, named in `source`), `review.reply_rejected` (Google rejected an automatic review reply, so automatic replies were paused), `listing.status_changed` (Google suspended, disabled or unverified a Business Profile, marked it a duplicate, or restored it; each entry in `locations` has `state` and `previous`), `link.lost` (a link you won, or a strong link a scheduled audit found, was removed or made nofollow; `source` is `profile` for the second), `link.gained` (a scheduled audit found new links to your site, by default only from sites at least as strong as your typical linking site; one entry per linking site, with `pages` for how many of its pages are new and `regained` when a link you were told was lost is back, on the same page or, for a site with no other live link, a new one; a site already alerted alerts again for a new page after 30 days; `scope` is `all` when Every new link is on, set in the app or with `PATCH /v1/link-alerts`), `site.expiring`, `lead.created` (a new audit-widget lead), `comment.mentioned` (a teammate was @mentioned), `content.grade_dropped` (a page's monthly content grade fell 10 or more points), and for agencies `client_report.sent` (a scheduled report reached a client), `proposal.viewed` (a client first opened a proposal) and `portal.comment` (a client commented in the portal).",
      { heading: "Verify the signature" },
      "Each request carries `x-seofixkit-event` and `x-seofixkit-signature: t=<unix time>,v1=<hex>`. The `v1` value is an HMAC-SHA256 of `<t>.<raw body>` keyed with your endpoint's `whsec_` secret, shown once when you create it.",
      {
        code: 'import crypto from "node:crypto";\n\nfunction verify(header, rawBody, secret) {\n  const { t, v1 } = Object.fromEntries(header.split(",").map((part) => part.split("=")));\n  const expected = crypto.createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex");\n  const fresh = Math.abs(Date.now() / 1000 - Number(t)) < 300;\n  return fresh && crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(v1));\n}'
      },
      { heading: "Delivery" },
      "Respond with a 2xx within 5 seconds. A timeout, 408, 429 or 5xx is retried once right away, then again after 1, 5, 30, 120 and 720 minutes. Redirects are not followed.",
      { heading: "Test, history and redelivery" },
      "`POST /v1/webhooks/{id}/test` sends a signed `webhook.test` event now, so you can check your endpoint and your signature check before a real event arrives. `GET /v1/webhooks/{id}/deliveries` lists the last 30 days of deliveries, newest first, with the status your endpoint answered and the error. `POST /v1/webhooks/{id}/deliveries/{delivery_id}/redeliver` sends a delivery again with the same event `id`, so an endpoint that skips events it has seen skips it too. Tests and redeliveries are sent once and are limited to 20 an hour for each endpoint.",
      "Slack, Teams, Discord and Google Chat URLs get a formatted message instead. See [Weekly checks, uptime and alerts](/docs/monitoring-and-alerts)."
    ],
    related: ["api-keys", "monitoring-and-alerts"]
  },
  {
    slug: "mcp",
    category: "api",
    title: "Use SEO Fix Kit in Claude, Cursor, Codex or Windsurf (MCP)",
    seoTitle: "Use SEO Fix Kit in Claude, Cursor or Codex (MCP)",
    summary:
      "Add the MCP server, sign in in your browser, and let your AI assistant run audits and fix what it finds in your codebase.",
    keywords: [
      "claude code",
      "mcp",
      "claude",
      "cursor",
      "codex",
      "windsurf",
      "ai assistant",
      "agent",
      "skill",
      "model context protocol"
    ],
    body: [
      "The server is `https://seofixkit.com/mcp`. Your client opens a browser window to sign in. No API key and no Google Cloud setup.",
      { heading: "Claude Code" },
      { code: "claude mcp add --transport http seofixkit https://seofixkit.com/mcp" },
      "Then run `/mcp` and choose Authenticate.",
      { heading: "Claude.ai and Claude Desktop" },
      "Open Settings, Connectors, **Add custom connector**, and enter `https://seofixkit.com/mcp`.",
      { heading: "Cursor" },
      { code: '{ "mcpServers": { "seofixkit": { "url": "https://seofixkit.com/mcp" } } }' },
      "Save it as `.cursor/mcp.json`.",
      { heading: "Codex" },
      { code: "codex mcp add seofixkit --url https://seofixkit.com/mcp" },
      { heading: "Windsurf" },
      { code: '{ "mcpServers": { "seofixkit": { "serverUrl": "https://seofixkit.com/mcp" } } }' },
      { heading: "Clients without browser sign-in" },
      "Send an API key as `Authorization: Bearer sfk_live_...`. See [API keys](/docs/api-keys).",
      { heading: "Tools" },
      "Audits (page_check, start_audit, get_audit_issues, get_audit_report and more), links, paid ads, local (the Maps rank grid, Business Profile performance, review replies, posts and profile edits), and with Search Console connected the `gsc_` tools for striking-distance pages, CTR leaks, comparison and question searches and URL inspection. Tools that change anything outside your account ask you to confirm first.",
      { heading: "Skills" },
      "`npx skills add seofixkit.com` installs 21 skills that tell your assistant how to use the tools: site audit and fix, a scheduled Find, Draft, Publish, Watch loop with cron and GitHub Action templates, fixes applied straight in your CMS, Search Console, a weekly what-moved check-in, keyword gap and money pages, SERP research and keyword clustering, competitor strategy, link prospecting, Reddit threads that rank, ranking in AI answers, a free no-account AI search audit, AI answer readiness, content briefs, pre-publish and deploy checks, backlink audits, Bing and Copilot, SEO vs paid search, international SEO, and local SEO with your Business Profile. Add `--skill seofixkit-weekly-check` for just one. The loop's daily GitHub Action opens its pull request as the Claude GitHub App, so install that app on the repo; your CI and preview deploys then run on the pull request, which they don't for one opened with the default `GITHUB_TOKEN`.",
      "Every skill, with what to ask it: [Agent skills](/agent-skills).",
      "In Claude Code you can also install them with the MCP server in one step: `/plugin marketplace add Nishfleet/seo-fix-kit`, then `/plugin install seofixkit@seofixkit`. Already installed? Run `/plugin update seofixkit@seofixkit` to get the latest skills, or turn on auto-update for the seofixkit marketplace in `/plugin`."
    ],
    related: ["api-keys", "google-search-console"]
  }
];

const BY_SLUG = new Map(HELP_ARTICLES.map((article) => [article.slug, article]));

/** @param {unknown} slug */
export const helpArticle = (slug) => BY_SLUG.get(String(slug || "")) || null;

export const HELP_PATHS = HELP_ARTICLES.map((article) => `/docs/${article.slug}`);

for (const article of HELP_ARTICLES) article.updated ||= UPDATED;

/** @typedef {{ heading?: string, steps?: string[], list?: string[], code?: string, whenOff?: string, whenOn?: string, text?: string, note?: string, install?: string, label?: string }} HelpBlock */
/** @typedef {{ [link: string]: unknown, features?: Record<string, boolean | undefined> }} HelpInstalls */

/** @param {string | HelpBlock} block @param {string} origin @param {HelpInstalls} [installs] */
const markdownBlock = (block, origin, installs = {}) => {
  /** @param {string} text */
  const links = (text) => text.replace(/\]\((\/[^)\s]*)\)/g, `](${origin}$1)`);
  if (typeof block === "string") return links(block);
  if (block.heading) return `## ${block.heading}`;
  if (block.steps) return block.steps.map((step, index) => `${index + 1}. ${links(step)}`).join("\n");
  if (block.list) return block.list.map((item) => `- ${links(item)}`).join("\n");
  if (block.code) return `\`\`\`\n${block.code}\n\`\`\``;
  if (block.whenOff)
    return installs.features?.[block.whenOff] === false
      ? `> ${links(/** @type {string} whenOff blocks carry text */ (block.text))}`
      : "";
  if (block.whenOn)
    return installs.features?.[block.whenOn] === false
      ? ""
      : links(/** @type {string} whenOn blocks carry text */ (block.text));
  if (block.note) return `> ${links(block.note)}`;
  if (block.install) return installs[block.install] ? `[${block.label}](${installs[block.install]})` : "";
  return "";
};

/** @param {(typeof HELP_ARTICLES)[number]} article @param {string} origin @param {HelpInstalls} [installs] */
export function helpArticleMarkdown(article, origin, installs = {}) {
  const parts = [`# ${article.title}`, article.summary];
  if (article.steps) parts.push(markdownBlock({ steps: article.steps }, origin));
  for (const block of article.body) parts.push(markdownBlock(block, origin, installs));
  if (!parts.at(-1)) parts.pop();
  const related = /** @type {(typeof HELP_ARTICLES)[number][]} filter(Boolean) drops unknown slugs */ (
    (article.related || []).map(helpArticle).filter(Boolean)
  );
  if (related.length)
    parts.push(`## Related\n${related.map((item) => `- [${item.title}](${origin}/docs/${item.slug})`).join("\n")}`);
  parts.push(`Source: ${origin}/docs/${article.slug} (updated ${article.updated})`);
  return `${parts.join("\n\n")}\n`;
}
