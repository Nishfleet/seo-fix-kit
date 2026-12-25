/** @typedef {{ category?: string, tool?: string, related?: string[], blog?: string, integration?: string }} GlossaryExtra */

/** @param {string} slug @param {string} term @param {string} definition @param {string} why @param {string} fix @param {GlossaryExtra} [extra] @returns {{ slug: string, term: string, definition: string, why: string, fix: string, lead?: string } & GlossaryExtra} */
const T = (slug, term, definition, why, fix, extra = {}) => ({ slug, term, definition, why, fix, ...extra });

export const GLOSSARY_CATEGORIES = [
  { id: "crawl", label: "Crawling and indexing" },
  { id: "page", label: "On-page" },
  { id: "speed", label: "Speed and Core Web Vitals" },
  { id: "markup", label: "Structured data and social" },
  { id: "links", label: "Links" },
  { id: "intl", label: "International" },
  { id: "ai", label: "AI search" },
  { id: "data", label: "Search data" }
];

export const GLOSSARY = [
  T(
    "canonical-tag",
    "Canonical tag",
    'A <link rel="canonical"> element that tells search engines which URL is the main version of a page when the same content is reachable at several addresses.',
    "Without a clear canonical, signals are split across duplicates and search engines may show the wrong URL.",
    "Point each page's canonical at its own preferred, indexable URL. Never point it at a redirect, a 404 or a noindex page.",
    { category: "crawl", tool: "/tools/meta-tags", related: ["duplicate-content", "noindex", "url-parameters"] }
  ),
  T(
    "noindex",
    "Noindex",
    'A robots meta tag or X-Robots-Tag header value ("noindex") that asks search engines not to show a page in results.',
    "A stray noindex on a template can silently remove whole sections of a site from search.",
    "Check that only pages you mean to hide carry it. The page must stay crawlable, because a robots.txt block hides the noindex from the crawler.",
    { category: "crawl", related: ["robots-txt", "x-robots-tag", "indexability"] }
  ),
  T(
    "robots-txt",
    "Robots.txt",
    "A plain-text file at the root of a host that tells crawlers which paths they may fetch.",
    "One wrong Disallow line can block a whole site, its CSS and JavaScript, or AI crawlers you want to read it.",
    "Keep it short, test each rule against real URLs, and list your sitemap in it. It controls crawling, not indexing.",
    { category: "crawl", tool: "/tools/robots-txt-tester", related: ["noindex", "ai-crawlers", "xml-sitemap"] }
  ),
  T(
    "x-robots-tag",
    "X-Robots-Tag",
    "An HTTP response header that carries robots directives such as noindex or nofollow, so they work for PDFs, images and other files with no HTML head.",
    "It is invisible in the page source, so a server or CDN rule can noindex pages without anyone noticing.",
    "Inspect response headers on key URLs and file types after any server or CDN change.",
    { category: "crawl", related: ["noindex", "http-status-codes"] }
  ),
  T(
    "xml-sitemap",
    "XML sitemap",
    "A file listing the URLs you want search engines to find, optionally with the date each one last changed (lastmod).",
    "It helps search engines discover new and changed pages, especially deep ones with few internal links.",
    "List only canonical, indexable 200 URLs. Keep lastmod honest: update it only when the page content really changes.",
    { category: "crawl", tool: "/tools/sitemap-generator", related: ["lastmod", "orphan-page", "robots-txt"] }
  ),
  T(
    "lastmod",
    "Lastmod",
    "The <lastmod> date on a sitemap entry, saying when the page last changed in a meaningful way.",
    "Google uses it only when it is consistently accurate. Bumping every date on every deploy teaches crawlers to ignore it.",
    "Change lastmod only when the main content changes, not for a footer or timestamp change.",
    { category: "crawl", related: ["xml-sitemap"] }
  ),
  T(
    "crawl-budget",
    "Crawl budget",
    "The number of URLs a search engine is willing and able to crawl on a site in a given time.",
    "On large sites, crawlers that waste time on parameter URLs, redirects and duplicates reach new pages later.",
    "Cut infinite URL spaces, fix redirect chains, return real 404s and keep the sitemap clean. Most sites under a few thousand pages need not worry.",
    { category: "crawl", related: ["url-parameters", "redirect-chain", "faceted-navigation"] }
  ),
  T(
    "indexability",
    "Indexability",
    "Whether a page can be added to a search index: it returns 200, is not blocked, carries no noindex and is its own canonical.",
    "A page that is not indexable cannot rank, however good it is.",
    "Check status code, robots rules, the robots meta tag and the canonical together. One failing signal is enough to drop the page.",
    { category: "crawl", tool: "/check", related: ["noindex", "canonical-tag", "http-status-codes"] }
  ),
  T(
    "http-status-codes",
    "HTTP status codes",
    "The three-digit code a server returns for a URL: 200 for OK, 301 and 308 for permanent redirects, 302 and 307 for temporary ones, 404 and 410 for gone, 5xx for server errors.",
    "Search engines act on the code, not the page text. A missing page that returns 200 is a soft 404; a 5xx for long enough drops pages from the index.",
    "Return the code that matches what happened. Use 301 or 308 for moves, 404 or 410 for removed pages.",
    { category: "crawl", related: ["soft-404", "redirect-chain"] }
  ),
  T(
    "soft-404",
    "Soft 404",
    "A page that says it does not exist, or has almost no content, but returns 200 OK.",
    "Search engines may treat it as an error and drop it, and real empty pages waste crawling.",
    "Return 404 or 410 for missing content, and redirect only to a truly equivalent page.",
    { category: "crawl", blog: "/blog/soft-404-errors", related: ["http-status-codes", "thin-content"] }
  ),
  T(
    "redirect-chain",
    "Redirect chain",
    "A URL that redirects to another URL that redirects again before reaching the final page.",
    "Each hop adds delay, and crawlers stop following after a few hops. Long chains and loops lose visitors and signals.",
    "Point every redirect and internal link straight at the final URL.",
    { category: "crawl", tool: "/tools/redirects", related: ["http-status-codes", "internal-links"] }
  ),
  T(
    "url-parameters",
    "URL parameters",
    "The part of a URL after the question mark, such as ?sort=price or ?utm_source=news.",
    "Parameters can create thousands of near-duplicate URLs that split signals and use crawl budget.",
    "Canonicalize parameter versions to the clean URL, avoid linking to tracking parameters, and block infinite combinations.",
    { category: "crawl", related: ["canonical-tag", "faceted-navigation", "crawl-budget"] }
  ),
  T(
    "faceted-navigation",
    "Faceted navigation",
    "Filters on category pages (size, colour, price) that each create a new URL.",
    "Combinations multiply into millions of thin URLs, a common crawl trap on online stores.",
    "Let only valuable filter pages be indexed, canonicalize or noindex the rest, and avoid crawlable links to every combination.",
    { category: "crawl", related: ["url-parameters", "crawl-budget"] }
  ),
  T(
    "orphan-page",
    "Orphan page",
    "A page with no internal links pointing to it, often reachable only from the sitemap.",
    "Pages without internal links are found late, crawled rarely and get little internal authority.",
    "Link every page you want ranked from at least one related, crawlable page.",
    { category: "links", related: ["internal-links", "click-depth", "xml-sitemap"] }
  ),
  T(
    "click-depth",
    "Click depth",
    "How many clicks it takes to reach a page from the homepage by following links.",
    "Pages buried four or more clicks deep tend to be crawled less often and seen as less important.",
    "Bring key pages within three clicks with hubs, breadcrumbs and related links.",
    { category: "links", related: ["orphan-page", "internal-links", "breadcrumbs"] }
  ),
  T(
    "javascript-rendering",
    "JavaScript rendering",
    "Running a page's JavaScript to build the final content, as a browser does, rather than reading the raw HTML the server sent.",
    "Google renders pages later in a queue, and most AI crawlers do not run JavaScript at all, so content that only exists after rendering may be missed.",
    "Compare the raw HTML with the rendered page. Server-render titles, main content, links and structured data.",
    {
      category: "crawl",
      tool: "/rendered-vs-static-seo-audit",
      related: ["ai-crawlers", "server-side-rendering", "hydration"]
    }
  ),
  T(
    "server-side-rendering",
    "Server-side rendering",
    "Building a page's HTML on the server for each request (or ahead of time) so the content is in the first response.",
    "Crawlers that read only raw HTML, including most AI crawlers, see the full content.",
    "Use your framework's server rendering or static generation for pages that should rank.",
    { category: "crawl", related: ["javascript-rendering", "hydration"] }
  ),
  T(
    "hydration",
    "Hydration",
    "The step where client-side JavaScript takes over server-rendered HTML and makes it interactive.",
    "If hydration changes titles, canonicals or content, crawlers that read raw HTML and those that render see different pages.",
    "Keep head tags and main content identical before and after hydration.",
    { category: "crawl", related: ["server-side-rendering", "javascript-rendering"] }
  ),
  T(
    "title-tag",
    "Title tag",
    "The <title> element: the page's name in browser tabs and usually the clickable headline in search results.",
    "It is one of the strongest on-page relevance signals and drives click-through rate.",
    "Write a unique, specific title for every page, front-load the main topic, and keep it short enough not to be cut off.",
    { category: "page", tool: "/tools/serp-preview", related: ["meta-description", "ctr", "duplicate-content"] }
  ),
  T(
    "meta-description",
    "Meta description",
    'A short summary in <meta name="description"> that search engines may show under the title.',
    "A clear description wins clicks from the results page, even though it does not affect rankings directly.",
    "Write a unique one- or two-sentence summary for each important page that answers why someone should click.",
    { category: "page", tool: "/tools/meta-tags", related: ["title-tag", "ctr"] }
  ),
  T(
    "h1",
    "H1 heading",
    "The main visible heading of a page, marked up with the <h1> element.",
    "It tells readers and search engines what the page is about. Missing or duplicated H1s blur that signal.",
    "Use one clear H1 that matches the page's topic, then H2 and H3 for sections in order.",
    { category: "page", related: ["title-tag", "heading-hierarchy"] }
  ),
  T(
    "heading-hierarchy",
    "Heading hierarchy",
    "The nesting order of headings on a page: H1, then H2 sections, then H3 subsections.",
    "Clean structure helps screen readers, search engines and AI answer engines pull the right passage.",
    "Do not skip levels or use headings just for styling.",
    { category: "page", related: ["h1", "passage-ranking"] }
  ),
  T(
    "alt-text",
    "Alt text",
    "The alt attribute on an image that describes it for screen readers and for search engines.",
    "Images without alt text are invisible to blind readers and to image search.",
    'Describe what the image shows and why it is there. Use alt="" for purely decorative images.',
    { category: "page", related: ["image-optimization"] }
  ),
  T(
    "duplicate-content",
    "Duplicate content",
    "The same or very similar content at more than one URL, on one site or across sites.",
    "Search engines pick one version to show, and it may not be yours or the one you want.",
    "Consolidate duplicates with a redirect or canonical tag, and write unique titles and copy for pages that should rank separately.",
    { category: "page", related: ["canonical-tag", "thin-content", "keyword-cannibalization"] }
  ),
  T(
    "thin-content",
    "Thin content",
    "Pages with little original, useful content: empty category pages, doorway pages, auto-generated text.",
    "Many thin pages can drag down how search engines judge the whole site.",
    "Improve, merge or remove thin pages. Noindex the ones that must exist for users but add nothing for search.",
    { category: "page", related: ["soft-404", "helpful-content"] }
  ),
  T(
    "keyword-cannibalization",
    "Keyword cannibalization",
    "Two or more pages on one site competing for the same search query.",
    "Search engines swap between them, so neither ranks as well as one strong page would.",
    "Pick one page per intent. Merge or differentiate the others and point internal links at the winner.",
    { category: "page", related: ["duplicate-content", "search-intent"] }
  ),
  T(
    "search-intent",
    "Search intent",
    "What a searcher actually wants from a query: to learn, compare, buy or reach a specific site.",
    "A page that answers the wrong intent rarely ranks, however well optimised.",
    "Look at what already ranks for the query and match its format and depth.",
    { category: "data", related: ["keyword-cannibalization", "striking-distance"] }
  ),
  T(
    "helpful-content",
    "Helpful content",
    "Google's term for content written for people first, showing real experience and expertise, rather than content made mainly to rank.",
    "Google's core ranking systems reward it and demote sites with lots of unhelpful content.",
    "Show first-hand experience, name the author, cite sources and remove pages that exist only for search traffic.",
    { category: "page", related: ["e-e-a-t", "thin-content"] }
  ),
  T(
    "e-e-a-t",
    "E-E-A-T",
    "Experience, Expertise, Authoritativeness and Trust: the qualities Google's search quality rater guidelines use to judge content.",
    "It describes what Google's systems try to reward, even though it is not a single ranking factor.",
    "Show who wrote the page and why they know, link to sources, and keep contact and policy pages easy to find.",
    { category: "page", related: ["helpful-content", "author-schema"] }
  ),
  T(
    "core-web-vitals",
    "Core Web Vitals",
    "Google's three user-experience metrics measured from real visits: LCP for loading, INP for responsiveness and CLS for visual stability.",
    "They are part of Google's page experience signals and track how real visitors feel the page.",
    "Aim for the good thresholds at the 75th percentile of real visits: LCP 2.5 s, INP 200 ms, CLS 0.1.",
    { category: "speed", related: ["lcp", "inp", "cls", "crux"] }
  ),
  T(
    "lcp",
    "LCP (Largest Contentful Paint)",
    "The time until the largest image or text block in the viewport is drawn.",
    "It is the Core Web Vital for loading. Good is 2.5 seconds or less.",
    "Serve the hero image fast and early: preload it, size it properly, do not lazy-load it, and cut render-blocking CSS and JavaScript.",
    { category: "speed", related: ["core-web-vitals", "render-blocking", "ttfb"] }
  ),
  T(
    "inp",
    "INP (Interaction to Next Paint)",
    "How long the page takes to respond visibly to clicks, taps and key presses, judged by close to the worst interaction of a visit.",
    "It replaced First Input Delay as the Core Web Vital for responsiveness in March 2024. Good is 200 ms or less.",
    "Break up long JavaScript tasks, cut third-party scripts and do less work in event handlers.",
    { category: "speed", related: ["core-web-vitals"] }
  ),
  T(
    "cls",
    "CLS (Cumulative Layout Shift)",
    "A score for how much visible content moves around unexpectedly while a page loads.",
    "Shifting layouts cause mis-clicks. Good is 0.1 or less.",
    "Give images, ads and embeds fixed dimensions, and do not insert content above what the reader is looking at.",
    { category: "speed", related: ["core-web-vitals"] }
  ),
  T(
    "ttfb",
    "TTFB (Time to First Byte)",
    "The time from requesting a page to receiving the first byte of the response.",
    "Slow server responses delay everything else, including LCP.",
    "Cache pages at the edge, speed up database queries and avoid redirect hops.",
    { category: "speed", related: ["lcp", "redirect-chain"] }
  ),
  T(
    "render-blocking",
    "Render-blocking resources",
    "CSS and synchronous JavaScript in the head that the browser must load before it can draw the page.",
    "They delay first paint and LCP, especially on mobile networks.",
    "Inline critical CSS, defer scripts and load non-essential CSS later.",
    { category: "speed", related: ["lcp"] }
  ),
  T(
    "crux",
    "CrUX (Chrome UX Report)",
    "Google's public dataset of real-user speed metrics from Chrome visitors, by page and by origin.",
    "It is the field data behind Core Web Vitals in Search Console and PageSpeed Insights.",
    "Check your origin's 28-day data. Pages without enough traffic fall back to origin-level data.",
    { category: "speed", related: ["core-web-vitals"] }
  ),
  T(
    "image-optimization",
    "Image optimization",
    "Serving images in modern formats (WebP, AVIF) at the size they are displayed, compressed, with width and height set.",
    "Images are usually the heaviest part of a page and often the LCP element.",
    "Resize to display size, use srcset, compress, set dimensions and lazy-load only below-the-fold images.",
    { category: "speed", related: ["lcp", "cls", "alt-text"] }
  ),
  T(
    "structured-data",
    "Structured data",
    "Machine-readable facts about a page, usually as schema.org JSON-LD, such as a product's price or an article's author.",
    "It makes pages eligible for rich results and helps search and AI engines understand entities.",
    "Mark up only what is visible on the page, validate it, and keep it in step with the content.",
    { category: "markup", tool: "/tools/schema", related: ["json-ld", "rich-results", "entity"] }
  ),
  T(
    "json-ld",
    "JSON-LD",
    'The JSON format for structured data, placed in a <script type="application/ld+json"> block. Google recommends it.',
    "It keeps markup separate from the HTML, so it is easy to generate and maintain.",
    "Escape the content properly, avoid duplicate blocks for the same thing, and render it in the raw HTML.",
    { category: "markup", tool: "/tools/schema", related: ["structured-data"] }
  ),
  T(
    "rich-results",
    "Rich results",
    "Search results with extra features drawn from structured data: product prices and ratings, breadcrumbs, events, videos.",
    "They take more space and can raise click-through rate.",
    "Follow Google's requirements for each type. Valid markup makes a page eligible but does not guarantee a rich result.",
    { category: "markup", related: ["structured-data", "ctr"] }
  ),
  T(
    "breadcrumbs",
    "Breadcrumbs",
    "A trail of links showing where a page sits in the site (Home › Shoes › Running), often marked up with BreadcrumbList.",
    "They help visitors move around and can replace the URL in search results.",
    "Add a visible breadcrumb trail and matching BreadcrumbList markup on deep pages.",
    { category: "markup", related: ["click-depth", "structured-data"] }
  ),
  T(
    "author-schema",
    "Author markup",
    "Structured data that names an article's author as a Person with a URL, rather than a plain string.",
    "It helps search engines connect content to a real, accountable author.",
    "Use a Person with name and url, and link to an author page that shows their background.",
    { category: "markup", related: ["e-e-a-t", "structured-data"] }
  ),
  T(
    "open-graph",
    "Open Graph",
    "Meta tags (og:title, og:description, og:image) that control how a link looks when shared on social networks and in chat apps.",
    "Missing or broken tags make shared links look empty, which loses clicks.",
    "Set og:title, og:description, og:url and a 1200×630 og:image on every shareable page.",
    { category: "markup", tool: "/tools/open-graph", related: ["meta-description"] }
  ),
  T(
    "entity",
    "Entity",
    "A distinct, well-defined thing (a person, business, product or place) that search and AI engines recognise across sources.",
    "Engines answer questions about entities, so a clearly defined business is easier to cite.",
    "Use consistent names and details everywhere, add Organization markup with sameAs links to your official profiles.",
    { category: "ai", related: ["structured-data", "nap"] }
  ),
  T(
    "internal-links",
    "Internal links",
    "Links from one page on your site to another page on the same site.",
    "They help crawlers find pages and show which pages matter most.",
    "Link related pages with descriptive anchor text, and fix internal links that point at redirects or 404s.",
    { category: "links", related: ["anchor-text", "orphan-page", "click-depth"] }
  ),
  T(
    "anchor-text",
    "Anchor text",
    "The clickable words of a link.",
    'Search engines use it to understand the page being linked to. "Click here" says nothing.',
    "Use short, descriptive text that names the target page's topic.",
    { category: "links", related: ["internal-links", "backlinks"] }
  ),
  T(
    "backlinks",
    "Backlinks",
    "Links from other websites to yours.",
    "They remain one of the main ways search engines judge authority and discover pages.",
    "Earn links with useful resources and real relationships. Reclaim links to pages that now 404.",
    { category: "links", related: ["referring-domains", "nofollow", "disavow"] }
  ),
  T(
    "referring-domains",
    "Referring domains",
    "The number of distinct websites linking to you, counting each site once however many links it has.",
    "Links from many different sites count for more than many links from one site.",
    "Track new and lost referring domains and look at which competitors' linkers do not yet link to you.",
    { category: "links", related: ["backlinks", "link-gap"] }
  ),
  T(
    "link-gap",
    "Link gap",
    "Sites that link to your competitors but not to you.",
    "The sites in a link gap are the most likely places to earn new links, because they already link to similar pages.",
    "Compare referring domains with two or three competitors and contact the sites that fit.",
    { category: "links", related: ["referring-domains", "backlinks"] }
  ),
  T(
    "nofollow",
    "Nofollow, sponsored and ugc",
    'Link attributes (rel="nofollow", "sponsored", "ugc") that tell search engines not to pass credit through a link, or why.',
    "Paid links must carry sponsored or nofollow, and user-submitted links should carry ugc.",
    "Mark paid and affiliate links as sponsored, and comment or forum links as ugc.",
    { category: "links", related: ["backlinks"] }
  ),
  T(
    "disavow",
    "Disavow file",
    "A text file you upload to Google Search Console listing links or domains you want Google to ignore.",
    "It is for spammy or paid links you cannot remove, usually after a manual action. Most sites never need it.",
    "Use it sparingly, list whole domains with domain:, and keep a copy of what you submitted.",
    { category: "links", tool: "/tools/disavow", related: ["backlinks"] }
  ),
  T(
    "broken-links",
    "Broken links",
    "Links that point at a page returning an error, such as 404 or 500.",
    "They frustrate visitors and waste the credit the link could pass.",
    "Update the link to the right page, or redirect the dead URL to its closest replacement.",
    { category: "links", related: ["http-status-codes", "internal-links"] }
  ),
  T(
    "hreflang",
    "Hreflang",
    'An annotation (<link rel="alternate" hreflang="de">) that tells search engines which language or regional version of a page to show to which searchers.',
    "Without it, the wrong language version can rank in a country, and translations can be seen as duplicates.",
    "Give every version a full, reciprocal set of hreflang links including itself, plus x-default, using valid language codes.",
    { category: "intl", tool: "/tools/hreflang", related: ["x-default", "canonical-tag"] }
  ),
  T(
    "x-default",
    "x-default",
    "The hreflang value for the page to show when no listed language or region matches the searcher.",
    "It catches visitors whose language you do not support, often with a language picker or English page.",
    'Add hreflang="x-default" to the hreflang set of every page, pointing at your fallback version.',
    { category: "intl", related: ["hreflang"] }
  ),
  T(
    "ai-overviews",
    "AI Overviews",
    "AI-generated summaries Google shows above or among search results, with links to the pages they draw from.",
    "They answer many questions on the results page, so being one of the linked sources matters for visibility.",
    "Answer questions directly near the top of the page, keep facts current and make the page easy to crawl and render.",
    { category: "ai", related: ["generative-engine-optimization", "ai-crawlers", "passage-ranking"] }
  ),
  T(
    "generative-engine-optimization",
    "GEO (generative engine optimization)",
    "Making content easy for AI answer engines such as ChatGPT, Perplexity, Gemini and Copilot to find, understand and cite. Also called AEO or AI search optimization.",
    "More questions are answered by AI assistants, which cite only a few sources each time.",
    "Let AI crawlers in, put the answer in plain HTML, define your entity clearly and track whether you are cited.",
    { category: "ai", tool: "/ai-answer-readiness", related: ["ai-crawlers", "llms-txt", "ai-overviews", "entity"] }
  ),
  T(
    "ai-crawlers",
    "AI crawlers",
    "Bots run by AI companies, such as GPTBot and OAI-SearchBot (OpenAI), ClaudeBot (Anthropic), PerplexityBot and Google-Extended, that fetch pages for training or for live answers.",
    "Most do not run JavaScript, and many sites block them by accident in robots.txt or at the CDN.",
    "Decide which ones you want, allow them in robots.txt and the firewall, and make sure your content is in the raw HTML.",
    {
      category: "ai",
      blog: "/blog/can-ai-crawlers-read-your-site",
      related: ["robots-txt", "javascript-rendering", "llms-txt"]
    }
  ),
  T(
    "llms-txt",
    "llms.txt",
    "A proposed Markdown file at /llms.txt that gives AI tools a short guide to a site and links to its most useful pages.",
    "Some AI tools and coding agents read it. Google says it does not use it for Search.",
    "Treat it as optional: a cheap, honest summary of your key pages. It does not replace crawlable HTML.",
    { category: "ai", tool: "/tools/llms-txt", related: ["ai-crawlers", "generative-engine-optimization"] }
  ),
  T(
    "share-of-voice",
    "Share of voice",
    "How often your brand is mentioned or cited compared with competitors, across a set of searches or AI prompts.",
    "It shows whether you are winning the conversation in your market, not just one keyword.",
    "Track a fixed set of prompts across AI engines over time and compare against the same competitors.",
    { category: "ai", related: ["generative-engine-optimization", "ai-overviews"] }
  ),
  T(
    "passage-ranking",
    "Passage ranking",
    "Search systems that rank a specific passage of a long page for a narrow question.",
    "A clear, self-contained answer under a matching heading can rank or be cited even on a broad page.",
    "Use descriptive headings and answer each question in the first sentence or two below it.",
    { category: "ai", related: ["heading-hierarchy", "ai-overviews"] }
  ),
  T(
    "ctr",
    "CTR (click-through rate)",
    "Clicks divided by impressions: the share of people who saw your result and clicked it.",
    "A low CTR at a good position usually means the title or description is not compelling, or a rich result is beating you.",
    "Compare CTR with others at the same position and rewrite titles and descriptions on pages that underperform.",
    { category: "data", related: ["title-tag", "meta-description", "impressions"] }
  ),
  T(
    "impressions",
    "Impressions",
    "In Search Console, the number of times a URL from your site appeared in search results someone saw.",
    "Rising impressions with flat clicks point to a CTR problem; falling impressions point to lost rankings or demand.",
    "Read impressions together with position and CTR, per query and per page.",
    { category: "data", related: ["ctr", "striking-distance"] }
  ),
  T(
    "striking-distance",
    "Striking distance keywords",
    "Queries where a page ranks just off the top results, typically positions 8 to 20.",
    "Small improvements can move them onto page one, where most clicks happen.",
    "Find them in Search Console, then improve the page's title, headings, content and internal links for that query.",
    { category: "data", related: ["impressions", "search-intent"] }
  ),
  T(
    "search-console",
    "Google Search Console",
    "Google's free tool that shows how your site performs in Google Search: queries, clicks, indexing and problems.",
    "It is the only first-party source of your Google search data.",
    "Verify every version of your site, submit your sitemap and check indexing reports after big changes.",
    { category: "data", integration: "google-search-console", related: ["impressions", "ctr", "indexability"] }
  ),
  T(
    "nap",
    "NAP consistency",
    "Keeping a local business's Name, Address and Phone number identical everywhere it appears online.",
    "Inconsistent details confuse search engines and customers, which can weaken local rankings.",
    "Pick one exact format and use it on your site, Google Business Profile and directory listings.",
    { category: "markup", related: ["local-business-schema", "entity"] }
  ),
  T(
    "local-business-schema",
    "LocalBusiness schema",
    "Structured data that describes a physical business: name, address, phone, opening hours and location.",
    "It helps search engines show the right details and connect your site to your local listings.",
    "Use the most specific LocalBusiness type and keep the details identical to your Google Business Profile.",
    { category: "markup", related: ["nap", "structured-data"] }
  ),
  T(
    "mobile-first-indexing",
    "Mobile-first indexing",
    "Google crawls and indexes the mobile version of pages, using a smartphone crawler.",
    "Content, links or markup missing on mobile are missing for Google too.",
    "Serve the same main content, links, structured data and meta tags on mobile and desktop.",
    { category: "crawl", related: ["indexability"] }
  ),
  T(
    "https",
    "HTTPS",
    "Serving a site over an encrypted TLS connection.",
    "Browsers mark plain HTTP pages as not secure, and HTTPS is a light Google ranking signal.",
    "Redirect every HTTP URL to HTTPS, renew certificates before they expire, and fix mixed-content resources.",
    { category: "crawl", related: ["http-status-codes", "redirect-chain"] }
  ),
  T(
    "indexnow",
    "IndexNow",
    "An open protocol that lets a site tell participating search engines (Bing, Yandex, Seznam and others) instantly when URLs change.",
    "Changed pages get recrawled sooner. Google does not take part.",
    "Host a key file, then send changed URLs to the IndexNow endpoint after each publish.",
    { category: "crawl", related: ["xml-sitemap"] }
  )
];

