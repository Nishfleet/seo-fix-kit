const TOOLS = {
  "meta-tags":
    "meta tags, meta description, title tag, head tags, html tags, seo tags, og tags, open graph, twitter card, social",
  "serp-preview":
    "serp snippet, snippet preview, search result preview, meta description, title length, pixel width, google preview, what my title looks like, how my page looks on google",
  "open-graph":
    "og, og tags, og:image, open graph, meta tags, twitter card, x card, social media, social share preview, link preview",
  schema: "json-ld, structured data, rich results, rich snippets, schema.org",
  "robots-txt": "robots file, block ai bots, gptbot, disallow, crawlers",
  "robots-txt-tester": "robots txt checker, robots file, validator, check robots, blocked url, disallow",
  "llms-txt": "llm, ai, llms file, chatgpt",
  hreflang: "international seo, multilingual, language alternates, x-default, localisation",
  redirects: "301 redirect, 302, htaccess, redirect map, migration",
  "sitemap-generator": "site map, xml sitemap, sitemap creator",
  "utm-builder": "utm parameters, tracking url, campaign url, google analytics",
  "word-counter": "character count, letter count, readability, content length",
  "keyword-density": "keyword frequency, keyword stuffing, word frequency, seo content",
  disavow: "bad backlinks, toxic links, spam links, link removal",
  "seo-checklist": "to do list, audit checklist, guide, generative engine optimisation, geo",
  "redirect-checker": "301, 302, redirect chain, redirect loop, status code, url tracer, broken links, check links",
  "http-header-checker":
    "status code, 404, 301, http status, response headers, x-robots-tag, cache control, broken links",
  "indexability-checker":
    "noindex, index status, canonical tag, crawlable, google index, can google see my page, is my page on google, page not on google, not indexed",
  "ai-crawler-checker": "blocked, gptbot, claudebot, perplexitybot, robots.txt, ai bots, llm",
  "structured-data-validator":
    "schema checker, json-ld, schema markup, schema validator, rich results test, schema.org",
  "core-web-vitals":
    "page speed, site speed, pagespeed, performance, cwv, crux, lighthouse, loading, slow site, slow website, slow pages, slow loading, loads slowly, page load time, fast site, faster site, speed up, website too slow"
};

const ADS = "ads, ppc, sem, paid search, ad cost, ad spend, cost per click, ad budget";
const HEADLESS = "headless cms, blog";
const TASKS = "send issues, tickets, tasks, project management, issue tracker";
const CHAT = "chat, notifications, alerts, notify me, ping, send, post, message";
const ANALYTICS = "analytics, privacy, traffic";

const INTEGRATIONS = {
  "google-search-console": "gsc, webmaster tools, clicks, impressions, keywords",
  "google-analytics-4": "ga, ga4, analytics, traffic",
  "bing-webmaster-tools": "bing, webmaster, search console",
  "google-sheets-looker-studio": "spreadsheet, data studio, csv, export, dashboard",
  github: "git, pr, pull request, code",
  wordpress: "wp, cms, plugin, og tags, yoast, rank math",
  shopify: "ecommerce, e-commerce, online store, cms",
  webflow: "cms, website builder, og tags",
  slack: CHAT,
  "microsoft-teams": `ms teams, msteams, ${CHAT}`,
  discord: CHAT,
  "google-chat": `gchat, ${CHAT}`,
  jira: `atlassian, ${TASKS}`,
  linear: TASKS,
  asana: TASKS,
  clickup: TASKS,
  trello: `atlassian, ${TASKS}`,
  monday: TASKS,
  notion: TASKS,
  hubspot: `crm, ${TASKS}`,
  gitlab: "git, issue tracker, code",
  "google-ads": `adwords, ${ADS}`,
  "microsoft-advertising": `bing ads, microsoft ads, ${ADS}`,
  "openai-ads": `chatgpt ads, ${ADS}`,
  mcp: "claude code, cursor, codex, windsurf, ai agent, model context protocol, llm, developer",
  "api-webhooks": "api, developer, rest, webhooks",
  ghost: "cms, blog",
  contentful: HEADLESS,
  sanity: HEADLESS,
  strapi: HEADLESS,
  storyblok: HEADLESS,
  payload: HEADLESS,
  datocms: HEADLESS,
  bigcommerce: "ecommerce, e-commerce, online store",
  magento: "ecommerce, e-commerce, online store, adobe commerce",
  duda: "website builder, cms",
  wix: "website builder, cms",
  "hubspot-cms": "cms hub, content hub",
  indexnow: "index now, instant indexing, yandex",
  "google-business-profile": "reviews, google reviews, gbp, gmb, google my business, google maps, local seo, listing",
  "google-merchant-center": "gmc, google shopping, product feed, ecommerce",
  plausible: ANALYTICS,
  matomo: `piwik, ${ANALYTICS}`,
  fathom: ANALYTICS,
  posthog: ANALYTICS,
  umami: ANALYTICS,
  callrail: "call tracking, phone calls",
  "microsoft-clarity": "heatmaps, session recordings, ux",
  bigquery: "data warehouse, sql, export",
  "server-logs": "log file analysis, crawl logs, cdn",
  vercel: "deploy, hosting, deployment hooks",
  netlify: "deploy, hosting, deployment hooks",
  "gmail-outlook": "email, outreach, link building",
  "audit-widget": "lead generation, lead capture, embed, agency",
  highlevel: "gohighlevel, ghl, crm, agency",
  "chrome-extension": "browser extension, plugin, add-on",
  "google-docs": "writing, content editor",
  "github-action": "ci, cd, cicd, pipeline, continuous integration",
  "gitlab-ci": "ci, cd, cicd, pipeline, continuous integration",
  zapier: "automation, no-code, webhooks, make.com",
  n8n: "automation, workflow, no-code"
};

