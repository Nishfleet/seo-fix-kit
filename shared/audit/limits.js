export const DOCS = {
  ourCrawler: "https://seofixkit.com/bot",
  javascript: "https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics",
  title: "https://developers.google.com/search/docs/appearance/title-link",
  snippets: "https://developers.google.com/search/docs/appearance/snippet",
  structuredData: "https://developers.google.com/search/docs/appearance/structured-data/intro-structured-data",
  hreflang: "https://developers.google.com/search/docs/specialty/international/localized-versions",
  coreWebVitals: "https://developers.google.com/search/docs/appearance/core-web-vitals",
  linkBestPractices: "https://developers.google.com/search/docs/crawling-indexing/links-crawlable",
  noindex: "https://developers.google.com/search/docs/crawling-indexing/block-indexing"
};

export const RESOURCE_LIMITS = {
  linksPerPage: 50,
  imagesPerPage: 25,
  maxRedirects: 5,
  timeoutMs: 7000,
  largeHtmlBytes: 500_000,
  largeImageBytes: 500_000,
  slowRenderMs: 4000
};

export const GOOGLEBOT_HTML_BYTES = 2 * 1024 * 1024;

export const ROBOTS_MAX_BYTES = 500 * 1024;

export const GOOGLEBOT_LIMIT_DOC = "https://developers.google.com/search/blog/2026/03/crawler-blog-post";

export const NETWORK_IDLE_WAIT_MS = 10_000;

export const NETWORK_BUSY_REQUESTS = 2;

export const PERFORMANCE_LIMITS = {
  poorScore: 50,
  needsImprovementScore: 75,
  lcpPoorMs: 4000,
  lcpNeedsImprovementMs: 2500,
  clsPoor: 0.25,
  clsNeedsImprovement: 0.1,
  tbtPoorMs: 600,
  tbtNeedsImprovementMs: 300,
  fcpNeedsImprovementMs: 1800,
  speedIndexNeedsImprovementMs: 3400
};

export const RENDER_TABS = 16;
