import { contentOnErrorStatus } from "../../error-pages.js";
import {
  DOCS,
  GOOGLEBOT_HTML_BYTES,
  GOOGLEBOT_LIMIT_DOC,
  NETWORK_BUSY_REQUESTS,
  NETWORK_IDLE_WAIT_MS,
  RESOURCE_LIMITS
} from "../limits.js";
import { formatBytes } from "../page-helpers.js";
import { forCount } from "../../for-count.js";

/** @description One page's delivery findings: slow or unsettled rendering, a page plain requests can't fetch, content served on an error status, an error status, and HTML over Googlebot's limit or too large. They come right after the page's resource findings, in this order.
 * @param {any} context */
export function pageDeliveryFindings({ issue, page, rendered }) {
  const neverSettled = rendered.loadSettled === false;
  if (neverSettled || rendered.loadDurationMs > RESOURCE_LIMITS.slowRenderMs)
    issue(
      "warning",
      "Slow rendered load",
      "Visitors wait longer before they can use the page, and some leave.",
      neverSettled
        ? `The page was still making more than ${NETWORK_BUSY_REQUESTS} requests at once ${NETWORK_IDLE_WAIT_MS / 1000}s after it loaded.`
        : `Rendered audit reached network almost-idle in ${rendered.loadDurationMs}ms.`,
      "Defer render-blocking scripts the first view doesn't need, compress large files, then rerun the audit to compare load time.",
      { source: DOCS.coreWebVitals, confidence: "needs-review" }
    );

  if (page.rawUnavailable)
    issue(
      "notice",
      "Plain requests can't read this page",
      "A browser loaded this page, but a plain HTTP request did not get its HTML. Search and AI crawlers that skip JavaScript fetch pages the same plain way, so a firewall or bot check may be turning some of them away too. Checks that compare the raw HTML with the browser, and internal links refused the same way, were left out.",
      `A browser loaded the page with HTTP ${page.status}, but ${page.rawUnavailable}.`,
      "Check your CDN, firewall or bot-protection settings and make sure they let in the search and AI crawlers you want (Googlebot, Bingbot, OAI-SearchBot, PerplexityBot, Claude-SearchBot). Also allow user agents containing SEOFixKit so the audit can read the page; the linked guide has a Cloudflare rule. Then rerun the audit.",
      { source: DOCS.ourCrawler, confidence: "needs-review" }
    );

  if (contentOnErrorStatus(page))
    issue(
      "critical",
      `Page shows content but answers with HTTP ${page.status}`,
      "Visitors see this page, but the server sends an error code with it, so Google treats the address as missing and won't index it. This usually means a single-page app is served from the host's 404 fallback instead of a rewrite.",
      `The server sent HTTP ${page.status} for ${page.url}, but the page shows ${page.rendered?.wordCount || page.static?.wordCount || 0} ${forCount(page.rendered?.wordCount || page.static?.wordCount, "word", "words")} under the heading "${page.rendered?.h1s?.[0] || page.static?.h1s?.[0] || ""}".`,
      "Make this URL answer with HTTP 200. For a single-page app, add a rewrite that serves index.html with 200 for app routes (Netlify: /* /index.html 200 in _redirects; Vercel: a rewrites rule in vercel.json; Cloudflare Pages: remove the 404.html so the SPA fallback applies). GitHub Pages can't rewrite, so prerender each route or move hosts. Then rerun the audit.",
      {
        source: "https://developers.google.com/search/docs/crawling-indexing/http-network-errors",
        confidence: "verified"
      }
    );
  else if (Number(page.status) >= 400)
    issue(
      "critical",
      `Page answers with HTTP ${page.status}`,
      "Search engines drop pages that answer with an error code, and visitors see an error instead of your content. The other checks on this page describe the error page, not your real one.",
      `The server sent HTTP ${page.status} for ${page.url}.`,
      "Fix the server or the redirect so this URL answers with HTTP 200, then rerun the audit.",
      {
        source: "https://developers.google.com/search/docs/crawling-indexing/http-network-errors",
        confidence: "verified"
      }
    );

  if (page.htmlBytes > GOOGLEBOT_HTML_BYTES)
    issue(
      "warning",
      "HTML is over Google's 2 MB limit",
      "Googlebot reads only the first 2 MB of a page's HTML and indexes nothing after that point. Text, links and structured data near the end of this page can be invisible to Google.",
      `The uncompressed HTML runs past ${formatBytes(GOOGLEBOT_HTML_BYTES)}, where Googlebot stops reading.`,
      "Move inline images (base64), large inline scripts, styles and JSON data into separate files, and split very long pages. Keep the main content, links and JSON-LD well inside the first 2 MB.",
      { source: GOOGLEBOT_LIMIT_DOC, confidence: "verified" }
    );
  else if (page.transferSize > RESOURCE_LIMITS.largeHtmlBytes)
    issue(
      "notice",
      "Large HTML response",
      "A heavy HTML file takes longer to download and usually carries data the page doesn't need inline.",
      `Initial HTML response was about ${formatBytes(page.transferSize)}.`,
      "Move large inline data and scripts into separate files, remove unused markup, and turn on gzip or Brotli compression.",
      { source: DOCS.coreWebVitals, confidence: "needs-review" }
    );
}