const GLOSSARY = {
  "canonical-tag": "rel canonical, canonical url, duplicate",
  noindex: "no index, meta robots, robots meta tag",
  "robots-txt": "robots file, disallow, crawl rules, block a bot, block crawlers, stop bots, block search engines",
  "x-robots-tag": "x robots header",
  "xml-sitemap": "site map, sitemap.xml",
  lastmod: "last modified",
  indexability: "indexing, indexed, is my page on google",
  "http-status-codes": "404, 301, 302, 410, 500, 503, response codes",
  "soft-404": "not found, 404 error",
  "redirect-chain": "301, redirect loop, multiple redirects",
  "url-parameters": "query string, utm",
  "faceted-navigation": "filters, facets",
  "click-depth": "crawl depth, page depth",
  "javascript-rendering": "js, client-side rendering, csr, spa",
  "server-side-rendering": "ssr",
  "title-tag": "page title, seo title, meta title, serp snippet",
  "meta-description": "serp snippet, description tag",
  h1: "h1 tag, headline, header",
  "heading-hierarchy": "h2, h3, headings, heading structure",
  "alt-text": "image alt tag, alt attribute",
  "duplicate-content":
    "duplicate pages, same content, two pages with the same content, same text on two pages, copied content, copied pages, copy content, identical pages, repeated content, scraped content, plagiarism",
  "thin-content": "low quality",
  "keyword-cannibalization": "cannibalization, competing pages",
  "search-intent": "user intent",
  "helpful-content": "helpful content update, hcu",
  "e-e-a-t": "eeat, eat",
  "core-web-vitals":
    "cwv, page speed, slow site, slow website, slow pages, website too slow, loading slowly, faster site, fast site, speed up",
  lcp: "loading speed, page speed, core web vitals",
  inp: "first input delay, fid, interactivity, core web vitals",
  cls: "layout shift, core web vitals",
  ttfb: "server response time",
  "render-blocking": "page speed, js",
  crux: "field data, real user monitoring, rum",
  "image-optimization": "webp, avif, compression, lazy load",
  "structured-data": "schema.org, schema markup",
  "json-ld": "schema markup, linked data",
  "rich-results": "rich snippets",
  breadcrumbs: "breadcrumblist",
  "author-schema": "author schema, byline",
  "open-graph": "og tags, social media, twitter card, x card, link preview",
  entity: "knowledge graph",
  "internal-links": "internal linking",
  "anchor-text": "link text",
  backlinks: "inbound links, incoming links, off-page",
  "link-gap": "backlink gap, competitor links",
  "referring-domains": "domain authority",
  nofollow: "rel nofollow, paid links",
  disavow: "toxic links",
  "broken-links": "404, dead links",
  hreflang: "international seo, language tags, multilingual",
  "ai-overviews": "sge, ai mode, ai answers",
  "generative-engine-optimization": "aeo, answer engine optimisation, ai seo, llm seo",
  "ai-crawlers": "ai bots, llm, block a bot, block bots, stop ai bots, allow bots",
  "llms-txt": "llm",
  "share-of-voice": "sov, ai visibility",
  ctr: "click rate",
  "striking-distance": "low hanging fruit, page two",
  "search-console": "gsc, webmaster tools",
  nap: "local seo, citations",
  "local-business-schema": "local seo, local business schema",
  "mobile-first-indexing": "mobile indexing, responsive",
  https: "ssl, tls, certificate, secure, security",
  indexnow: "index now, instant indexing"
};

