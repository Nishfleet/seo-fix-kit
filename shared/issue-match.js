import { issuePatternKey } from "./fix-patterns.js";

/** @type {[string, RegExp][]} */
const MATCHERS = [
  ["missing-title", /^Missing or weak title|lost its title/i],
  ["long-title", /^Long title/i],
  ["duplicate-titles", /^Duplicate title tags/i],
  [
    "missing-meta-description",
    /^Missing meta description|^Meta description needs tightening|^Duplicate meta descriptions/i
  ],
  ["missing-h1", /^Missing H1|^H1 exists after render/i],
  [
    "multiple-h1",
    /^Multiple H1s|^Heading hierarchy needs cleanup|^H1 headings are too long|^Several pages share the same H1/i
  ],
  ["thin-content", /^Thin rendered content|^rendered content is not thin|^Thin ecommerce category content/i],
  [
    "near-duplicate-content",
    /^Near-duplicate rendered content|^Pages cover the same topic in different words|^Keyword cannibalization|^Multiple landing pages compete|^Several of your pages split the same search/i
  ],
  ["noindex", /^Noindex found|can be indexed again|^Pages block search snippets|^Paginated pages are noindexed/i],
  [
    "missing-canonical",
<<<<<<< HEAD
    /^Missing canonical URL|^Canonical tag|^Canonical and og:url disagree|^Canonical conflicts with noindex|^Canonical changed on|^canonical exists after render|^Paginated pages point their canonical|^Canonical points to a page that cannot/i
=======
    /^Missing canonical URL|^Canonical tag|^Canonical set in both|^Canonical and og:url disagree|^Canonical conflicts with noindex|^Canonical changed on|^canonical exists after render|^Paginated pages point their canonical/i
>>>>>>> origin/main
  ],
  ["robots-txt", /^Robots\.txt|^robots\.txt (blocks|has lines|kept)|^Pages link to URLs that robots\.txt blocks/i],
  [
    "sitemap",
    /^Sitemap (not found|lists|is over|URLs are not linked|can't be read|index lists another)|^Indexable pages are missing from the sitemap|^URLs are listed in more than one sitemap|^Search Console reports sitemap problems|^Videos are not in a video sitemap/i
  ],
  ["soft-404", /soft 404|^The 404 page has no links/i],
  [
    "javascript-content",
    /needs JavaScript|^Make core answer content crawlable|^Menu links need JavaScript|^JavaScript errors on page load/i
  ],
  [
    "viewport-and-basics",
    /^Viewport meta tag missing|^HTML language missing|^Character encoding missing|^HTML doctype missing|^viewport exists after render|^HTML has more than one head or body|^Page language doesn't match|^Page text is in a different language/i
  ],
  [
    "internal-links",
    /^No rendered internal links|^internal links exist after render|^Low-inbound pages|^Important pages are too deep|^Internal link opportunities|^Pages carry a very large number of links/i
  ],
  [
    "broken-links",
    /broken|^Malformed link URLs|^Links point to localhost|^Links jump to #anchors|^Links Google can't follow|redirecting internal link/i
  ],
  [
    "parameter-urls",
    /^Parameterized internal URLs|^Faceted or variant URLs|^URLs work with and without a trailing slash|^Internal URLs are hard to read|^Googlebot spends crawls on parameter URLs|^WordPress archive URLs are crawlable/i
  ],
  ["indexable-user-pages", /^Share, print, search or user pages can be indexed/i],
  ["hreflang", /hreflang/i],
  ["social-preview", /^Social (share image|preview tags)|^social images exist after render/i],
  [
    "core-web-vitals",
    /Core Web Vitals|PageSpeed|Largest Contentful Paint|Total Blocking Time|^Layout shift risk|^Rendered browser load|^Initial HTML transfer|^Slow resource requests|^Web fonts hide text/i
  ],
  [
    "page-weight",
    /^Heavy (JavaScript|image) payload|^Large total page payload|^Render-blocking resources|^Many third-party resources|^Images are much larger|^Images below the fold|^Pages have a very large DOM|^Text files are sent without compression|^Static files are cached|^Site is served over HTTP\/1\.1|^Server ignores conditional requests|^WordPress plugin resources/i
  ],
  [
    "ai-crawlers-blocked",
    /AI (search )?crawlers|AI answer crawlers are being refused|docs or blog subdomain blocks AI/i
  ],
  ["llms-txt", /llms\.txt/i],
  [
    "ai-answer-readiness",
    /^AI Answer Readiness|^Add answer-ready sections|^Questions you appear for go unanswered|^SEO\/GEO entity clarity/i
  ],
  [
    "security-headers",
    /^Basic security headers missing|^No Content-Security-Policy|^Cookies are missing security flags|^Forms send data over plain HTTP|^Old TLS version|^External links open new tabs|^Resources use protocol-relative|^No security\.txt|^security\.txt has expired|^Front-end libraries with known vulnerabilities|^Private files are publicly downloadable/i
  ],
  ["unsafe-site", /^Google lists this site as unsafe/i],
  [
    "accessibility",
    /^Accessibility barriers|^Duplicate IDs break labels|^Image alt text is too long|^Media plays sound automatically|^No accessibility statement|^Pages are hard to read/i
  ],
  [
    "local-seo",
    /NAP|^Local |^LocalBusiness schema|Google Business Profile|Google Maps listing|directory listing|map pack|local leaders/i
  ],
  [
    "product-markup",
    /^Ecommerce|Product schema|^Product |^Merchant Center|^Google Shopping|^No (return|shipping) policy|^Variants are listed|^Loyalty program|^Out-of-stock/i
  ],
  ["mobile-parity", /^Mobile visitors get different content|^Different HTML for phones/i],
  [
    "link-attributes",
    /^Comment and paid links|^Anchor text over-optimization|^Lost backlinks|^Toxic backlink|^Backlinks point at/i
  ],
  ["tracking-tags", /analytics tag|^Ad (conversion tags|pixels)|[Cc]onsent mode|^Google Ads tag/i],
  [
    "site-hygiene",
    /^No favicon|^Meta keywords tag|^Placeholder text is live|^No privacy policy link|^Pricing page is missing from the main menu|^Menu links to pages kept out of search|^Your homepage has no clear call to action|^Spelling and grammar/i
  ],
  [
    "structured-data",
    /^Structured data|structured data exists after render|^Basic WebSite schema|^Add truthful entity schema|^The same entity is marked up twice|^Organization (profiles|sameAs)|schema|markup/i
  ],
  [
    "search-console-signals",
    /^Pages ranking 5 to 20|^Page-two keywords|^High-impression keywords|^Top-8 results get fewer clicks|^Pages stopped appearing|^Crawled pages get no Google impressions|^Google reports indexing problems|^Pages are losing search clicks|^Imported keywords show|^Googlebot/i
  ]
];

export const ISSUE_SLUGS = MATCHERS.map(([slug]) => slug);

export function issueSlugFor(title = "") {
  const key = issuePatternKey(String(title).replace(/^False positive guarded on [^:]+:\s*/i, ""));
  return MATCHERS.find(([, pattern]) => pattern.test(key))?.[0] || "";
}
