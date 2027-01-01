import { SEO_CHECKLIST } from "./free-tools/checklist.js";

export const CHECKLIST_SIZE = SEO_CHECKLIST.reduce((total, group) => total + group.items.length, 0);

/** @param {...string} rows */
const lines = (...rows) => `${rows.join("\n")}\n`;
/** @param {string[][]} rows */
const csv = (rows) =>
  `${rows.map((row) => row.map((cell) => (/[",\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell)).join(",")).join("\n")}\n`;

export const TEMPLATES = [
  {
    slug: "seo-audit-report",
    title: "SEO audit report template",
    summary:
      "A clear structure for writing up a site audit: summary, score, top problems with evidence, and a fix plan in order.",
    format: "Markdown",
    filename: "seo-audit-report-template.md",
    useWhen: [
      "You audit a site for your own team or a client and need a write-up people will actually read.",
      "You want every problem to carry its evidence, its fix and how to check it worked."
    ],
    content: lines(
      "# SEO audit: {{site}}",
      "",
      "Audit date: {{date}} · Pages checked: {{pages}} · Prepared by: {{name}}",
      "",
      "## Summary",
      "",
      "- Score: {{score}}/100",
      "- Critical problems: {{critical}} · Warnings: {{warnings}}",
      "- The three fixes that matter most: {{fix 1}}, {{fix 2}}, {{fix 3}}",
      "",
      "## Top problems",
      "",
      "For each problem, keep the same five parts.",
      "",
      "### 1. {{problem title}}",
      "",
      "- Pages affected: {{count}} (examples: {{url}}, {{url}})",
      "- Why it matters: {{one sentence on the effect on search or visitors}}",
      "- Evidence: {{what the page returns: status code, tag, header, screenshot}}",
      "- Fix: {{the exact change, with code if possible}}",
      "- How to check: {{what to look for after the fix ships}}",
      "",
      "## Fix plan",
      "",
      "| Order | Fix | Pages | Owner | Due |",
      "| --- | --- | --- | --- | --- |",
      "| 1 | {{fix}} | {{count}} | {{owner}} | {{date}} |",
      "| 2 | {{fix}} | {{count}} | {{owner}} | {{date}} |",
      "",
      "## What was checked",
      "",
      "Crawling and indexing, on-page tags, structured data, internal links, speed, mobile, security, and AI crawler access.",
      "",
      "## Not covered",
      "",
      "{{anything out of scope, such as rankings, backlinks or paid search}}",
      "",
      "Rerun the audit after the fixes ship and attach the before-and-after scores."
    )
  },
  {
    slug: "client-seo-report",
    title: "Monthly client SEO report template",
    summary:
      "A white-label monthly report for agencies: results in plain words first, then work done, then next month.",
    format: "Markdown",
    filename: "client-seo-report-template.md",
    useWhen: [
      "You send clients a monthly update and want it short, honest and in the same order every month.",
      "You put your agency's name on it, not the tools you use."
    ],
    content: lines(
      "# {{client}}: SEO report for {{month}}",
      "",
      "Prepared by {{agency}} · {{date}}",
      "",
      "## This month in one paragraph",
      "",
      "{{What changed, in plain words. Lead with the result the client cares about: enquiries, sales or visits.}}",
      "",
      "## Results",
      "",
      "| Measure | Last month | This month | Change |",
      "| --- | --- | --- | --- |",
      "| Clicks from Google | {{n}} | {{n}} | {{%}} |",
      "| Impressions | {{n}} | {{n}} | {{%}} |",
      "| Organic conversions | {{n}} | {{n}} | {{%}} |",
      "| Site health score | {{n}} | {{n}} | {{+/-}} |",
      "| AI answer citations | {{n}} | {{n}} | {{+/-}} |",
      "",
      "## Work done",
      "",
      "- {{fix}}: {{pages}} pages, confirmed fixed by a rerun on {{date}}",
      "- {{fix}}",
      "",
      "## What we found",
      "",
      "- {{new problem or opportunity, and why it matters}}",
      "",
      "## Next month",
      "",
      "1. {{priority}}",
      "2. {{priority}}",
      "",
      "## Needs from you",
      "",
      "- {{approvals, content, access}}",
      "",
      "Questions: {{contact}}"
    )
  },
  {
    slug: "technical-seo-checklist",
    title: "Technical SEO checklist tracker",
    summary:
      "A technical SEO checklist of fifty checks across crawling, indexing, tags, links, speed, structured data and AI crawlers, as a spreadsheet you can tick off.",
    format: "CSV",
    filename: "technical-seo-checklist.csv",
    useWhen: [
      "You launch, redesign or migrate a site.",
      "You want a shared tracker with an owner and status for each check. Open it in Google Sheets or Excel."
    ],
    interactive: "/tools/seo-checklist",
    interactiveLabel: `Try the shorter ${CHECKLIST_SIZE}-item checklist`,
    content: csv([
      ["Area", "Check", "Status", "Owner", "Notes"],
      ...[
        ["Crawling", "robots.txt returns 200 and blocks nothing you want indexed"],
        ["Crawling", "CSS and JavaScript are not blocked in robots.txt"],
        ["Crawling", "XML sitemap lists only canonical, indexable 200 URLs"],
        ["Crawling", "Sitemap is listed in robots.txt and submitted in Search Console and Bing"],
        ["Crawling", "Sitemap lastmod dates change only when content changes"],
        ["Crawling", "No redirect chains or loops on internal links"],
        ["Crawling", "Missing pages return 404 or 410, not 200"],
        ["Crawling", "No infinite URL spaces from filters, calendars or parameters"],
        ["Crawling", "HTTP redirects to HTTPS in one hop; www and non-www resolve to one host"],
        ["Indexing", "Every page that should rank is indexable (200, no noindex, self-canonical)"],
        ["Indexing", "No stray noindex in meta tags or X-Robots-Tag headers"],
        ["Indexing", "Canonical tags point at the preferred, indexable URL"],
        ["Indexing", "Main content, links and tags are in the raw HTML, not only after JavaScript"],
        ["Indexing", "Mobile and desktop serve the same content and markup"],
        ["Tags", "Every page has a unique, specific title"],
        ["Tags", "Every important page has a unique meta description"],
        ["Tags", "One H1 per page, headings in order"],
        ["Tags", "Images have alt text; decorative images use empty alt"],
        ["Tags", "html lang attribute is set and correct"],
        ["Tags", "Open Graph title, description, URL and image on shareable pages"],
        ["Links", "No internal links to 404s or redirects"],
        ["Links", "Every page has at least one internal link (no orphans)"],
        ["Links", "Key pages are within three clicks of the homepage"],
        ["Links", "Anchor text describes the target page"],
        ["Links", "Paid and affiliate links use rel=sponsored"],
        ["Speed", "LCP under 2.5 s at the 75th percentile of real visits"],
        ["Speed", "INP under 200 ms"],
        ["Speed", "CLS under 0.1"],
        ["Speed", "Server response (TTFB) under 0.8 s"],
        ["Speed", "Text compressed with gzip or Brotli"],
        ["Speed", "Static assets cached for a long time with versioned file names"],
        ["Speed", "Images sized for display, in WebP or AVIF, with width and height set"],
        ["Speed", "Hero image is not lazy-loaded"],
        ["Structured data", "Organization markup with logo and sameAs on the homepage"],
        ["Structured data", "Product, Article, LocalBusiness or other markup matches the visible page"],
        ["Structured data", "BreadcrumbList on deep pages"],
        ["Structured data", "No structured data errors in Search Console's rich result reports"],
        ["International", "hreflang sets are reciprocal, self-referencing and include x-default"],
        ["International", "No automatic redirects by IP address or browser language"],
        [
          "AI search",
          "AI crawlers you want (GPTBot, OAI-SearchBot, ClaudeBot, PerplexityBot) are allowed in robots.txt"
        ],
        ["AI search", "AI crawlers are not blocked by the CDN or firewall"],
        ["AI search", "Answers to key questions sit near the top of the page in plain HTML"],
        ["AI search", "Optional: llms.txt summarises your key pages"],
        ["Security", "Valid TLS certificate with more than 30 days left"],
        ["Security", "No mixed content on HTTPS pages"],
        ["Security", "No public .git or .env files"],
        ["Monitoring", "Search Console and Bing Webmaster Tools verified for every host"],
        ["Monitoring", "Analytics records organic landing pages and conversions"],
        ["Monitoring", "Alerts for 5xx errors, noindex changes and robots.txt changes"],
        ["Monitoring", "Audit rerun after every release that changes templates"]
      ].map(([area, check]) => [area, check, "Not started", "", ""])
    ])
  },
  {
    slug: "robots-txt-ai-crawlers",
    title: "robots.txt for AI crawlers",
    summary:
      "A commented robots.txt that lets AI search and answer bots in, with an optional block for model-training crawlers.",
    format: "Text",
    filename: "robots.txt",
    useWhen: [
      "You want to be cited by ChatGPT, Claude, Perplexity and Copilot but decide separately about training.",
      "Your current robots.txt blocks bots by accident."
    ],
    interactive: "/tools/robots-txt",
    content: lines(
      "# robots.txt for {{site}}",
      "# Search and AI answer crawlers: allowed, so your pages can be found and cited.",
      "",
      "User-agent: *",
      "Allow: /",
      "Disallow: /cart",
      "Disallow: /account",
      "",
      "# OpenAI: OAI-SearchBot powers ChatGPT search results; ChatGPT-User fetches pages a user asks about.",
      "User-agent: OAI-SearchBot",
      "User-agent: ChatGPT-User",
      "Allow: /",
      "",
      "# Anthropic: Claude-SearchBot indexes for search; Claude-User fetches pages a user asks about.",
      "User-agent: Claude-SearchBot",
      "User-agent: Claude-User",
      "Allow: /",
      "",
      "# Perplexity",
      "User-agent: PerplexityBot",
      "User-agent: Perplexity-User",
      "Allow: /",
      "",
      "# Meta AI search",
      "User-agent: meta-webindexer",
      "Allow: /",
      "",
      "# Amazon: Amzn-SearchBot feeds Alexa and Alexa for Shopping answers; Amzn-User fetches pages a user asks about.",
      "User-agent: Amzn-SearchBot",
      "User-agent: Amzn-User",
      "Allow: /",
      "",
      '# Model training crawlers. Keep "Allow: /" to permit training, or change it to "Disallow: /" to opt out.',
      "# Opting out of these does not remove you from Google Search, Bing or the answer bots above.",
      "User-agent: GPTBot",
      "User-agent: ClaudeBot",
      "User-agent: Google-Extended",
      "User-agent: Applebot-Extended",
      "User-agent: CCBot",
      "User-agent: meta-externalagent",
      "User-agent: Amazonbot",
      "Allow: /",
      "",
      "Sitemap: https://{{site}}/sitemap.xml",
      "",
      "# Check your CDN or firewall too: many block AI crawlers before robots.txt is ever read."
    )
  },
  {
    slug: "llms-txt-starter",
    title: "llms.txt starter",
    summary:
      "A ready-to-fill llms.txt that gives AI tools a short, honest guide to your site and its most useful pages.",
    format: "Markdown",
    filename: "llms.txt",
    useWhen: [
      "You want coding agents and AI tools to find your docs, pricing and key pages quickly.",
      "You keep it short and true. It is optional and does not replace crawlable pages."
    ],
    interactive: "/tools/llms-txt",
    content: lines(
      "# {{Company name}}",
      "",
      "> {{One sentence: what you do and for whom.}}",
      "",
      "{{Two or three sentences of plain facts: where you operate, what it costs or how to buy, and what you do not do.}}",
      "",
      "## Key pages",
      "",
      "- [Pricing](https://{{site}}/pricing): {{plans and prices}}",
      "- [Product](https://{{site}}/product): {{what it does}}",
      "- [About](https://{{site}}/about): {{who runs it}}",
      "- [Contact](https://{{site}}/contact): {{how to reach you}}",
      "",
      "## Docs",
      "",
      "- [Getting started](https://{{site}}/docs/start): {{first steps}}",
      "- [API](https://{{site}}/docs/api): {{what the API does}}",
      "",
      "## Optional",
      "",
      "- [Blog](https://{{site}}/blog): {{topics}}"
    )
  },
  {
    slug: "site-migration-redirect-map",
    title: "Site migration redirect map",
    summary:
      "A site migration redirect map is the spreadsheet for moving to a new domain, platform or URL structure without losing traffic: old URL, new URL, status and checks.",
    format: "CSV",
    filename: "redirect-map.csv",
    useWhen: [
      "You change domain, CMS or URL structure.",
      "You need every old URL that earns traffic or links mapped to its closest new page before launch day."
    ],
    interactive: "/tools/redirects",
    content: csv([
      [
        "Old URL",
        "New URL",
        "Redirect type",
        "Clicks (last 3 months)",
        "Referring domains",
        "Checked after launch",
        "Notes"
      ],
      ["https://old.example.com/", "https://www.example.com/", "301", "", "", "No", "Homepage"],
      [
        "https://old.example.com/products/blue-shoe",
        "https://www.example.com/shoes/blue",
        "301",
        "",
        "",
        "No",
        "Closest equivalent"
      ],
      ["https://old.example.com/discontinued", "", "410", "", "", "No", "Removed on purpose, no equivalent"]
    ])
  },
  {
    slug: "seo-fix-tracker",
    title: "SEO fix tracker",
    summary:
      "Track each SEO problem from found to confirmed fixed, with evidence and a recheck date, so nothing is marked done on trust.",
    format: "CSV",
    filename: "seo-fix-tracker.csv",
    useWhen: [
      "Several people fix problems from one audit.",
      "You want a record that each fix was checked on the live site, not just ticked."
    ],
    content: csv([
      [
        "Problem",
        "Severity",
        "Pages",
        "Example URL",
        "Evidence",
        "Fix",
        "Owner",
        "Status",
        "Shipped on",
        "Rechecked on",
        "Result"
      ],
      ["Missing title", "Critical", "", "", "", "", "", "Open", "", "", ""],
      ["Broken internal link", "Warning", "", "", "", "", "", "Open", "", "", ""]
    ])
  },
  {
    slug: "content-brief",
    title: "SEO content brief template",
    summary:
      "An SEO content brief is one page that tells a writer the search intent, the questions to answer, the sources to cite and the links to add.",
    format: "Markdown",
    filename: "seo-content-brief-template.md",
    useWhen: [
      "You hand a page to a writer or an AI tool and want it to match what searchers need.",
      "You want the answer AI engines can quote near the top."
    ],
    content: lines(
      "# Content brief: {{working title}}",
      "",
      "- Main query: {{query}} · Monthly searches: {{n}}",
      "- Search intent: {{learn / compare / buy / find}}",
      "- Page URL: {{/path}} · Writer: {{name}} · Due: {{date}}",
      "",
      "## Answer first",
      "",
      "{{The one- or two-sentence answer that should appear right under the H1.}}",
      "",
      "## Questions to answer (one H2 each)",
      "",
      "1. {{question}}",
      "2. {{question}}",
      "3. {{question}}",
      "",
      "## What the top results cover that we must too",
      "",
      "- {{topic}}",
      "",
      "## What we add that they do not",
      "",
      "- {{first-hand experience, data, examples}}",
      "",
      "## Sources to cite",
      "",
      "- {{source and link}}",
      "",
      "## Internal links",
      "",
      "- Link to: {{page}} with anchor {{text}}",
      "- Link from: {{page}}",
      "",
      "## Title and description",
      "",
      "- Title: {{under 60 characters}}",
      "- Meta description: {{one or two sentences}}",
      "",
      "## Author",
      "",
      "{{Who writes it and why they know this topic.}}"
    )
  }
];

export const TEMPLATE_TYPES = { Markdown: "text/markdown", CSV: "text/csv", Text: "text/plain" };