const LEADS = {
  "robots-txt": "Robots.txt is a plain-text file at the root of a host that tells crawlers which paths they may fetch.",
  "xml-sitemap":
    "An XML sitemap is a file listing the URLs you want search engines to find, optionally with the date each one last changed (lastmod).",
  "faceted-navigation":
    "Faceted navigation is the set of filters on category pages (size, colour, price) that each create a new URL.",
  hydration:
    "Hydration is the step where client-side JavaScript takes over server-rendered HTML and makes it interactive.",
  "keyword-cannibalization":
    "Keyword cannibalization is when two or more pages on one site compete for the same search query.",
  "search-intent":
    "Search intent is what a searcher actually wants from a query: to learn, compare, buy or reach a specific site.",
  "e-e-a-t":
    "E-E-A-T stands for Experience, Expertise, Authoritativeness and Trust: the qualities Google's search quality rater guidelines use to judge content.",
  "core-web-vitals":
    "Core Web Vitals are Google's three user-experience metrics measured from real visits: LCP for loading, INP for responsiveness and CLS for visual stability.",
  cls: "CLS (Cumulative Layout Shift) is a score for how much visible content moves around unexpectedly while a page loads.",
  "render-blocking":
    "Render-blocking resources are the CSS and synchronous JavaScript in the head that the browser must load before it can draw the page.",
  "structured-data":
    "Structured data is machine-readable facts about a page, usually as schema.org JSON-LD, such as a product's price or an article's author.",
  breadcrumbs:
    "Breadcrumbs are a trail of links showing where a page sits in the site (Home › Shoes › Running), often marked up with BreadcrumbList.",
  "open-graph":
    "Open Graph tags (og:title, og:description, og:image) control how a link looks when shared on social networks and in chat apps.",
  entity:
    "An entity is a distinct, well-defined thing (a person, business, product or place) that search and AI engines recognise across sources.",
  "anchor-text":
    "Anchor text is the clickable words of a link, which tell search engines what the linked page is about.",
  backlinks: "Backlinks are links from other websites to yours.",
  "referring-domains":
    "Referring domains are the distinct websites linking to you, counting each site once however many links it has.",
  "x-default":
    "x-default is the hreflang value for the page to show when no listed language or region matches the searcher.",
  "ai-overviews":
    "AI Overviews are AI-generated summaries Google shows above or among search results, with links to the pages they draw from.",
  "ai-crawlers":
    "AI crawlers are bots run by AI companies, such as GPTBot and OAI-SearchBot (OpenAI), ClaudeBot (Anthropic), PerplexityBot and Google-Extended, that fetch pages for training or for live answers.",
  "share-of-voice":
    "Share of voice is how often your brand is mentioned or cited compared with competitors, across a set of searches or AI prompts.",
  impressions:
    "Impressions are, in Search Console, the number of times a URL from your site appeared in search results someone saw.",
  nap: "NAP consistency means keeping a local business's Name, Address and Phone number identical everywhere it appears online.",
  "local-business-schema":
    "LocalBusiness schema is structured data that describes a physical business: name, address, phone, opening hours and location.",
  https: "HTTPS means serving a site over an encrypted TLS connection.",
  indexnow:
    "IndexNow is an open protocol that lets a site tell participating search engines (Bing, Yandex, Seznam and others) instantly when URLs change."
};

for (const entry of GLOSSARY)
  entry.lead = /** @type {Record<string, string | undefined>} */ (LEADS)[entry.slug] || entry.definition;

export const GLOSSARY_BY_SLUG = new Map(GLOSSARY.map((entry) => [entry.slug, entry]));
