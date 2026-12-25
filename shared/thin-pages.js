export const THIN_PAGE_MIN_WORDS = 200;
export const THIN_PAGE_BOILERPLATE_PAGES = 5;
export const THIN_PAGE_SECTIONS = ["/glossary/", "/integrations/", "/issues/", "/templates/", "/blog/", "/vs/"];

/** @param {string} path */
export const judgedForThinness = (path) => THIN_PAGE_SECTIONS.some((prefix) => path.startsWith(prefix));

const BLOCK_TAGS =
  /<\/?(?:p|li|h[1-6]|td|th|dt|dd|summary|figcaption|blockquote|pre|div|section|article|caption|label)\b[^>]*>/;

/** @param {string} html the blocks of text inside the page's main element, one per paragraph, list item, heading or
 * cell, with tags and entities removed.
 * @returns {string[]}
 */
export function textBlocks(html) {
  const main = html.match(/<main\b[\s\S]*<\/main>/)?.[0] || "";
  return [
    ...new Set(
      main
        .replace(/<script\b[\s\S]*?<\/script\b[^>]*>|<style\b[\s\S]*?<\/style\b[^>]*>/gi, " ")
        .split(BLOCK_TAGS)
        .map((block) =>
          block
            .replace(/<[^>]+>/g, " ")
            .replace(/&[a-z#0-9]+;/gi, " ")
            .replace(/\s+/g, " ")
            .trim()
        )
        .filter(Boolean)
    )
  ];
}

/** @param {string} text */
const wordsIn = (text) => text.split(" ").filter((word) => /[\p{L}\p{N}]/u.test(word)).length;

/** @param {Map<string, string>} pages every public page's HTML by path. A block of text that appears on
 * THIN_PAGE_BOILERPLATE_PAGES pages or more is template, so it doesn't count toward a page's own words.
 * @returns {Map<string, number>} each page's unique words
 */
export function uniqueWordCounts(pages) {
  /** @type {Map<string, number>} */
  const seen = new Map();
  /** @type {Map<string, string[]>} */
  const blocks = new Map();
  for (const [path, html] of pages) {
    const list = textBlocks(html);
    blocks.set(path, list);
    for (const block of list) seen.set(block, (seen.get(block) || 0) + 1);
  }
  const counts = new Map();
  for (const [path, list] of blocks) {
    counts.set(
      path,
      list
        .filter(
          (block) =>
            /** @type {number} the loop above counted every block */ (seen.get(block)) < THIN_PAGE_BOILERPLATE_PAGES
        )
        .reduce((sum, block) => sum + wordsIn(block), 0)
    );
  }
  return counts;
}

/** @param {Map<string, number>} counts
 * @returns {string[]} the templated pages with fewer than THIN_PAGE_MIN_WORDS words of their own. They stay
 * reachable and linked, but are served noindex, follow and left out of the sitemap until they say more.
 */
export const thinPaths = (counts) =>
  [...counts]
    .filter(([path, words]) => judgedForThinness(path) && words < THIN_PAGE_MIN_WORDS)
    .map(([path]) => path)
    .sort();

export const THIN_PATHS = [
  "/glossary/ai-crawlers",
  "/glossary/ai-overviews",
  "/glossary/alt-text",
  "/glossary/anchor-text",
  "/glossary/author-schema",
  "/glossary/backlinks",
  "/glossary/breadcrumbs",
  "/glossary/broken-links",
  "/glossary/canonical-tag",
  "/glossary/click-depth",
  "/glossary/cls",
  "/glossary/core-web-vitals",
  "/glossary/crawl-budget",
  "/glossary/crux",
  "/glossary/ctr",
  "/glossary/disavow",
  "/glossary/duplicate-content",
  "/glossary/e-e-a-t",
  "/glossary/entity",
  "/glossary/faceted-navigation",
  "/glossary/generative-engine-optimization",
  "/glossary/h1",
  "/glossary/heading-hierarchy",
  "/glossary/helpful-content",
  "/glossary/hreflang",
  "/glossary/http-status-codes",
  "/glossary/https",
  "/glossary/hydration",
  "/glossary/image-optimization",
  "/glossary/impressions",
  "/glossary/indexability",
  "/glossary/indexnow",
  "/glossary/inp",
  "/glossary/internal-links",
  "/glossary/javascript-rendering",
  "/glossary/json-ld",
  "/glossary/keyword-cannibalization",
  "/glossary/lastmod",
  "/glossary/lcp",
  "/glossary/link-gap",
  "/glossary/llms-txt",
  "/glossary/local-business-schema",
  "/glossary/meta-description",
  "/glossary/mobile-first-indexing",
  "/glossary/nap",
  "/glossary/nofollow",
  "/glossary/noindex",
  "/glossary/open-graph",
  "/glossary/orphan-page",
  "/glossary/passage-ranking",
  "/glossary/redirect-chain",
  "/glossary/referring-domains",
  "/glossary/render-blocking",
  "/glossary/rich-results",
  "/glossary/robots-txt",
  "/glossary/search-console",
  "/glossary/search-intent",
  "/glossary/server-side-rendering",
  "/glossary/share-of-voice",
  "/glossary/soft-404",
  "/glossary/striking-distance",
  "/glossary/structured-data",
  "/glossary/thin-content",
  "/glossary/title-tag",
  "/glossary/ttfb",
  "/glossary/url-parameters",
  "/glossary/x-default",
  "/glossary/x-robots-tag",
  "/glossary/xml-sitemap",
  "/integrations/api-webhooks",
  "/integrations/asana",
  "/integrations/audit-widget",
  "/integrations/bigcommerce",
  "/integrations/bigquery",
  "/integrations/bing-webmaster-tools",
  "/integrations/callrail",
  "/integrations/chrome-extension",
  "/integrations/clickup",
  "/integrations/contentful",
  "/integrations/datocms",
  "/integrations/discord",
  "/integrations/duda",
  "/integrations/fathom",
  "/integrations/ghost",
  "/integrations/github",
  "/integrations/github-action",
  "/integrations/gitlab",
  "/integrations/gitlab-ci",
  "/integrations/gmail-outlook",
  "/integrations/google-ads",
  "/integrations/google-analytics-4",
  "/integrations/google-business-profile",
  "/integrations/google-chat",
  "/integrations/google-docs",
  "/integrations/google-merchant-center",
  "/integrations/google-search-console",
  "/integrations/google-sheets-looker-studio",
  "/integrations/highlevel",
  "/integrations/hubspot",
  "/integrations/hubspot-cms",
  "/integrations/indexnow",
  "/integrations/jira",
  "/integrations/linear",
  "/integrations/magento",
  "/integrations/matomo",
  "/integrations/mcp",
  "/integrations/microsoft-advertising",
  "/integrations/microsoft-teams",
  "/integrations/monday",
  "/integrations/n8n",
  "/integrations/netlify",
  "/integrations/notion",
  "/integrations/openai-ads",
  "/integrations/payload",
  "/integrations/plausible",
  "/integrations/posthog",
  "/integrations/sanity",
  "/integrations/server-logs",
  "/integrations/shopify",
  "/integrations/slack",
  "/integrations/storyblok",
  "/integrations/strapi",
  "/integrations/trello",
  "/integrations/umami",
  "/integrations/vercel",
  "/integrations/webflow",
  "/integrations/wix",
  "/integrations/wordpress",
  "/integrations/zapier",
  "/issues/accessibility",
  "/issues/duplicate-titles",
  "/issues/hreflang",
  "/issues/javascript-content",
  "/issues/long-title",
  "/issues/missing-canonical",
  "/issues/missing-h1",
  "/issues/missing-meta-description",
  "/issues/missing-title",
  "/issues/mobile-parity",
  "/issues/multiple-h1",
  "/issues/near-duplicate-content",
  "/issues/noindex",
  "/issues/page-weight",
  "/issues/parameter-urls",
  "/issues/robots-txt",
  "/issues/search-console-signals",
  "/issues/site-hygiene",
  "/issues/sitemap",
  "/issues/social-preview",
  "/issues/soft-404",
  "/issues/structured-data",
  "/issues/thin-content",
  "/issues/viewport-and-basics",
  "/templates/client-seo-report",
  "/templates/content-brief",
  "/templates/llms-txt-starter",
  "/templates/robots-txt-ai-crawlers",
  "/templates/seo-audit-report",
  "/templates/seo-fix-tracker",
  "/templates/site-migration-redirect-map"
];
