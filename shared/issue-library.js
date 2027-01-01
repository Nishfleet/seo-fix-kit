import { issueSlugFor } from "./issue-match.js";

export const ISSUE_AREAS = [
  { id: "content", title: "Titles, headings and content" },
  { id: "indexing", title: "Crawling and indexing" },
  { id: "links", title: "Links" },
  { id: "international", title: "International" },
  { id: "structured-data", title: "Structured data" },
  { id: "speed", title: "Speed" },
  { id: "ai", title: "AI search" },
  { id: "security", title: "Security and trust" },
  { id: "local", title: "Local and stores" }
];

const GOOGLE = "https://developers.google.com/search/docs";

export const ISSUE_LIBRARY = [
  {
    slug: "missing-title",
    area: "content",
    name: "Missing or weak title",
    why: "The title is the clickable headline in search results and the text on the browser tab. Without a clear one, search engines write their own and fewer people click.",
    fix: [
      "Write a title that names what this page offers, in about 50 to 60 characters.",
      "Put the main topic first and the brand last.",
      "Use each title on one page only."
    ],
    example: "<title></title> on /pricing",
    source: `${GOOGLE}/appearance/title-link`
  },
  {
    slug: "long-title",
    area: "content",
    name: "Long title",
    why: "Search results cut off long titles, so the end of yours won't show and searchers miss it.",
    fix: ["Cut the title to about 60 characters.", "Keep the main topic in the first few words."],
    example: "Title is 94 characters on /blog/guide",
    source: `${GOOGLE}/appearance/title-link`
  },
  {
    slug: "duplicate-titles",
    area: "content",
    name: "Duplicate title tags",
    why: "When several pages share a title, search engines can't tell which one to show and may pick the wrong page.",
    fix: [
      "Give every page a title that says what makes it different.",
      "On templates, build the title from the page's own name, not a site-wide default."
    ],
    example: '12 pages share the title "Home | Example"',
    source: `${GOOGLE}/appearance/title-link`
  },
  {
    slug: "missing-meta-description",
    area: "content",
    name: "Missing meta description",
    why: "Search engines often use the meta description as the text under your link. A clear one earns more clicks; a missing or shared one gets replaced with whatever text the engine finds.",
    fix: [
      "Write 1 to 2 sentences (about 150 characters) that say what the page offers and who it's for.",
      "Use a different description on every page."
    ],
    example: "No meta description found in the rendered page.",
    source: `${GOOGLE}/appearance/snippet`
  },
  {
    slug: "missing-h1",
    area: "content",
    name: "Missing H1",
    why: "The H1 is the main heading. It tells visitors and search engines what the page is about.",
    fix: [
      "Add one H1 at the top of the page that names its topic.",
      "If your theme shows the page name as styled text, make that element an h1."
    ],
    example: "No rendered H1 found on /services",
    source: `${GOOGLE}/fundamentals/seo-starter-guide`
  },
  {
    slug: "multiple-h1",
    area: "content",
    name: "Multiple H1s and heading order",
    summary:
      "Why several H1s or skipped heading levels make a page's outline unclear, and how to put its headings back in order.",
    why: "Headings are the outline of a page. Google copes with several H1s, so they are not a ranking problem, but skipped levels, several H1s or the same H1 on many pages make that outline unclear to people using screen readers.",
    fix: [
      "Make the heading that names the page's topic the H1, then use H2 for sections and H3 inside them.",
      "Don't skip a level, and keep the H1 short and specific to the page."
    ],
    example: "3 H1 elements on /",
    source: "https://www.w3.org/WAI/tutorials/page-structure/headings/"
  },
  {
    slug: "thin-content",
    area: "content",
    name: "Thin content",
    summary:
      "Why pages with very little text often miss what searchers want, and what to add so search engines and AI answers have something to quote.",
    why: "Google has no minimum word count, but pages with very little text often miss what searchers want, and leave little for a search engine or an AI answer to understand or quote.",
    fix: [
      "Add the details a buyer needs: what it is, who it's for, price, how it works, answers to common questions.",
      "Merge near-empty pages into a stronger page and redirect them."
    ],
    example: "41 words of visible text on /services/plumbing",
    source: `${GOOGLE}/fundamentals/creating-helpful-content`
  },
  {
    slug: "near-duplicate-content",
    area: "content",
    name: "Duplicate and overlapping pages",
    why: "When two pages say nearly the same thing or chase the same search, they split clicks and links, and neither ranks as well as one strong page would.",
    fix: [
      "Pick the page that should rank and make it the most complete.",
      "Merge the others into it and 301-redirect them, or rewrite them for a different search."
    ],
    example: "/pricing and /plans are 92% similar",
    source: `${GOOGLE}/crawling-indexing/consolidate-duplicate-urls`
  },
  {
    slug: "noindex",
    area: "indexing",
    name: "Noindex found",
    why: "A noindex tag or header tells search engines to drop the page from results. On a page you want found, it removes all its search traffic.",
    fix: [
      "Remove the noindex meta tag or X-Robots-Tag header from pages that should appear in search.",
      "In WordPress, check Settings, Reading, and your SEO plugin's per-page setting."
    ],
    example: '<meta name="robots" content="noindex"> on /pricing',
    source: `${GOOGLE}/crawling-indexing/block-indexing`
  },
  {
    slug: "missing-canonical",
    area: "indexing",
    name: "Canonical tag problems",
    why: "The canonical tag tells search engines which URL is the main version of a page. Missing or conflicting canonicals split ranking signals across copies.",
    fix: [
      'Add <link rel="canonical" href="..."> with the page\'s preferred, absolute URL.',
      "Make it agree with og:url, the sitemap and internal links.",
      "Never point a canonical at a noindex page or at page 1 of a paginated list."
    ],
    example: "No rendered rel=canonical tag found on /blog/post",
    source: `${GOOGLE}/crawling-indexing/consolidate-duplicate-urls`
  },
  {
    slug: "robots-txt",
    area: "indexing",
    name: "robots.txt problems",
    why: "robots.txt controls what search engines may crawl. A missing file is fine, but a wrong rule can hide your whole site, your CSS or your sitemap.",
    fix: [
      "Serve a plain-text robots.txt at the site root.",
      "Remove Disallow rules that cover pages, CSS or JavaScript you want crawled.",
      "Add a Sitemap: line with your sitemap's full URL."
    ],
    example: "Disallow: / for User-agent: *",
    source: `${GOOGLE}/crawling-indexing/robots/intro`
  },
  {
    slug: "sitemap",
    area: "indexing",
    name: "Sitemap problems",
    summary: "What an XML sitemap is for, what goes wrong when it is missing or out of date, and how to fix it.",
    why: "A sitemap tells search engines which URLs you want indexed. One that lists redirects, errors or noindex pages, or leaves pages out, wastes crawls and hides new pages.",
    fix: [
      "Serve sitemap.xml with only final, indexable, canonical URLs that return 200.",
      "Regenerate it automatically when pages change.",
      "Submit it in Search Console and Bing Webmaster Tools."
    ],
    example: "Sitemap lists 14 URLs that redirect",
    source: `${GOOGLE}/crawling-indexing/sitemaps/overview`
  },
  {
    slug: "soft-404",
    area: "indexing",
    name: "Soft 404s",
    why: "When a missing page answers 200 instead of 404, search engines can index empty or error pages and waste crawls on them.",
    fix: [
      "Make unknown URLs return a real 404 status.",
      "Keep a helpful 404 page with links to your main sections and search."
    ],
    example: "/this-page-does-not-exist answered 200",
    source: `${GOOGLE}/crawling-indexing/http-network-errors`
  },
  {
    slug: "javascript-content",
    area: "indexing",
    name: "Content that needs JavaScript",
    why: "Google renders JavaScript later and not always fully, and most AI crawlers don't run it at all. Text and links that only appear after scripts run may never be seen.",
    fix: [
      "Server-render or pre-render the main text, headings and navigation links.",
      "Use real <a href> links, not click handlers.",
      "Fix script errors that stop the page from rendering."
    ],
    example: "Raw HTML has 0 words; the rendered page has 820",
    source: `${GOOGLE}/crawling-indexing/javascript/javascript-seo-basics`
  },
  {
    slug: "viewport-and-basics",
    area: "content",
    name: "Missing viewport, language, charset or doctype",
    why: "These small tags tell phones how wide the page is, screen readers and translators which language it's in, and browsers how to read the characters. Missing ones cause zoomed-out mobile pages and garbled text.",
    fix: [
      'Add <meta name="viewport" content="width=device-width, initial-scale=1">.',
      'Set <html lang="en"> (or your language).',
      'Start with <!doctype html> and <meta charset="utf-8"> as the first tag in the head.'
    ],
    example: "No lang attribute on the html element",
    source: `${GOOGLE}/specialty/international/managing-multi-regional-sites`
  },
  {
    slug: "internal-links",
    area: "links",
    name: "Weak internal linking",
    why: "Search engines find and weigh pages by following links. Pages that few others link to, or that sit many clicks deep, get crawled less and rank lower.",
    fix: [
      "Link to important pages from the menu, the homepage and related articles.",
      "Keep key pages within 3 clicks of the homepage.",
      'Use descriptive anchor text, not "click here".'
    ],
    example: "/services/roofing has 1 internal link and is 5 clicks deep",
    source: `${GOOGLE}/crawling-indexing/links-crawlable`
  },
  {
    slug: "broken-links",
    area: "links",
    name: "Broken and redirecting links",
    why: "Broken links send visitors and crawlers to dead ends, and links through redirects waste crawl time and leak ranking signals.",
    fix: [
      "Update each link to point straight at the final working URL.",
      "Redirect removed pages to their closest replacement."
    ],
    example: "/about links to /team, which returns 404",
    source: `${GOOGLE}/crawling-indexing/links-crawlable`
  },
  {
    slug: "parameter-urls",
    area: "indexing",
    name: "Parameter, faceted and trailing-slash URLs",
    why: "The same content under many URLs (filters, sort orders, tracking parameters, with and without a slash) splits signals and burns crawl budget.",
    fix: [
      "Pick one URL format and redirect the others to it.",
      "Point canonicals of filtered pages at the main category page.",
      "Don't link to tracking-parameter URLs internally."
    ],
    example: "/shoes?sort=price and /shoes both return 200",
    source: `${GOOGLE}/crawling-indexing/url-structure`
  },
  {
    slug: "indexable-user-pages",
    area: "indexing",
    name: "Indexable share, print, search and user pages",
    why: "Internal search results, share links, print copies and thin profile, comment or wishlist pages add nothing new to the index. Anyone can create them, so they fill up with spam and duplicates and compete with your real pages for crawling and ranking.",
    fix: [
      "Add a noindex robots tag (or X-Robots-Tag header) to search results, share links and thin user pages.",
      "Point print and share copies of a page at the original with a canonical tag.",
      "Keep them crawlable in robots.txt, so search engines can see the noindex.",
      "Leave them out of your sitemap."
    ],
    example: "/search?q=shoes and /recipe/cake/print are both indexable",
    source: `${GOOGLE}/crawling-indexing/block-indexing`
  },
  {
    slug: "hreflang",
    area: "international",
    name: "Hreflang problems",
    why: "Hreflang tells search engines which language or country version to show. Missing return links, invalid codes or no x-default make them ignore the whole set.",
    fix: [
      "List every language version on every version, including the page itself.",
      "Use valid codes like en, en-GB or es-MX.",
      "Add an x-default for visitors who match no version.",
      "Point hreflang only at indexable, canonical URLs."
    ],
    example: "/fr/ lists /en/ but /en/ doesn't list /fr/",
    source: `${GOOGLE}/specialty/international/localized-versions`
  },
  {
    slug: "social-preview",
    area: "content",
    name: "Social preview tags",
    why: "Open Graph and Twitter tags decide the title, text and image shown when someone shares your page. Without them, shares look broken and get fewer clicks.",
    fix: ["Add og:title, og:description, og:url and og:image.", "Use a 1200 by 630 image that loads over HTTPS."],
    example: "og:image is missing on /",
    source: "https://ogp.me/"
  },
  {
    slug: "core-web-vitals",
    area: "speed",
    name: "Slow pages and Core Web Vitals",
    why: "Slow loading, late interactivity and jumping layouts frustrate visitors and are part of how Google ranks pages.",
    fix: [
      "Compress and resize the largest image and load it first.",
      "Defer scripts the first view doesn't need.",
      "Reserve space for images, ads and embeds so the layout doesn't jump."
    ],
    example: "Largest Contentful Paint 4.8 s on mobile",
    source: "https://web.dev/articles/vitals"
  },
  {
    slug: "page-weight",
    area: "speed",
    name: "Heavy pages and render-blocking files",
    why: "Every extra kilobyte and request delays the first view, most on phones and slow networks.",
    fix: [
      "Serve images at the size they display, in WebP or AVIF, and lazy-load those below the fold.",
      "Turn on Brotli or gzip compression and long cache lifetimes for static files.",
      "Remove unused scripts and third-party tags."
    ],
    example: "2.4 MB of images on /",
    source: "https://web.dev/articles/fast"
  },
  {
    slug: "ai-crawlers-blocked",
    area: "ai",
    name: "AI crawlers blocked",
    summary:
      "Answer crawlers like OAI-SearchBot let AI assistants quote and link your pages. Training crawlers like GPTBot only collect text, so you can block them separately.",
    why: "AI assistants have two kinds of crawler. Search and answer crawlers, such as OAI-SearchBot, ChatGPT-User, Claude-SearchBot, Claude-User and PerplexityBot, fetch a page so the assistant can quote and link it; block them and you lose that visibility. Training crawlers, such as GPTBot, ClaudeBot, Google-Extended and CCBot, collect text to train models; blocking them is a choice that keeps you in AI answers. A robots.txt rule or a firewall setting can shut out either kind without you noticing.",
    fix: [
      "Allow the search and answer crawlers (OAI-SearchBot, ChatGPT-User, Claude-SearchBot, Claude-User, PerplexityBot, Perplexity-User) in robots.txt if you want to be quoted in AI answers.",
      "Decide on training crawlers (GPTBot, ClaudeBot, Google-Extended, Applebot-Extended, CCBot) separately. Blocking them keeps your text out of model training and does not remove you from AI answers or Google Search; our own robots.txt blocks them.",
      "Check your CDN's bot settings (for example Cloudflare's AI crawler blocking), which can refuse answer crawlers that robots.txt allows."
    ],
    example: "robots.txt disallows OAI-SearchBot and PerplexityBot",
    source: "https://platform.openai.com/docs/bots"
  },
  {
    slug: "llms-txt",
    area: "ai",
    name: "llms.txt",
    why: "llms.txt is an optional Markdown map of your site for AI assistants. It's not required by Google, but it helps tools that read it find your key pages.",
    fix: [
      "Serve /llms.txt with a one-line summary of the site and links to your most useful pages.",
      "Generate one with the free llms.txt tool."
    ],
    example: "/llms.txt returns 404",
    source: "https://llmstxt.org/"
  },
  {
    slug: "ai-answer-readiness",
    area: "ai",
    name: "AI answer readiness",
    why: "AI answers quote pages that state facts plainly: who, what, price, date, author and sources, with each question answered in its own section.",
    fix: [
      "Open each page with a direct, factual first paragraph.",
      "Answer the questions buyers ask under their own headings.",
      "Show authors and dates, cite sources, and use the same name for your business everywhere."
    ],
    example: "First paragraph doesn't state what the product does",
    source: "https://seofixkit.com/ai-answer-readiness"
  },
  {
    slug: "security-headers",
    area: "security",
    name: "Security headers, HTTPS and cookies",
    why: "Browsers warn visitors about insecure pages and forms, and missing headers leave the site open to clickjacking and script injection. Trust signals matter to people and to search engines.",
    fix: [
      "Serve everything over HTTPS with HSTS and TLS 1.2 or newer.",
      "Add Content-Security-Policy, X-Content-Type-Options and Referrer-Policy headers.",
      "Mark cookies Secure and HttpOnly, and update libraries with known vulnerabilities."
    ],
    example: "No Strict-Transport-Security header",
    source: "https://owasp.org/www-project-secure-headers/"
  },
  {
    slug: "unsafe-site",
    area: "security",
    name: "Site listed as unsafe",
    why: "Google Safe Browsing flags show a red warning before anyone reaches your site and can drop it from results.",
    fix: [
      "Find and remove the malware, phishing page or hacked content.",
      "Request a review under Security issues in Search Console."
    ],
    example: "Safe Browsing: social engineering",
    source: `${GOOGLE}/monitor-debug/security/malware`
  },
  {
    slug: "accessibility",
    area: "content",
    name: "Accessibility barriers",
    summary: "The accessibility problems that block people and search engines on a page, and how to fix each one.",
    why: "Missing alt text, unlabelled fields and poor contrast shut out people using screen readers or keyboards, and many of the same signals help search engines understand the page.",
    fix: [
      "Give every meaningful image short alt text.",
      "Label every form field and keep IDs unique.",
      "Keep text contrast at 4.5:1 or more."
    ],
    example: "6 images without alt text on /",
    source: "https://www.w3.org/WAI/standards-guidelines/wcag/"
  },
  {
    slug: "local-seo",
    area: "local",
    name: "Local SEO: NAP, citations and Business Profile",
    why: "Local rankings depend on a consistent business name, address and phone everywhere, a complete Google Business Profile and LocalBusiness markup on your site.",
    fix: [
      "Show the same name, address and phone on every page and every directory.",
      "Fill in your Business Profile: categories, hours, description and website.",
      "Add LocalBusiness JSON-LD to your contact or location pages."
    ],
    example: "Phone on Yelp differs from the site",
    source: "https://support.google.com/business/answer/7091"
  },
  {
    slug: "product-markup",
    area: "local",
    name: "Product and store markup",
    why: "Product markup with price, stock, shipping and returns makes products eligible for rich results, Google Shopping's free listings and AI shopping answers.",
    fix: [
      "Add Product JSON-LD with offers (price, currency, availability) on every product page.",
      "Add shipping and return policies, and ProductGroup for variants.",
      "Keep the markup in step with the page and your Merchant Center feed."
    ],
    example: "Product page has no offers.price",
    source: `${GOOGLE}/appearance/structured-data/merchant-listing`
  },
  {
    slug: "mobile-parity",
    area: "indexing",
    name: "Phones get different content",
    why: "Google indexes the mobile version of your site. If phones get less text, fewer links or different markup than desktop, that's what Google ranks.",
    fix: [
      "Serve the same main content, links and structured data to phones and desktops.",
      "If you send different HTML by device, add a Vary: User-Agent header."
    ],
    example: "Mobile page has 3 internal links; desktop has 48",
    source: `${GOOGLE}/crawling-indexing/mobile/mobile-sites-mobile-first-indexing`
  },
  {
    slug: "link-attributes",
    area: "links",
    name: "Link attributes and backlink health",
    why: 'Paid and user-submitted links need rel="sponsored" or rel="ugc". Repeated exact-match anchors look manipulative, and links to dead pages waste their authority.',
    fix: [
      "Mark paid links sponsored and comment or forum links ugc.",
      "Redirect URLs that other sites link to but that now 404.",
      "Ask sites to fix or restore lost links worth keeping."
    ],
    example: "14 backlinks point at /old-pricing, which returns 404",
    source: `${GOOGLE}/crawling-indexing/qualify-outbound-links`
  },
  {
    slug: "tracking-tags",
    area: "security",
    name: "Analytics, ad tags and consent",
    why: "Missing analytics or conversion tags leave gaps in what you can measure, and ad tags that fire before consent can break privacy law in the EU and UK.",
    fix: [
      "Load the same analytics and conversion tags on every page.",
      "Use a consent banner with Google Consent Mode v2 (ad_user_data and ad_personalization)."
    ],
    example: "Google Ads tag runs on /checkout with no consent banner",
    source: "https://developers.google.com/tag-platform/security/guides/consent"
  },
  {
    slug: "site-hygiene",
    area: "content",
    name: "Site hygiene",
    summary: "Small site-wide faults that add up, how to spot them, and how to fix each one.",
    why: "Small slips like lorem ipsum, a missing favicon or a missing privacy link make a site look unfinished to visitors and reviewers, and some (a missing privacy link on forms) carry legal risk.",
    fix: [
      "Remove placeholder text and outdated meta keywords.",
      "Add a favicon, a privacy policy link near every form, and your key pages to the main menu.",
      "Give the homepage one clear call to action."
    ],
    example: '"Lorem ipsum" on /about',
    source: `${GOOGLE}/appearance/favicon-in-search`
  },
  {
    slug: "structured-data",
    area: "structured-data",
    name: "Missing or broken structured data",
    why: "Structured data (JSON-LD) tells search engines and AI answers exactly what a page is: a product, an article, a business. Broken or missing markup loses rich results and clear citations.",
    fix: [
      "Add JSON-LD that matches what the page visibly shows: Organization and WebSite on the homepage, Product on product pages, Article on posts.",
      "Validate it with Google's Rich Results Test.",
      "Remove markup for rich results Google has retired."
    ],
    example: "Product page has no Product schema",
    source: `${GOOGLE}/appearance/structured-data/intro-structured-data`
  },
  {
    slug: "search-console-signals",
    area: "indexing",
    name: "Search Console signals",
    why: "Your own Search Console data shows pages close to page one, results that get fewer clicks than their position should, and pages Google stopped showing. These are often the fastest wins.",
    fix: [
      "Improve titles and descriptions on pages with many impressions and few clicks.",
      "Strengthen content and internal links for pages ranking 5 to 20.",
      "Fix indexing problems on pages that used to earn clicks."
    ],
    example: "/pricing: 4,100 impressions, position 7.2, 0.8% CTR",
    source: "https://seofixkit.com/docs/google-search-console"
  }
];

const BY_SLUG = new Map(ISSUE_LIBRARY.map((entry) => [entry.slug, entry]));

/** @param {unknown} slug */
export const issueEntry = (slug) => BY_SLUG.get(String(slug || "")) || null;

export const ISSUE_PATHS = ["/issues", ...ISSUE_LIBRARY.map((entry) => `/issues/${entry.slug}`)];

/** @param {string} [title] */
export const issueLibraryFor = (title) => issueEntry(issueSlugFor(title));

/** @param {(typeof ISSUE_LIBRARY)[number]} entry @param {string} origin */
export function issueMarkdown(entry, origin) {
  return `# ${entry.name}

${entry.why}

## How to fix it
${entry.fix.map((step, index) => `${index + 1}. ${step}`).join("\n")}

## Example
${entry.example}

## Check it worked
Rerun the audit. The problem disappears from the report once the fix is live.

Reference: ${entry.source}
Source: ${origin}/issues/${entry.slug}
`;
}
