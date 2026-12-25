import { isBotWall } from "../../bot-walls.js";
import { softNotFoundFinding } from "../../page-content-rules.js";
import {
  TRAINING_USAGE_TOKEN,
  contentUsageOf,
  describeBlocked,
  regionalCrawlersFor,
  robotsAccess
} from "../../robots-access.js";
import { ROBOTS_MAX_BYTES } from "../limits.js";
import { landedAddress, sitemapLooksHtml } from "../page-helpers.js";

/** @description The site-level findings about crawler access: robots.txt status and size, AI training and Google product crawler blocks, regional and search crawler blocks, the sitemap and the soft 404 probe. They come after every page finding, in this order.
 * @param {{ pages: import("../types").AuditPage[], startUrl: string, robots: import("../types").FetchedText & { htmlBytes?: number | null }, sitemap: import("../types").FetchedText & { probed?: string[] }, notFoundProbe: (import("../types").FetchedText & { url?: string }) | null | undefined, notFoundProbeUrl: string }} context
 * @param {(finding: import("../types").AuditFinding) => void} add */
export function crawlerAccessFindings({ pages, startUrl, robots, sitemap, notFoundProbe, notFoundProbeUrl }, add) {
  const sitemapIsHtml = sitemapLooksHtml(sitemap);
  const sitemapOk = sitemap.ok && !sitemapIsHtml;
  const sitemapLine = sitemapOk && sitemap.url ? `\n\nSitemap: ${sitemap.url}` : "";
  const robotsStatus = Number(robots.status) || 0;
  if (robotsStatus === 429 || robotsStatus >= 500)
    add({
      type: "issue",
      severity: "critical",
      title: "Robots.txt returns a server error, so Google may stop crawling",
      why: "When /robots.txt answers with a 5xx or 429 error, Google treats the whole site as off-limits and crawls little or nothing until it loads again. After about 30 days it falls back to its last good copy, and with no saved copy it stops crawling the site.",
      evidence: `GET /robots.txt returned HTTP ${robotsStatus}.`,
      fix: "Make /robots.txt answer 200 with your rules (or 404 if you have none). Check firewall, rate-limit and bot-protection rules don't block it.",
      source: "https://developers.google.com/search/docs/crawling-indexing/robots/robots_txt#http-status-codes",
      acceptance: "GET /robots.txt returns 200 or 404 for Googlebot."
    });
  else if (!robots.ok && !robotsStatus)
    add({
      type: "issue",
      severity: "warning",
      title: "Robots.txt could not be loaded",
      why: "Google treats a robots.txt it can't reach like a server error and slows or stops crawling until it loads.",
      evidence: `GET /robots.txt failed: ${robots.error || "no response"}.`,
      fix: "Check that /robots.txt answers quickly with 200 and that no firewall or bot rule blocks it.",
      source: "https://developers.google.com/search/docs/crawling-indexing/robots/robots_txt#http-status-codes"
    });
  else if (!robots.ok)
    add({
      type: "issue",
      severity: "warning",
      title: "Robots.txt not found",
      why: "Search engines check /robots.txt first to see what they may crawl and where your sitemap is.",
      evidence: `GET /robots.txt returned ${robots.status || "no response"}.`,
      fix: "Add a robots.txt file at the site root with a Sitemap: line.",
      snippet: `User-agent: *\nAllow: /${sitemapLine}`
    });

  if (robots.ok && Number(robots.htmlBytes || 0) > ROBOTS_MAX_BYTES)
    add({
      type: "issue",
      severity: "warning",
      title: "Robots.txt is larger than Google reads",
      why: "Google reads only the first 500 KiB of robots.txt and ignores every rule after that, so later Disallow or Allow lines silently stop working.",
      evidence: `/robots.txt is ${Math.round(Number(robots.htmlBytes) / 1024)} KiB.`,
      fix: "Shorten robots.txt: merge repeated rules into wildcard patterns and drop rules for paths that no longer exist.",
      source: "https://developers.google.com/search/docs/crawling-indexing/robots/robots_txt#file-format"
    });

  const access = robotsAccess(robots, landedAddress(pages[0]) || startUrl);
  const usage = contentUsageOf(robots, pages[0]?.headers);
  const trainingAllowed = (access?.ai || []).filter((bot) => bot.purpose === "training" && bot.allowed);
  const contentSignalNo = usage.signals.some((group) => group.signal?.["ai-train"] === false);
  const tokenOnly = usage.usageToken && !usage.lines.length && !contentSignalNo;
  const declaredAs = usage.lines.length
    ? "Content-Usage: train-ai=n"
    : contentSignalNo
      ? "Content-Signal: ai-train=no"
      : `a User-agent: ${TRAINING_USAGE_TOKEN} group`;
  if (usage.noTraining && trainingAllowed.length)
    add({
      type: "issue",
      severity: "notice",
      title: "Your no-AI-training signal is overridden by robots.txt",
      why: tokenOnly
        ? `You declare ${declaredAs} that blocks training, but so far only Anthropic honours it. Other training crawlers still read their own robots.txt group or the * group, which lets them in.`
        : `You declare ${declaredAs}, but robots.txt still lets training crawlers in. Crawlers follow the more specific per-crawler robots.txt rule, so your content can still be used for training.`,
      evidence: `${usage.lines.length ? `Content-Usage: ${usage.lines.join("; ")}` : contentSignalNo ? "Content-Signal in robots.txt says ai-train=no" : `robots.txt has User-agent: ${TRAINING_USAGE_TOKEN} with Disallow: /`}. robots.txt allows ${trainingAllowed.map((bot) => bot.agent).join(", ")}.`,
      fix: "If you don't want AI training, add Disallow: / groups for the training crawlers (GPTBot, ClaudeBot, Google-Extended, CCBot and others). Keep answer crawlers such as OAI-SearchBot and Claude-SearchBot allowed so you still appear in AI answers.",
      source: "https://datatracker.ietf.org/wg/aipref/about/"
    });
  const sellsProducts = pages.some((page) => page.storeFacts?.products?.some((product) => product.hasOffer));
  const productBlocks = (access?.blockedGoogleProducts || []).filter((bot) => !bot.store || sellsProducts);
  if (productBlocks.length)
    add({
      type: "issue",
      severity: productBlocks.some((bot) => bot.agent !== "Google-CloudVertexBot") ? "warning" : "notice",
      title: "Robots.txt blocks one of Google's product crawlers",
      why: "Googlebot-Image fills Google Images, Storebot-Google checks product pages for Shopping, and Google-CloudVertexBot indexes sites for Vertex AI Search. Each obeys its own robots.txt group, so a block there hides you from that product even though Googlebot is allowed.",
      evidence: `For ${access?.path}, robots.txt blocks ${productBlocks.map((bot) => `${bot.agent} (${bot.product})${bot.rule ? ` with "${bot.rule}"` : ""}`).join(", ")}.`,
      fix: "Remove the Disallow lines from those User-agent groups unless you mean to opt out of that Google product.",
      source: "https://developers.google.com/crawling/docs/crawlers-fetchers/google-common-crawlers"
    });
  const audienceCrawlers = new Set(
    regionalCrawlersFor(pages[0]?.rendered?.lang || pages[0]?.static?.lang || "").map((bot) => bot.agent)
  );
  const regionalBlocks = (access?.blockedRegionalSearch || []).filter((bot) => audienceCrawlers.has(bot.agent));
  if (regionalBlocks.length)
    add({
      type: "issue",
      severity: "warning",
      title: "Robots.txt blocks a search engine your visitors use",
      why: "Apple's Applebot feeds Spotlight, Siri and Safari suggestions on every iPhone and Mac, Yahoo's Slurp crawls for Yahoo Search, and Yandex, Baidu, Naver and Seznam lead search in their markets. Each obeys its own robots.txt group, so a block there hides you from that engine even though Googlebot and Bingbot are allowed.",
      evidence: `For ${access?.path}, robots.txt blocks ${regionalBlocks.map((bot) => `${bot.agent} (${bot.product})${bot.rule ? ` with "${bot.rule}"` : ""}`).join(", ")}.`,
      fix: "Remove the Disallow lines from those User-agent groups. To keep Apple from training AI on your pages while staying in Spotlight and Siri, block Applebot-Extended instead of Applebot.",
      source: "https://support.apple.com/en-us/119829"
    });
  if (access?.blockedSearch.length)
    add({
      type: "issue",
      severity: "critical",
      title: "Robots.txt blocks search engines from your site",
      why: "Search engines obey robots.txt. While this rule stays, your pages can drop out of Google and Bing results.",
      evidence: `For ${access.path}, robots.txt blocks ${describeBlocked(access.blockedSearch)}.`,
      fix: "Remove the Disallow rule that covers your public pages. Keep Disallow only for private areas like /admin or /cart.",
      snippet: `User-agent: *\nAllow: /${sitemapLine}`,
      acceptance: "The robots.txt tester shows Googlebot and Bingbot allowed on your homepage."
    });

  if (access && sitemapOk && !access.sitemaps.length)
    add({
      type: "issue",
      severity: "notice",
      title: "Robots.txt does not list your sitemap",
      why: "A Sitemap: line in robots.txt is how every search engine and AI crawler finds your sitemap without being told.",
      evidence: "robots.txt loads but has no Sitemap: line.",
      fix: "Add a Sitemap: line with the full URL of your sitemap to the end of robots.txt.",
      snippet: `Sitemap: ${sitemap.url || new URL("/sitemap.xml", startUrl).href}`
    });

  if (!sitemapOk && !access?.sitemaps?.length && !isBotWall(sitemap))
    add({
      type: "issue",
      severity: "warning",
      title: "Sitemap not found",
      why: "A sitemap lists the pages you want search engines to find.",
      evidence: `${
        sitemapIsHtml
          ? "GET /sitemap.xml returned 200 with an HTML page, not XML, and robots.txt names no other sitemap."
          : `GET /sitemap.xml returned ${sitemap.status || "no response"}.`
      }${
        (sitemap.probed || []).length > 1
          ? ` Also tried ${sitemap.probed
              ?.slice(1)
              .map((url) => new URL(url).pathname)
              .join(", ")}: none is a sitemap.`
          : ""
      }`,
      fix: "Publish /sitemap.xml listing your public pages, and add its URL to robots.txt."
    });

  const softNotFound = isBotWall(notFoundProbe) ? null : softNotFoundFinding(notFoundProbe, notFoundProbeUrl);
  if (softNotFound) add(softNotFound);
}
