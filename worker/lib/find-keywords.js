const TOOLS = {
  "meta-tags":
    "meta tags, meta description, title tag, head tags, html tags, seo tags, og tags, open graph, twitter card, social",
  "serp-preview":
    "serp snippet, snippet preview, search result preview, meta description, title length, pixel width, google preview",
  "open-graph":
    "og tags, og:image, open graph, meta tags, twitter card, x card, social media, social share preview, link preview",
  schema: "json-ld, structured data, rich results, rich snippets, schema.org",
  "robots-txt": "robots file, block ai bots, gptbot, disallow, crawlers",
  "robots-txt-tester": "robots file, validator, check robots, blocked url, disallow",
  "llms-txt": "llm, ai, llms file, chatgpt",
  hreflang: "international seo, multilingual, language alternates, x-default, localisation",
  redirects: "301 redirect, 302, htaccess, redirect map, migration",
  "sitemap-generator": "site map, xml sitemap, sitemap creator",
  "utm-builder": "utm parameters, tracking url, campaign url, google analytics",
  "word-counter": "character count, letter count, readability, content length",
  "keyword-density": "keyword frequency, keyword stuffing, word frequency, seo content",
  disavow: "bad backlinks, toxic links, spam links, link removal",
  "seo-checklist": "to do list, audit checklist, guide, generative engine optimisation, geo",
  "redirect-checker": "301, 302, redirect chain, redirect loop, status code, url tracer",
  "http-header-checker": "status code, 404, 301, http status, response headers, x-robots-tag, cache control",
  "indexability-checker": "noindex, index status, canonical tag, crawlable, google index",
  "ai-crawler-checker": "gptbot, claudebot, perplexitybot, robots.txt, ai bots, llm",
  "structured-data-validator": "json-ld, schema markup, schema validator, rich results test, schema.org",
  "core-web-vitals": "page speed, site speed, pagespeed, performance, cwv, crux, lighthouse, loading"
};

const ADS = "ads, ppc, sem, paid search";
const HEADLESS = "headless cms, blog";
const TASKS = "send issues, tickets, tasks, project management, issue tracker";
const CHAT = "chat, notifications, alerts";
const ANALYTICS = "analytics, privacy, traffic";

const INTEGRATIONS = {
  "google-search-console": "gsc, webmaster tools, clicks, impressions, keywords",
  "google-analytics-4": "ga, ga4, analytics, traffic",
  "bing-webmaster-tools": "bing, webmaster, search console",
  "google-sheets-looker-studio": "spreadsheet, data studio, csv, export, dashboard",
  github: "git, pr, pull request, code",
  wordpress: "wp, cms, plugin, og tags",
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
  "google-business-profile": "gbp, gmb, google my business, google maps, local seo, listing",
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
  zapier: "automation, no-code, webhooks",
  n8n: "automation, workflow, no-code"
};

const GLOSSARY = {
  "canonical-tag": "rel canonical, canonical url, duplicate",
  noindex: "no index, meta robots, robots meta tag",
  "robots-txt": "robots file, disallow, crawl rules",
  "x-robots-tag": "x robots header",
  "xml-sitemap": "site map, sitemap.xml",
  lastmod: "last modified",
  indexability: "indexing, indexed",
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
  "thin-content": "low quality",
  "keyword-cannibalization": "cannibalization, competing pages",
  "search-intent": "user intent",
  "helpful-content": "helpful content update, hcu",
  "e-e-a-t": "eeat, eat",
  "core-web-vitals": "cwv, page speed",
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
  nofollow: "rel nofollow, paid links",
  disavow: "toxic links",
  "broken-links": "404, dead links",
  hreflang: "international seo, language tags, multilingual",
  "ai-overviews": "sge, ai mode, ai answers",
  "generative-engine-optimization": "aeo, answer engine optimisation, ai seo, llm seo",
  "ai-crawlers": "ai bots, llm",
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
  [/json-ld|structured data|schema/i, "json-ld, schema markup, rich results"],
  [/robots\.txt/i, "robots file, disallow"],
  [/canonical/i, "duplicate"],
  [/404|broken/i, "404, dead links"],
  [/\balt\b|alternative text/i, "image alt text, alt tags"],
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
  [/llms\.txt/i, "llm"]
];

const of = (/** @type {Record<string, string>} */ map) => (/** @type {string} */ slug) =>
  Object.hasOwn(map, slug) ? map[slug] : "";

export const toolKeywords = of(TOOLS);
export const integrationKeywords = of(INTEGRATIONS);
export const glossaryKeywords = of(GLOSSARY);

/** @param {string} title */
export const checkKeywords = (title) =>
  CHECKS.filter(([pattern]) => pattern.test(title))
    .map(([, words]) => words)
    .join(", ");
