import {
  BING_API_LIMITS,
  BING_PERIODS,
  apiBingAiCitations,
  apiBingCrawlIssues,
  apiBingPages,
  apiBingQueries,
  apiBingSitemaps,
  apiBingSites,
  apiBingSubmitSitemap,
  apiBingSubmitUrls,
  apiBingTraffic,
  apiBingUrlInfo
} from "../bing-api.js";
import { BING_NOTE, READ_ONLY_WEB, WRITE_WEB } from "./tool-kit.js";
import { z } from "zod";

/** @param {import("./tool-kit.js").McpServer} server @param {import("./tool-kit.js").ToolCall} call */
export function registerBingTools(server, call) {
  const site = z.string().optional().describe("Bing site (https://example.com/) or a domain; optional with one site");
  const period = z.enum(Object.keys(BING_PERIODS)).optional().describe("Last 7d, 28d (default), 90d or 6m");
  const limit = z.number().int().min(1).max(BING_API_LIMITS.rows).optional().describe("Rows, default 100");
  /** @param {Record<string, unknown>} input */
  const query = (input) =>
    new URLSearchParams(
      /** @type {[string, string][]} URLSearchParams writes a number as text */ (
        Object.entries(input).filter(([, value]) => value !== undefined && value !== "")
      )
    );
  /** @param {string} name @param {string} title @param {string} description @param {string} path
   * @param {import("./tool-kit.js").ToolHandler} handler @param {z.ZodRawShape} shape */
  const readTool = (name, title, description, path, handler, shape) =>
    server.registerTool(
      name,
      {
        title,
        annotations: { title, ...READ_ONLY_WEB },
        description: `${description}${BING_NOTE}`,
        inputSchema: z.object(shape)
      },
      (input) => call(`${path}?${query(input)}`, handler)
    );
  /** @param {string} name @param {string} title @param {string} description @param {string} path
   * @param {import("./tool-kit.js").ToolHandler} handler @param {z.ZodRawShape} shape @param {typeof WRITE_WEB} [hints] */
  const postTool = (name, title, description, path, handler, shape, hints = WRITE_WEB) =>
    server.registerTool(
      name,
      {
        title,
        annotations: { title, ...hints },
        description: `${description}${BING_NOTE}`,
        inputSchema: z.object(shape)
      },
      (input) => call(path, handler, { method: "POST", body: input })
    );

  readTool(
    "bing_list_sites",
    "List Bing Webmaster sites",
    "List the verified sites in the user's Bing Webmaster Tools, with the names the other Bing tools take. Use it first, to find the site for the other bing_ tools. Example: 'which sites are in my Bing Webmaster Tools?'.",
    "/v1/bing/sites",
    apiBingSites,
    {}
  );
  readTool(
    "bing_queries",
    "Bing search queries",
    "Bing search queries for a site with clicks, impressions, ctr and average position, best first. Use it when the user asks what people search on Bing to find them. Example: 'top Bing queries last month'.",
    "/v1/bing/queries",
    apiBingQueries,
    { site, period, limit }
  );
  readTool(
    "bing_pages",
    "Bing top pages",
    "Pages of a site in Bing search with clicks, impressions, ctr and average position, best first. Use it when the user asks which pages get Bing traffic. Example: 'my best pages on Bing'.",
    "/v1/bing/pages",
    apiBingPages,
    { site, period, limit }
  );
  readTool(
    "bing_traffic",
    "Bing clicks and impressions by day",
    "Daily Bing clicks and impressions for a site, with totals for the period. Use it when the user asks how Bing traffic changed over time. Example: 'Bing clicks by day'.",
    "/v1/bing/traffic",
    apiBingTraffic,
    { site, period }
  );
  readTool(
    "bing_crawl_issues",
    "Bing crawl problems",
    "Pages Bing could not crawl or index (redirects, 4xx, 5xx, blocked by robots.txt, DNS, timeouts, malware), counted by type with the worst URLs first, plus pages in Bing's index and last week's crawl numbers. Use it when the user asks what Bing can't crawl. Example: 'any Bing crawl errors?'.",
    "/v1/bing/crawl-issues",
    apiBingCrawlIssues,
    { site, limit }
  );
  readTool(
    "bing_list_sitemaps",
    "List Bing sitemaps",
    "Sitemaps and feeds Bing knows for a site, with status, URL count, submit and last crawl dates. Use it when the user asks whether Bing read their sitemap. Example: 'is my sitemap in Bing?'.",
    "/v1/bing/sitemaps",
    apiBingSitemaps,
    { site }
  );
  postTool(
    "bing_inspect_url",
    "Inspect a URL in Bing",
    "Bing's record of one URL: HTTP status, last crawl, discovery date, size, links and child URLs. Use it when the user asks whether Bing indexed a page.",
    "/v1/bing/url-info",
    apiBingUrlInfo,
    {
      site,
      url: z.string().describe("Full URL on the site, like https://example.com/pricing")
    },
    READ_ONLY_WEB
  );
  postTool(
    "bing_submit_urls",
    "Submit URLs to Bing",
    `Ask Bing to crawl up to ${BING_API_LIMITS.submitBatch} URLs of the site now. Checks the site's daily quota first and returns what is left. Use it after pages change, so Bing recrawls them. Example: 'tell Bing about my new pricing page'.`,
    "/v1/bing/submit-urls",
    apiBingSubmitUrls,
    {
      site,
      urls: z.array(z.string()).min(1).max(BING_API_LIMITS.submitBatch).describe("Full URLs on the site")
    }
  );
  postTool(
    "bing_submit_sitemap",
    "Submit a sitemap to Bing",
    "Submit a sitemap or feed URL of the site to Bing. Use it after a new or moved sitemap goes live.",
    "/v1/bing/sitemaps",
    apiBingSubmitSitemap,
    {
      site,
      sitemap: z.string().describe("Sitemap URL on the site, like https://example.com/sitemap.xml")
    }
  );
  postTool(
    "bing_ai_citations",
    "Read a Bing AI Performance export",
    "Bing's API has no AI citations data, so pass the CSV the user exports from Bing Webmaster Tools, AI Performance (grounding queries or pages). Returns how often Copilot and Bing AI cited the site, by query and page. Use it when the user asks whether Copilot or Bing AI answers cite them. Example: 'is Copilot citing my site?'.",
    "/v1/bing/ai-citations",
    apiBingAiCitations,
    {
      site,
      csv: z.string().describe("The exported CSV text")
    },
    READ_ONLY_WEB
  );
}