/** @type {[RegExp, string][]} */
const CHECKS = [
  [/open graph|og:|social share/i, "og, open graph, social, twitter card, x card, link preview"],
  [/meta description/i, "serp snippet"],
  [/title tag|missing title|long title|short title|generic title/i, "serp snippet, page title, meta title"],
  [/missing or weak title/i, "serp snippet, page title, meta title, title tag, no title, title too short"],
  [/json-ld|structured data|schema/i, "json-ld, schema markup, rich results"],
  [/robots\.txt/i, "robots file, disallow"],
  [/canonical/i, "duplicate, canonical tag"],
  [/broken (?:internal |external )?links?|broken target/i, "404, dead links, broken links"],
  [/\b404\b|not found/i, "404"],
  [/answers with (?:an )?http/i, "500 error, server error, 404"],
  [/long title/i, "title too long"],
  [/heading levels|heading hierarchy/i, "heading order"],
  [/countdown|limited time|scarcity|deadline/i, "fake urgency, dark patterns"],
  [/pre-ticked|auto-renewal|mandatory fees/i, "dark patterns, hidden fees"],
  [/character encoding/i, "charset"],
  [/(?:needs|only in|by) javascript/i, "js rendering, javascript rendering"],
  [/dmarc|\bspf\b/i, "email spoofing"],
  [/your cdn/i, "cdn cache"],
  [/hard to read or share/i, "url structure, long urls"],
  [/took too long/i, "response time, timeout"],
  [/placeholder text/i, "lorem ipsum"],
  [/sign-in page/i, "login wall, password page"],
  [/noindex|out of google|blocks search engines/i, "page not showing on google, not indexed, is my page on google"],
  [/non-https|not served over https/i, "secure site"],
  [/analytics tag|ga4/i, "google analytics, gtm, tag manager"],
  [/ad pixels/i, "tracking pixel"],
  [/ai answer crawlers|ai crawlers/i, "ai crawler, ai bots, gptbot, claudebot, perplexitybot"],
  [/\balt\b|alternative text/i, "image alt text, alt tags"],
  [
    /large image files|larger than they display|heavy image payload/i,
    "image size, file size, picture size, too big, too large, too heavy, oversized, huge, compress images, resize images"
  ],
  [/large total page payload|large html response/i, "page size, page weight, too big, too heavy, oversized, huge"],
  [/largest contentful/i, "lcp"],
  [/layout shift/i, "cls"],
  [/contrast/i, "color contrast"],
  [/non-https/i, "mixed content"],
  [
    /largest contentful|layout shift|slow|speed|render-blocking|\b(lcp|cls|inp|ttfb)\b/i,
    "page speed, core web vitals, performance"
  ],
  [/https|certificate|hsts|mixed content/i, "ssl, tls, security"],
  [/noindex/i, "indexing, no index"],
  [/redirect/i, "301, 302"],
  [/viewport|tap target/i, "mobile, responsive"],
  [/hreflang/i, "international, language"],
  [/sitemap/i, "site map"],
  [/\bh1\b|heading/i, "h1, headings"],
  [/low-inbound|no internal links/i, "orphan pages"],
  [/thin rendered content/i, "word count"],
  [/llms\.txt/i, "llm"],
  [/\bslow|rendered load|largest contentful|took too long/i, "slow site, slow website, slow pages, slow loading"],
  [/\b404\b|not found|broken (?:internal |external )?links?|answers with (?:an )?http/i, "404 error, 404 errors"]
];

const AREAS = {
  content: "titles headings and content, on page seo, on-page",
  conversion: "conversion and trust, conversion, conversion rate, cro, cta, call to action",
  quality: "content quality, quality, e-e-a-t, eeat, helpful content",
  indexing: "crawling and indexing, crawling, indexing, crawl, crawlability, indexability, indexation",
  links: "links, linking, internal linking",
  structured: "structured data, schema, schema markup, json-ld, rich results, rich snippets",
  speed:
    "speed, performance, page speed, site speed, slow site, slow website, slow pages, core web vitals, web vitals, cwv, pagespeed, loading speed",
  images: "images, image, pictures, photos, image seo",
  accessibility: "accessibility, a11y, wcag, ada, accessible, screen reader",
  security: "security, secure, hacked, hack, malware, vulnerabilities",
  privacy:
    "privacy and consent, privacy, consent, gdpr, ccpa, cpra, cookie consent, cookie banner, data protection, tracking consent",
  analytics: "analytics and tracking, analytics, tracking, ga4, google analytics, measurement",
  ai: "ai search and agents, ai, ai search, ai agents, geo, aeo, llm, ai seo, generative engine optimization, answer engine optimisation",
  search: "rankings and search data, rankings, ranking, search data, search console, gsc",
  brand: "social video and brand, brand",
  local: "local search, local, local seo, google business profile, gbp, gmb, google maps, maps",
  stores: "stores and platforms, stores, platforms, ecommerce, e-commerce, shop, online store",
  industry: "industry checks, industry, vertical",
  ads: "paid ads, ads, advertising, ppc, google ads, adwords, paid search"
};

const of = (/** @type {Record<string, string>} */ map) => (/** @type {string} */ slug) =>
  Object.hasOwn(map, slug) ? map[slug] : "";

export const areaTopics = of(AREAS);
export const toolKeywords = of(TOOLS);
export const integrationKeywords = of(INTEGRATIONS);
export const glossaryKeywords = of(GLOSSARY);

/** @param {string} title */
export const checkKeywords = (title) =>
  CHECKS.filter(([pattern]) => pattern.test(title))
    .map(([, words]) => words)
    .join(", ");
