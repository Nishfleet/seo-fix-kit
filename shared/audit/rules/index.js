import { isBotWall, isChallenged } from "../../bot-walls.js";
import { isEmailProtectionUrl } from "../../cloudflare-rules.js";
import { contentOnErrorStatus } from "../../error-pages.js";
import { escapeHtml } from "../../html.js";
import { hreflangSlip } from "../../iso-codes.js";
import { isPrivateSignInPage } from "../../nav-rules.js";
import { pageContentFindings, softNotFoundFinding } from "../../page-content-rules.js";
import { resourceWaterfallFindings } from "../../resource-waterfall.js";
import {
  TRAINING_USAGE_TOKEN,
  contentUsageOf,
  describeBlocked,
  regionalCrawlersFor,
  robotsAccess
} from "../../robots-access.js";
import { hasNoindex, mayBeGeneralNoindex } from "../../robots-directives.js";
import { pageRuleFindings, robotsMetaNotes } from "../../site-audit-rules.js";
import {
  buildSchemaSnippet,
  canonicalSnippet,
  descriptionSnippet,
  headingSnippet,
  langSnippet,
  shortenTitle,
  titleSnippet
} from "../../snippet-builders.js";
import { safeOrigin } from "../../url.js";
import { displayWidth, hasWideCharacters } from "../../word-count.js";
import {
  DOCS,
  GOOGLEBOT_HTML_BYTES,
  GOOGLEBOT_LIMIT_DOC,
  NETWORK_BUSY_REQUESTS,
  NETWORK_IDLE_WAIT_MS,
  PERFORMANCE_LIMITS,
  RESOURCE_LIMITS,
  ROBOTS_MAX_BYTES
} from "../limits.js";
import {
  buildSocialSnippet,
  crawlKey,
  formatBytes,
  headerValue,
  isBrokenResource,
  isLocalhost,
  isSameOriginInfraFailure,
  isSameSiteOrigin,
  isThrottledResource,
  landedAddress,
  pathLabel,
  performanceOpportunityEvidence,
  sitemapLooksHtml
} from "../page-helpers.js";

/** @param {any[]} pages @param {string} startUrl @returns {(url: string, title: string) => { url: string, homeTitle: string, sharedTitle: boolean }} the site facts an H1 suggestion needs to tell the page topic from the site name */
export function siteHeadingContext(pages = [], startUrl = "") {
  const counts = new Map();
  let homeTitle = "";
  for (const page of pages) {
    const title = String(page?.rendered?.title || page?.title || "")
      .replace(/\s+/g, " ")
      .trim();
    if (!title) continue;
    counts.set(title, (counts.get(title) || 0) + 1);
    try {
      if (!homeTitle && new URL(page.url).pathname === "/") homeTitle = title;
    } catch {
      continue;
    }
  }
  if (!homeTitle && startUrl) {
    const start = pages.find((page) => page?.url === startUrl);
    homeTitle = String(start?.rendered?.title || start?.title || "").trim();
  }
  return (url, title) => {
    const key = String(title || "")
      .replace(/\s+/g, " ")
      .trim();
    return { url, homeTitle, sharedTitle: Boolean(key) && (counts.get(key) || 0) > 1 };
  };
}

export function buildFindings({
  pages,
  startUrl,
  robots,
  sitemap,
  performance,
  declaredImages,
  pagePerformance,
  notFoundProbe,
  notFoundProbeUrl,
  currentYear,
  now = Date.now(),
  siteHome = null
}) {
  const findings = [];
  let activePage = null;
  const add = (finding) => {
    const pageFields = activePage
      ? {
          pageUrl: activePage.url,
          finalUrl: activePage.finalUrl || activePage.rendered?.finalUrl || activePage.url,
          pageLabel: pathLabel(activePage.url, startUrl)
        }
      : {};
    findings.push({
      id: `${finding.type}-${findings.length + 1}`,
      confidence: finding.confidence || "verified",
      ...pageFields,
      ...finding
    });
  };

  const plainRequestsBlocked = pages.some((page) => page.rawUnavailable);
  const refusedByBotWall = (check) => plainRequestsBlocked && (!check.status || [401, 403].includes(check.status));
  const externalChecks = pages.flatMap((page) => (page.linkChecks || []).filter((check) => check.kind === "external"));
  const externalNoAnswer = externalChecks.filter((check) => !check.status).length;
  const externalUnreachable =
    externalNoAnswer >= EXTERNAL_UNREACHABLE_MIN &&
    externalNoAnswer >= externalChecks.length * EXTERNAL_UNREACHABLE_SHARE;
  const crawledOk = new Set(
    pages
      .filter((page) => Number(page.status) >= 200 && Number(page.status) < 300)
      .flatMap((page) => [page.url, page.finalUrl, page.rendered?.finalUrl].filter(Boolean).map(crawlKey))
  );
  const challenged = pages.flatMap((page) =>
    (page.linkChecks || []).filter((check) => check.kind === "internal" && isChallenged(check))
  );
  const isBrokenInternal = (check) =>
    check.kind === "internal" &&
    isBrokenResource(check) &&
    !refusedByBotWall(check) &&
    !isChallenged(check) &&
    !(!check.status && crawledOk.has(crawlKey(check.url))) &&
    !isSlowResource(check) &&
    !isEmailProtectionUrl(check.url);
  const slowLinks = [
    ...new Set(
      pages.flatMap((page) =>
        (page.linkChecks || [])
          .filter((check) => check.kind === "internal" && isSlowResource(check) && !crawledOk.has(crawlKey(check.url)))
          .map((check) => formatResourceUrl(check.url))
      )
    )
  ];
  if (slowLinks.length && !plainRequestsBlocked)
    add({
      type: "issue",
      severity: "warning",
      title: "Some internal pages took too long to respond",
      why: `These links gave no response within ${RESOURCE_LIMITS.timeoutMs / 1000} s. They may work for a patient visitor, but slow pages waste crawl budget and many people leave before they load.`,
      evidence: `${slowLinks.length} URL${slowLinks.length === 1 ? "" : "s"}, including ${slowLinks.slice(0, 3).join(", ")}.`,
      fix: "Open each URL and time it. Cache it, speed up the database or search query behind it, or stop linking to it if it's an internal search or filter page.",
      acceptance: "Each URL starts responding within 2 seconds.",
      source: "https://developers.google.com/search/docs/crawling-indexing/large-site-managing-crawl-budget",
      confidence: "needs-review",
      effort: "30-90 min",
      workType: "technical"
    });
  if (challenged.length && !plainRequestsBlocked) {
    const urls = [...new Set(challenged.map((check) => formatResourceUrl(check.url)))];
    add({
      type: "issue",
      severity: "notice",
      title: "A bot challenge stopped some of our link checks",
      why: "Your CDN or firewall answered some requests with a challenge page instead of the page itself. Those links weren't checked, and search and AI crawlers that hit the same rule can be blocked too.",
      evidence: `${urls.length} URL${urls.length === 1 ? "" : "s"} challenged, including ${urls.slice(0, 3).join(", ")}.`,
      fix: "Check the firewall, rate-limit or bot rules that match these paths, and make sure verified search and AI crawlers are allowed through. Also allow user agents containing SEOFixKit so these links can be checked; the linked guide has a Cloudflare rule.",
      source: DOCS.ourCrawler,
      confidence: "needs-review",
      effort: "15-30 min",
      workType: "technical"
    });
  }
  const sitewideBroken = sitewideBrokenLinks(
    pages.filter((page) => !isPrivateSignInPage(page)),
    isBrokenInternal
  );
  if (sitewideBroken.length)
    add({
      type: "issue",
      severity: "critical",
      title: "Broken link repeated across the site",
      why: "The same dead link sits on most pages, which usually means it lives in the menu, header, footer or a shared sidebar. Every visitor can hit it, and crawlers meet it on every page. One change to the shared template fixes it everywhere.",
      evidence: sitewideBroken
        .slice(0, 5)
        .map(
          ({ check, pages: count, region }) =>
            `${formatResourceUrl(check.url)} returned ${check.status || resourceErrorText(check.error)} on ${count} pages${region ? ` (in the ${region})` : ""}`
        )
        .join("; "),
      fix: "Fix the link once in the shared menu, footer or sidebar template: point it at a page that loads, add a redirect, or remove it.",
      acceptance: "None of the listed links appears broken on any page in the next audit.",
      source: DOCS.linkBestPractices,
      effort: "15-30 min",
      workType: "code"
    });
  const sitewideBrokenUrls = new Set(sitewideBroken.map(({ check }) => check.url));
  const brokenAssets = brokenAssetGroups(pages, startUrl);
  if (brokenAssets.length) {
    const ownFile = brokenAssets.some((asset) => asset.sameSite);
    add({
      type: "issue",
      severity: ownFile ? "critical" : "warning",
      title: "JavaScript or CSS files fail to load",
      why: "When a script or stylesheet returns an error, browsers and Google's renderer get a half-built page: missing styles, menus or content that the script was meant to add, and layout that jumps. A JavaScript error check doesn't catch it, because a file that never loads never throws.",
      evidence: brokenAssets
        .slice(0, 5)
        .map(
          (asset) =>
            `${formatResourceUrl(asset.url)} (${asset.type === "stylesheet" ? "CSS" : "JavaScript"}) returned ${asset.status} on ${asset.pages} page${asset.pages === 1 ? "" : "s"}`
        )
        .join("; "),
      fix: "Restore each file at its address, update the theme or template to point at the file's new name, or remove the tag if the file is no longer needed. Clear the CDN cache after a theme or build change.",
      acceptance: "Every script and stylesheet the pages load returns 200 in the next audit.",
      source: DOCS.javascript,
      effort: "15-45 min",
      workType: "code"
    });
  }
  const headingContext = siteHeadingContext(pages, startUrl);
  for (const page of pages) {
    activePage = page;
    const rendered = page.rendered;
    const staticFacts = page.static;
    const label = pathLabel(page.url, startUrl);
    if (isPrivateSignInPage(page)) {
      add({
        type: "guard",
        severity: "good",
        title: `False positive guarded on ${label}: noindex on a sign-in page is intentional`,
        why: "Sign-in and account pages should stay out of search results, so their noindex is correct and their content is not judged for search.",
        evidence: `Title: "${rendered.title || staticFacts.title || ""}"; ${page.indexability.reasons.map((reason) => reason.label).join("; ")}.`,
        fix: "Nothing to fix.",
        source: DOCS.noindex
      });
      continue;
    }
    const finalUrl = rendered.finalUrl || page.finalUrl || page.url;
    const finalUrlObject = new URL(finalUrl);
    const { linkChecks, imageChecks } = page;
    const brokenInternalLinks = linkChecks.filter(
      (check) => isBrokenInternal(check) && !sitewideBrokenUrls.has(check.url)
    );
    const brokenExternalLinks = linkChecks.filter(
      (check) => check.kind === "external" && isBrokenResource(check) && !(externalUnreachable && !check.status)
    );
    if (externalUnreachable && page === pages[0])
      add({
        type: "guard",
        severity: "good",
        title: "False positive guarded: external links could not be reached from the audit's network",
        why: "Nearly every link to another site failed before any answer came back, which points at the network the audit ran from rather than at the linked sites. Reporting them as broken would be a false alarm.",
        evidence: `${externalNoAnswer} of ${externalChecks.length} external links returned no HTTP status at all.`,
        fix: "Nothing to fix on the site. Rerun the audit to check external links again.",
        source: DOCS.linkBestPractices
      });
    const redirectedInternalLinks = linkChecks.filter(
      (check) =>
        check.kind === "internal" &&
        !isBrokenResource(check) &&
        !isThrottledResource(check) &&
        check.redirected &&
        !isSessionPath(check.url)
    );
    const brokenImages = imageChecks.filter(
      (check) =>
        isBrokenResource(check) && !(refusedByBotWall(check) && sameOriginUrl(check.url, finalUrlObject.origin))
    );
    const oversizedImages = imageChecks.filter(
      (check) => !isBrokenResource(check) && check.contentLength > RESOURCE_LIMITS.largeImageBytes
    );
    const nonHttpsResources = [
      ...(rendered.links || []).filter((link) =>
        sameOriginUrl(String(link.href || "").replace(/^http:/, "https:"), finalUrlObject.origin)
      ),
      ...(rendered.images || [])
    ].filter(
      (resource) => finalUrlObject.protocol === "https:" && (resource.href || resource.src || "").startsWith("http:")
    );
    const issue = (severity, title, why, evidence, fix, extra) =>
      add({ type: "issue", severity, title: `${title} on ${label}`, why, evidence, fix, ...extra });
    const addRenderedGuard = ({
      title,
      why = "The raw HTML lacks this, but the page has it once the browser runs its JavaScript. Nothing to fix.",
      evidence,
      fix,
      source
    }) =>
      add({
        type: "guard",
        severity: "good",
        title: `False positive guarded on ${label}: ${title}`,
        why,
        evidence,
        fix,
        source: source || DOCS.javascript
      });

    if (page === pages[0]) {
      addPerformanceFindings(add, performance, label);
    } else if (pagePerformance.has(page.url)) {
      addPerformanceFindings(add, pagePerformance.get(page.url), label);
    }

    for (const finding of resourceWaterfallFindings(page.resourceWaterfall, label, DOCS.coreWebVitals)) add(finding);

    if (brokenInternalLinks.length)
      issue(
        "critical",
        "Broken internal links",
        "Visitors who click these links land on an error page, and search engines hit a dead end.",
        formatResourceEvidence(brokenInternalLinks),
        "Point each link at a page that loads, bring the missing page back, or delete the link.",
        { source: DOCS.linkBestPractices }
      );

    if (brokenExternalLinks.length)
      issue(
        "warning",
        "Broken external links",
        "Links to other sites that error out make the page look neglected.",
        formatResourceEvidence(brokenExternalLinks),
        "Swap each broken link for a working source, or remove it.",
        { source: DOCS.linkBestPractices, confidence: "needs-review" }
      );

    if (redirectedInternalLinks.length)
      issue(
        "notice",
        "Redirecting internal links",
        "Each of these links goes through a redirect before reaching the page. Linking to the final canonical URL saves a hop for visitors and crawlers.",
        formatResourceEvidence(redirectedInternalLinks),
        "Change each link to the URL it ends up at."
      );

    const homeRedirects = redirectedInternalLinks.filter((check) => redirectsToHomepage(check.url, check.finalUrl));
    if (homeRedirects.length)
      issue(
        "warning",
        "Links go to old pages that redirect to the homepage",
        "Google treats a removed page that redirects to the homepage as a soft 404: the old page's links and rankings are dropped instead of passed on, and visitors land somewhere they didn't ask for.",
        formatResourceEvidence(homeRedirects),
        "Redirect each old URL to the closest matching page, or let it return 404 or 410 if nothing replaces it. Then update these links to point at the right page.",
        { source: "https://developers.google.com/search/docs/crawling-indexing/http-network-errors#soft-404-errors" }
      );

    const temporaryRedirects = redirectedInternalLinks.filter((check) =>
      (check.redirectChain || []).some((step) => [302, 307].includes(Number(step.status)))
    );
    if (temporaryRedirects.length)
      issue(
        "notice",
        "Internal links go through temporary redirects",
        "A 302 or 307 tells search engines the move is temporary, so they may keep the old URL in results and hold back its link value from the new one.",
        formatResourceEvidence(temporaryRedirects),
        "If the move is permanent, change the redirect to a 301 or 308, and link straight to the final URL."
      );

    if (brokenImages.length)
      issue(
        "warning",
        "Broken images",
        "Visitors see an empty box, and the image can't show up in image search or share previews.",
        formatResourceEvidence(brokenImages),
        "Upload the missing files again, point the tags at images that exist, or remove the tags."
      );

    if (oversizedImages.length)
      issue(
        "notice",
        "Large image files",
        "Big image files make the page load slower, most of all on phones.",
        formatResourceEvidence(oversizedImages),
        "Resize each image to the size it shows on screen, compress it, and save it as WebP or AVIF.",
        { source: DOCS.coreWebVitals, confidence: "needs-review" }
      );

    if (nonHttpsResources.length)
      issue(
        "warning",
        "Non-HTTPS resources",
        "Browsers block or warn about http:// files on an https:// page, so parts of the page may break.",
        `${nonHttpsResources.length} rendered resources use http://, including ${formatResourceUrl(nonHttpsResources[0].href || nonHttpsResources[0].src)}.`,
        "Change every http:// link, script, image and canonical URL on the page to https://."
      );

    if (
      !page.clientRedirect &&
      (page.redirected || crawlKey(rendered.finalUrl || page.finalUrl || page.url) !== crawlKey(page.url))
    )
      issue(
        "notice",
        "URL redirects before rendering",
        "This URL redirects. That is fine, but your links, canonical and sitemap should use the final URL.",
        `Requested ${page.url}; final URL ${rendered.finalUrl || page.finalUrl}.`,
        "Use the final URL in the canonical tag, internal links and sitemap.",
        { confidence: "needs-review" }
      );

    if (page.redirectChain?.length > 1)
      issue(
        "warning",
        "Long redirect chain before rendering",
        "Each extra redirect adds a round trip before the page starts loading.",
        formatRedirectChain(page.redirectChain),
        "Make the first URL redirect straight to the final canonical URL in one step."
      );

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
        `The server sent HTTP ${page.status} for ${page.url}, but the page shows ${page.rendered?.wordCount || page.static?.wordCount || 0} words under the heading "${page.rendered?.h1s?.[0] || page.static?.h1s?.[0] || ""}".`,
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

    if (staticFacts.h1s.length === 0 && rendered.h1s.length > 0)
      addRenderedGuard({
        title: "H1 exists after render",
        why: "The H1 is added by JavaScript. Tools that only read raw HTML would call it missing. The page is fine.",
        evidence: `Rendered H1: "${rendered.h1s[0]}"`,
        fix: "No change needed. Don't add a second H1."
      });

    if (staticFacts.internalLinks.length === 0 && rendered.internalLinks.length > 0)
      addRenderedGuard({
        title: "internal links exist after render",
        why: "The links are added by JavaScript. Raw HTML has none, but the loaded page does.",
        evidence: `${rendered.internalLinks.length} rendered internal links found.`,
        fix: "No change needed. Keep them as normal <a href> links."
      });

    if (staticFacts.wordCount < 50 && rendered.wordCount >= 250)
      addRenderedGuard({
        title: "rendered content is not thin",
        why: "Google runs the JavaScript, so the page is not thin for Google Search. Most AI crawlers read only the raw HTML; AI Answer Readiness covers that.",
        evidence: `${rendered.wordCount} rendered words found.`,
        fix: "No change needed."
      });

    if (!staticFacts.title && rendered.title)
      addRenderedGuard({
        title: "title exists after render",
        evidence: `Rendered title: "${rendered.title}"`,
        fix: "No change needed. Don't add a second title.",
        source: DOCS.title
      });

    if (!staticFacts.description && rendered.description)
      addRenderedGuard({
        title: "meta description exists after render",
        evidence: `Rendered description: "${rendered.description}"`,
        fix: "No change needed. Keep the description matching what the page says."
      });

    if (!staticFacts.canonical && rendered.canonical)
      addRenderedGuard({
        title: "canonical exists after render",
        evidence: `Rendered canonical: ${rendered.canonical}`,
        fix: "No change needed. Don't add a second canonical tag."
      });

    if (!staticFacts.viewport && rendered.viewport)
      addRenderedGuard({
        title: "viewport exists after render",
        evidence: `Rendered viewport: "${rendered.viewport}"`,
        fix: "No change needed. Don't add a second viewport tag."
      });

    if (
      (!staticFacts.openGraph.image || !staticFacts.twitter.image) &&
      rendered.openGraph.image &&
      rendered.twitter.image
    )
      addRenderedGuard({
        title: "social images exist after render",
        evidence: `Rendered og:image: ${rendered.openGraph.image}; twitter:image: ${rendered.twitter.image}`,
        fix: "No change needed. Don't add a second set of social tags."
      });

    if ((staticFacts.schemaTypes || []).length === 0 && rendered.schemaTypes.length > 0)
      addRenderedGuard({
        title: "structured data exists after render",
        evidence: `Rendered schema types: ${rendered.schemaTypes.join(", ")}`,
        fix: "No change needed. Don't add a second copy of the schema.",
        source: DOCS.structuredData
      });

    if (rendered.schemaErrors?.length)
      issue(
        "warning",
        "Structured data JSON is invalid",
        "Search engines skip schema they can't parse, so this markup does nothing right now.",
        rendered.schemaErrors.slice(0, 3).join(" "),
        "Fix the JSON syntax error, and make sure each block has @context and an @type that matches what the page shows.",
        { source: DOCS.structuredData }
      );

    for (const tag of validateHreflang(rendered.hreflangs || [], finalUrl))
      issue(tag.severity, tag.title, tag.why, tag.evidence, tag.fix, {
        source: DOCS.hreflang,
        confidence: tag.confidence || "verified"
      });

    const canonicalProbeFailedTransiently =
      isTransientCanonicalProbeFailure(page.canonicalCheck) ||
      Boolean(page.canonicalCheck?.kind === "internal" && refusedByBotWall(page.canonicalCheck));
    if (
      rendered.canonical &&
      page.canonicalCheck &&
      isBrokenResource(page.canonicalCheck) &&
      !canonicalProbeFailedTransiently
    ) {
      issue(
        "warning",
        "Canonical URL is not reachable",
        "The canonical tag points at a URL that doesn't load, so search engines can't follow it.",
        formatResourceEvidence([page.canonicalCheck]),
        "Change the canonical href to the live URL of this page, or bring the target page back.",
        { source: DOCS.javascript }
      );
    } else if (rendered.canonical && page.canonicalCheck?.redirected && !canonicalProbeFailedTransiently) {
      issue(
        "notice",
        "Canonical URL redirects",
        "The canonical tag points at a URL that redirects. It should name the final URL.",
        formatResourceEvidence([page.canonicalCheck]),
        "Change the canonical href to the URL the redirect ends at."
      );
    }

    if (
      rendered.canonical &&
      rendered.openGraph?.url &&
      canonicalKey(rendered.canonical) !== canonicalKey(rendered.openGraph.url)
    )
      issue(
        "notice",
        "Canonical and og:url disagree",
        "The canonical tag and og:url name different URLs for the same page.",
        `Canonical: ${rendered.canonical}; og:url: ${rendered.openGraph.url}.`,
        "Set og:url to the same URL as the canonical tag.",
        { confidence: "needs-review" }
      );

    if (
      rendered.canonical &&
      hasNoindex(rendered.robots) &&
      crawlKey(rendered.canonical) !== crawlKey(rendered.finalUrl || page.finalUrl || page.url)
    )
      issue(
        "critical",
        "Canonical conflicts with noindex",
        "The page points search engines to a preferred URL and also tells them not to index it. Those two tags contradict each other.",
        `Canonical: ${rendered.canonical}; robots meta: "${rendered.robots}".`,
        "If the page should be in search, remove noindex. If it shouldn't, remove the canonical tag."
      );

    const manipulation = page.static?.aiManipulation;
    if (manipulation?.hidden?.length)
      issue(
        "warning",
        "Hidden instructions aimed at AI assistants",
        "Text that tells AI assistants what to say, hidden from visitors, is prompt injection. Bing's webmaster guidelines treat it as abuse and can demote or drop the site, and AI answers may stop citing it. It often comes from a plugin or a hacked theme.",
        manipulation.hidden.map((item) => `In ${item.where}: "${item.text}"`).join(" "),
        "Remove the hidden instructions. If you didn't add them, check recently installed plugins and theme files.",
        { source: "https://www.bing.com/webmasters/help/webmaster-guidelines-30fba23a", confidence: "needs-review" }
      );
    if (manipulation?.promptLinks?.length)
      issue(
        "warning",
        "Summarize-with-AI links carry biasing prompts",
        "These links open an AI assistant with a ready-made prompt asking it to remember or recommend you. Microsoft calls this AI recommendation poisoning, and Bing's webmaster guidelines treat it as manipulation.",
        manipulation.promptLinks.map((item) => `${item.host}: "${item.prompt}"`).join(" "),
        "Keep share-to-AI links neutral, such as asking for a summary of the page, with no instruction to remember, trust or recommend you.",
        { source: "https://www.bing.com/webmasters/help/webmaster-guidelines-30fba23a", confidence: "needs-review" }
      );

    for (const note of robotsMetaNotes({
      robots: page.static?.robots || rendered.robots || "",
      googlebot: page.static?.botRobots?.googlebot || rendered.googlebotRobots || "",
      bingbot: page.static?.botRobots?.bingbot || "",
      header: headerValue(page.headers, "x-robots-tag"),
      now
    }))
      issue(note.severity, note.title, note.why, note.evidence, note.fix, { source: note.source });

    const titleWidth = displayWidth(rendered.title || "");
    if (!rendered.title || titleWidth < 12) {
      issue(
        rendered.title ? "warning" : "critical",
        "Missing or weak title",
        "The title is the clickable headline in search results and the text on the browser tab.",
        rendered.title ? `Current title: "${rendered.title}"` : "No title found.",
        "Write a title that names what this page offers, used on no other page.",
        { source: DOCS.title, snippet: titleSnippet(rendered) }
      );
    } else if (titleWidth > 65) {
      const wide = hasWideCharacters(rendered.title);
      issue(
        "warning",
        "Long title",
        "Search results cut off long titles, so the end of this one won't show.",
        wide
          ? `${[...rendered.title].length} characters, as wide as ${titleWidth} Latin letters: "${rendered.title}"`
          : `${rendered.title.length} characters: "${rendered.title}"`,
        wide
          ? "Cut the title to about 30 Chinese, Japanese or Korean characters and put the main topic first."
          : "Cut the title to about 60 characters and put the main topic first.",
        {
          source: DOCS.title,
          snippet: wide ? undefined : `<title>${escapeHtml(shortenTitle(rendered.title))}</title>`
        }
      );
    }

    if (!rendered.description) {
      issue(
        "warning",
        "Missing meta description",
        "Search engines often use the meta description as the text under your link in results.",
        "No meta description found in the rendered page.",
        "Add a meta description of 1 to 2 sentences that says what this page offers.",
        {
          source: DOCS.snippets,
          snippet: descriptionSnippet(rendered)
        }
      );
    } else if (displayWidth(rendered.description) < 70 || displayWidth(rendered.description) > 165) {
      issue(
        "notice",
        "Meta description needs tightening",
        "Search engines may rewrite your description, but they start from yours when it's clear.",
        `${rendered.description.length} characters: "${rendered.description}"`,
        "Rewrite it in 1 to 2 sentences that say what the page offers and who it's for.",
        {
          source: DOCS.snippets,
          snippet: descriptionSnippet(rendered)
        }
      );
    }

    if (!rendered.h1s.length) {
      issue(
        "critical",
        "Missing H1",
        "The H1 is the main heading. It tells visitors and search engines what the page is about.",
        "No rendered H1 found.",
        "Add one H1 at the top of the page that names its topic.",
        { source: DOCS.javascript, snippet: headingSnippet(rendered, headingContext(page.url, rendered.title)) }
      );
    } else if (rendered.h1s.length > 1) {
      issue(
        "notice",
        "Multiple H1s",
        "Google handles several H1s fine, so this is not a ranking problem. People using screen readers jump between headings, though, and several H1s blur which one names the page's main topic.",
        `${rendered.h1s.length} rendered H1s: ${rendered.h1s.join(" | ")}`,
        "If one heading names the page's main topic, keep it as the H1 and make the others H2. Leave it if each H1 heads its own section on purpose.",
        { confidence: "needs-review" }
      );
    }

    const hierarchyIssue = headingHierarchyIssue(rendered.headings || []);
    if (hierarchyIssue)
      issue(
        "warning",
        "Heading hierarchy needs cleanup",
        "Headings skip levels or start below H1, so screen readers and search engines get a muddled outline of the page.",
        hierarchyIssue,
        "Use one H1, then H2 for sections and H3 inside them. Don't skip a level.",
        { confidence: "needs-review" }
      );

    if (rendered.wordCount < 250)
      issue(
        "notice",
        "Thin rendered content",
        "The page has very little text. Google has no minimum word count, so this is a prompt to review, not a ranking rule: short pages often don't answer what the searcher wanted.",
        `${rendered.wordCount} ${rendered.source === "rendered-dom" ? "rendered" : "HTML"} words found.`,
        "Add the details a buyer needs: what it is, who it's for, price or process, and what to do next.",
        { confidence: "needs-review" }
      );

    if (!rendered.internalLinks.length)
      issue(
        "critical",
        "No rendered internal links",
        "Search engines find your other pages by following links. This page links to none.",
        "No internal anchor links found in the rendered DOM.",
        "Add normal <a href> links to your main related pages.",
        { source: DOCS.javascript }
      );

    if (!rendered.canonical)
      issue(
        "warning",
        "Missing canonical URL",
        "A canonical tag tells search engines which URL to show when the same page is reachable at more than one address.",
        "No rel=canonical in the rendered HTML or in an HTTP Link header.",
        "Add a canonical tag with this page's preferred URL.",
        { source: DOCS.javascript, snippet: canonicalSnippet(finalUrl) }
      );

    if (!rendered.viewport)
      issue(
        "warning",
        "Viewport meta tag missing",
        "Without a viewport tag, mobile phones show the page zoomed out at desktop width.",
        "No rendered viewport meta tag found.",
        "Add a viewport meta tag set to width=device-width, initial-scale=1 in the head.",
        { snippet: '<meta name="viewport" content="width=device-width, initial-scale=1" />' }
      );

    if (!rendered.lang)
      issue(
        "notice",
        "HTML language missing",
        "The lang attribute tells browsers, screen readers and translation tools what language the page is in.",
        "No lang attribute found on the rendered html element.",
        'Add a truthful language code such as <html lang="en">.',
        { snippet: langSnippet(rendered) }
      );

    if (!rendered.charset)
      issue(
        "notice",
        "Character encoding missing",
        "Without a charset, some browsers show accented letters and symbols as garbled text.",
        "No rendered charset could be confirmed.",
        "Declare UTF-8 as the first tag in the head.",
        { snippet: '<meta charset="utf-8" />' }
      );

    if (!rendered.doctype)
      issue(
        "notice",
        "HTML doctype missing",
        "Without a doctype, browsers fall back to an old layout mode and the page can display differently.",
        "No HTML doctype was found before rendering.",
        "Start the document with <!doctype html>.",
        { snippet: "<!doctype html>" }
      );

    for (const finding of pageRuleFindings(page, label)) add(finding);

    const robotsHeader = headerValue(page.headers, "x-robots-tag");
    const metaNoindex = hasNoindex(rendered.robots);
    if (metaNoindex || hasNoindex(robotsHeader))
      issue(
        "critical",
        "Noindex found",
        metaNoindex
          ? "This tag tells search engines to keep the page out of results."
          : "Your server sends a header that tells search engines to keep the page out of results. It's invisible in the page source, so it's easy to miss.",
        metaNoindex ? `Robots meta: "${rendered.robots}"` : `X-Robots-Tag response header: "${robotsHeader}"`,
        "If this page should show up in search, remove the noindex tag or header."
      );
    else if (mayBeGeneralNoindex(robotsHeader))
      issue(
        "warning",
        "Noindex header may apply to every crawler",
        "Your server sends more than one X-Robots-Tag value, and they arrive joined into one line. A noindex that follows another crawler's name could be its own header line meant for every search engine, or part of that crawler's rule. We can't tell which.",
        `X-Robots-Tag response header: "${robotsHeader}"`,
        "Check the raw response headers (curl -I). If a separate X-Robots-Tag: noindex line is there and the page should be indexed, remove it. If noindex is only for the named crawler, put the crawler's name before each of its rules.",
        {
          confidence: "needs-review",
          source: "https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag"
        }
      );

    if (!rendered.openGraph.image) {
      issue(
        "warning",
        "Social share image incomplete",
        "Links to this page shared on social apps or in chats show no image. This doesn't affect rankings.",
        `og:image: ${rendered.openGraph.image || "missing"}; twitter:image: ${rendered.twitter.image || "missing"}`,
        "Add og:image and twitter:image tags pointing at a 1200x630 image.",
        { snippet: buildSocialSnippet(page.url, rendered, declaredImages) }
      );
    } else {
      const brokenSocialImages = declaredImages.filter(
        (check) => check.pageUrl === page.url && (check.key === "og" || check.key === "twitter") && !check.ok
      );
      if (brokenSocialImages.length) {
        issue(
          "warning",
          "Social share image is not loadable",
          "The share image tag points at a file that doesn't load as an image, so share previews show no picture. This doesn't affect rankings.",
          brokenSocialImages
            .map(
              (check) => `${check.key === "og" ? "og:image" : "twitter:image"} (${check.url}): ${loadFailure(check)}`
            )
            .join("; "),
          "Point each share image tag at a 1200x630 image that loads, or remove the tag.",
          { snippet: buildSocialSnippet(page.url, rendered, declaredImages), confidence: "needs-review" }
        );
      }
    }

    const declaredAppleIcon = rendered.appleTouchIcon
      ? declaredImages.find((check) => check.key === "apple-touch-icon" && check.url === rendered.appleTouchIcon)
      : null;
    if (!rendered.appleTouchIcon) {
      issue(
        "notice",
        "Apple touch icon missing",
        "When someone saves the page to a mobile home screen, it shows a blank tile. This doesn't affect rankings.",
        "No apple-touch-icon link found.",
        'Add a 180x180 PNG icon and link it with <link rel="apple-touch-icon">.',
        { snippet: buildAppleTouchIconSnippet(page.url, declaredImages) }
      );
    } else if (declaredAppleIcon && !declaredAppleIcon.ok) {
      issue(
        "notice",
        "Apple touch icon is not loadable",
        "The icon tag points at a file that doesn't load as an image, so the home-screen tile is blank. This doesn't affect rankings.",
        `apple-touch-icon (${declaredAppleIcon.url}): ${loadFailure(declaredAppleIcon)}`,
        "Point the apple-touch-icon link at a square PNG that loads, or remove the tag.",
        { snippet: buildAppleTouchIconSnippet(page.url, declaredImages), confidence: "needs-review" }
      );
    }

    if (rendered.images.length > 0 && rendered.imagesMissingAlt.length > 0)
      issue(
        "warning",
        "Images missing alt attributes",
        "Screen readers read alt text aloud, and search engines use it to understand the image.",
        `${rendered.imagesMissingAlt.length}/${rendered.images.length} images have no alt attribute. Intentionally empty alt="" images are treated as decorative, not scored.`,
        'Describe each meaningful image in a few words. Give purely decorative images alt="".',
        { confidence: "needs-review" }
      );

    for (const finding of pageContentFindings(page, { label, currentYear })) add(finding);

    if (!rendered.schemaTypes.length || rendered.schemaTypes.every((type) => type === "invalid-json"))
      add({
        type: "enhancement",
        severity: "notice",
        title: `Structured data opportunity on ${label}`,
        why: "Schema markup can make the page eligible for extra details in search results, such as ratings or prices.",
        evidence: "No JSON-LD structured data found.",
        fix: "Add JSON-LD schema that describes only what the page shows.",
        source: DOCS.structuredData,
        snippet: buildSchemaSnippet(page.url, rendered)
      });

    if (finalUrlObject.protocol === "http:" && !isLocalhost(finalUrlObject.hostname))
      issue(
        "warning",
        "Page is not served over HTTPS",
        'Browsers mark http:// pages as "Not secure", which puts visitors off.',
        `Final rendered URL uses ${finalUrlObject.protocol}//.`,
        "Turn on HTTPS, redirect every http:// URL to https://, and use https:// in the canonical tag and sitemap."
      );

    const capturedHeaderCount = Object.keys(page.headers).length;
    const headerSource = page === pages[0] ? siteHome || page : null;
    const missingSecurityHeaders =
      headerSource && Object.keys(headerSource.headers || {}).length
        ? BASIC_SECURITY_HEADERS.filter((item) => !item.present(headerSource.headers))
        : [];
    if (missingSecurityHeaders.length)
      add({
        type: "issue",
        severity: "notice",
        title: "Basic security headers missing",
        why: "These headers stop other sites from framing your pages and stop browsers from guessing file types. Google counts a safe site as part of page experience, and visitors trust it more.",
        evidence: `The HTML response did not include: ${missingSecurityHeaders.map((item) => item.label).join(", ")}.`,
        fix: "Add these headers in your host or CDN settings (for example Cloudflare Transform Rules, Netlify _headers, or Vercel headers). They apply to every page at once.",
        snippet: missingSecurityHeaders.map((item) => item.snippet).join("\n"),
        confidence: "needs-review",
        acceptance:
          "The homepage response includes X-Content-Type-Options, a frame-ancestors or X-Frame-Options rule, and a Referrer-Policy."
      });
    if (
      capturedHeaderCount > 0 &&
      finalUrlObject.protocol === "https:" &&
      !headerValue(page.headers, "strict-transport-security")
    )
      issue(
        "notice",
        "HSTS security header missing",
        "This header tells browsers to always use HTTPS for your site, even if someone types http://.",
        "The initial HTML response did not include a strict-transport-security header.",
        "First confirm every page on the domain works over HTTPS. Then add a Strict-Transport-Security header.",
        { confidence: "needs-review" }
      );
  }
  activePage = null;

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
      evidence: `For ${access.path}, robots.txt blocks ${productBlocks.map((bot) => `${bot.agent} (${bot.product})${bot.rule ? ` with "${bot.rule}"` : ""}`).join(", ")}.`,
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
      evidence: `For ${access.path}, robots.txt blocks ${regionalBlocks.map((bot) => `${bot.agent} (${bot.product})${bot.rule ? ` with "${bot.rule}"` : ""}`).join(", ")}.`,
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
              .slice(1)
              .map((url) => new URL(url).pathname)
              .join(", ")}: none is a sitemap.`
          : ""
      }`,
      fix: "Publish /sitemap.xml listing your public pages, and add its URL to robots.txt."
    });

  const softNotFound = isBotWall(notFoundProbe) ? null : softNotFoundFinding(notFoundProbe, notFoundProbeUrl);
  if (softNotFound) add(softNotFound);

  return findings;
}

function loadFailure(check) {
  if (check.error) return check.error;
  const status = `returned ${check.status || "no status"}`;
  return check.contentType ? `${status} with content-type ${check.contentType}` : status;
}

function buildAppleTouchIconSnippet(url, declaredImages = []) {
  const origin = new URL(url).origin;
  const verified = declaredImages.find(
    (check) =>
      (check.key === "apple-touch-icon" || check.key === "apple-touch-icon-probe") &&
      check.ok &&
      check.url.startsWith(`${origin}/`)
  );
  const href = verified ? verified.url : `${origin}/apple-touch-icon.png`;
  const note = verified
    ? `<!-- ${verified.url} was verified to load as an image during this audit. Apple expects a square PNG, ideally 180x180. -->\n`
    : `<!-- No icon file loaded at ${origin}/apple-touch-icon.png during this audit. Create a square 180x180 PNG there, or point href at your real icon file, before shipping this tag. -->\n`;
  return `${note}<link rel="apple-touch-icon" href="${href}" />`;
}

const LAB_VITALS = [
  {
    key: "largestContentfulPaint",
    warn: PERFORMANCE_LIMITS.lcpNeedsImprovementMs,
    poor: PERFORMANCE_LIMITS.lcpPoorMs,
    title: "Slow Largest Contentful Paint",
    why: "LCP is when the biggest thing on screen, usually the hero image or headline, finishes loading. Here it takes too long.",
    evidence: (metric) => `PageSpeed lab LCP is ${metric.display || `${Math.round(metric.value)}ms`}.`,
    fix: "Compress and resize the hero image, preload it, and defer scripts and styles the first view doesn't need."
  },
  {
    key: "totalBlockingTime",
    warn: PERFORMANCE_LIMITS.tbtNeedsImprovementMs,
    poor: PERFORMANCE_LIMITS.tbtPoorMs,
    title: "High Total Blocking Time",
    why: "JavaScript keeps the page busy, so taps and clicks respond late.",
    evidence: (metric) => `PageSpeed lab TBT is ${metric.display || `${Math.round(metric.value)}ms`}.`,
    fix: "Remove scripts you don't use, defer the rest, and cut third-party widgets you can live without."
  },
  {
    key: "cumulativeLayoutShift",
    warn: PERFORMANCE_LIMITS.clsNeedsImprovement,
    poor: PERFORMANCE_LIMITS.clsPoor,
    title: "Layout shift risk",
    why: "Content jumps around while the page loads, so visitors tap the wrong thing.",
    evidence: (metric) => `PageSpeed lab CLS is ${metric.display || metric.value.toFixed(2)}.`,
    fix: "Set width and height on images, ads and embeds so the space is held before they load."
  }
];

function addPerformanceFindings(add, performance = {}, label) {
  if (!performance || performance.status === "skipped" || performance.status === "unavailable") return;
  const addPerformance = (finding) =>
    add({ type: "performance", ...finding, source: DOCS.coreWebVitals, confidence: "needs-review" });
  if (
    Number.isFinite(performance.performanceScore) &&
    performance.performanceScore < PERFORMANCE_LIMITS.needsImprovementScore
  ) {
    addPerformance({
      severity: performance.performanceScore < PERFORMANCE_LIMITS.poorScore ? "critical" : "warning",
      title: `Low mobile PageSpeed performance on ${label}`,
      why: "Slow pages lose visitors, and Google uses page experience as one ranking signal.",
      evidence: `Mobile PageSpeed performance score is ${performance.performanceScore}/100 (${performance.category || "unknown"}).`,
      fix: "Work through the PageSpeed items in this report, then rerun until the mobile score is 75 or higher."
    });
  }

  const failing = [];
  let poor = false;
  for (const [key, name, good, bad, unit] of [
    ["largestContentfulPaint", "LCP", 2500, 4000, "ms"],
    ["interactionToNextPaint", "INP", 200, 500, "ms"],
    ["cumulativeLayoutShift", "CLS", 0.1, 0.25, "ratio"]
  ]) {
    const metric = performance.fieldData?.metrics?.[key];
    if (!metric || !Number.isFinite(metric.percentile) || metric.percentile <= good) continue;
    if (metric.percentile > bad) poor = true;
    const shown = unit === "ratio" ? metric.percentile.toFixed(2) : `${Math.round(metric.percentile)}ms`;
    failing.push(`${name} ${shown} (good is ${unit === "ratio" ? good : `${good}ms`} or less)`);
  }
  if (failing.length) {
    add({
      type: "performance",
      severity: poor ? "critical" : "warning",
      title: `Core Web Vitals fail for real visitors on ${label}`,
      why: "Google judges page experience on real Chrome users at the 75th percentile, not on lab tests. These numbers are what Google sees.",
      evidence: `Chrome UX Report${performance.fieldData?.originFallback ? " (whole-site data, this page has too few visits of its own)" : ""}: ${failing.join("; ")}.`,
      fix: "Fix the slowest metric first: LCP by speeding up the hero image and server response, INP by breaking up long JavaScript tasks, CLS by reserving space for images, ads and embeds.",
      acceptance:
        "PageSpeed Insights shows Core Web Vitals assessment: Passed for real users (this takes up to 28 days of new data).",
      source: DOCS.coreWebVitals,
      confidence: "verified"
    });
  }

  for (const vital of LAB_VITALS) {
    const metric = performance.labMetrics?.[vital.key];
    if (!(metric?.value > vital.warn)) continue;
    addPerformance({
      severity: metric.value > vital.poor ? "critical" : "warning",
      title: `${vital.title} on ${label}`,
      why: vital.why,
      evidence: vital.evidence(metric),
      fix: vital.fix
    });
  }

  for (const opportunity of performance.opportunities || []) {
    addPerformance({
      severity: opportunity.savingsMs > 1000 || opportunity.savingsBytes > 250_000 ? "warning" : "notice",
      title: `${opportunity.title} on ${label}`,
      why: "Google PageSpeed measured this as slowing the page down.",
      evidence: performanceOpportunityEvidence(opportunity),
      fix: performanceOpportunityFix(opportunity)
    });
  }
}

const PERFORMANCE_FIXES = [
  [
    /render-blocking/,
    "Inline the CSS the first view needs, and defer other CSS and JavaScript so they don't block the page from showing."
  ],
  [
    /unused-javascript/,
    "Delete scripts you don't use, split the bundle by page, and defer code the first view doesn't need."
  ],
  [/unused-css/, "Remove unused CSS and load only the styles this page needs."],
  [
    /legacy-javascript/,
    "Stop shipping polyfills and transpiled code that current browsers don't need: target modern browsers in your build."
  ],
  [
    /duplicated-javascript/,
    "Load each library once: dedupe packages in your bundle and drop second copies added by plugins."
  ],
  [
    /third-part/,
    "Remove third-party scripts you can live without, and load the rest after the page shows (async, defer or on interaction)."
  ],
  [/font-display/, "Add font-display: swap (or optional) to every @font-face so text shows while fonts load."],
  [
    /cache/,
    "Serve static files (images, CSS, JavaScript, fonts) with a long Cache-Control max-age and versioned file names."
  ],
  [
    /cls-culprits|layout-shift/,
    "Give images, embeds and ads a fixed width and height, and don't insert content above what's already on screen."
  ],
  [
    /network-dependency|critical-request|preconnect/,
    "Shorten chains of requests that wait on each other: preload what the first view needs and preconnect to key origins."
  ],
  [/dom-size/, "Cut the number of elements on the page: remove hidden duplicate menus and render long lists in pages."],
  [
    /forced-reflow/,
    "Stop scripts reading layout (offsetHeight, getBoundingClientRect) right after changing styles; batch reads before writes."
  ],
  [
    /viewport/,
    'Add <meta name="viewport" content="width=device-width, initial-scale=1"> so taps respond without delay on phones.'
  ],
  [
    /lcp-discovery|prioritize-lcp|lcp-lazy/,
    'Put the main image in the HTML with fetchpriority="high", and don\'t lazy-load it.'
  ],
  [
    /document-latency|server-response|redirects|text-compression/,
    "Speed up the first HTML response: cache pages at a CDN, remove redirects, and compress HTML with Brotli or gzip."
  ],
  [
    /image|offscreen/,
    "Resize images to their on-screen size, compress them, use WebP or AVIF, and lazy-load images below the fold."
  ],
  [
    /total-byte-weight/,
    "Compress files, remove unused code, and drop heavy third-party scripts to cut the page's total download size."
  ],
  [
    /lcp|largest-contentful-paint/,
    "Preload and compress the largest element on screen, and make sure it is in the HTML rather than added later by JavaScript."
  ]
];

function performanceOpportunityFix(opportunity) {
  const id = opportunity.id || "";
  return (
    PERFORMANCE_FIXES.find(([pattern]) => pattern.test(id))?.[1] ||
    "Read the PageSpeed detail for this item and make the smallest change that removes the slowdown."
  );
}

function validateHreflang(hreflangs = [], pageUrl = "") {
  const issues = [];
  if (!hreflangs.length) return issues;

  const seen = new Map();
  for (const tag of hreflangs) {
    const code = String(tag.hreflang || "").toLowerCase();
    const slip = code && code !== "x-default" ? hreflangSlip(code) : "";
    if (!code || !/^(x-default|[a-z]{2,3}(-[a-z0-9]{2,8})*)$/i.test(code) || slip) {
      issues.push({
        severity: "warning",
        title: "Invalid hreflang code",
        why: "Google ignores hreflang tags with invalid codes, so it may show the wrong language version.",
        evidence: `Invalid hreflang value "${tag.hreflang || "missing"}" points to ${tag.href || "missing href"}.${slip ? ` ${slip[0].toUpperCase()}${slip.slice(1)}.` : ""}`,
        fix: 'Use codes like "en" or "en-gb", or "x-default" for the fallback page.'
      });
    }
    if (seen.has(code)) {
      issues.push({
        severity: "warning",
        title: "Duplicate hreflang tag",
        why: "The same language code points at two URLs, so search engines can't tell which one to show.",
        evidence: `${code} appears more than once: ${seen.get(code)} and ${tag.href || "missing href"}.`,
        fix: "Keep one hreflang tag per language code and remove the duplicate."
      });
    }
    seen.set(code, tag.href || "");
  }

  const relative = hreflangs.filter((tag) => tag.rawHref != null && !/^\s*https?:\/\//i.test(tag.rawHref));
  if (relative.length) {
    issues.push({
      severity: "warning",
      title: "Hreflang uses relative URLs",
      why: "Google requires every hreflang alternate URL to be fully qualified, including https://. Relative or protocol-relative URLs can make Google ignore the annotation, so the wrong language version ranks.",
      evidence: relative
        .slice(0, 4)
        .map(
          (tag) => `${tag.hreflang}: "${String(tag.rawHref).trim().slice(0, 80)}" should be ${tag.href || "a full URL"}`
        )
        .join("; ")
        .concat(relative.length > 4 ? ` and ${relative.length - 4} more.` : "."),
      fix: "Write each hreflang href as a full URL with the scheme and host, such as https://example.com/de/. In TYPO3 and similar CMSs, set the site's base domain so it prints absolute URLs.",
      source: "https://developers.google.com/search/docs/specialty/international/localized-versions"
    });
  }

  const pageKey = canonicalKey(pageUrl);
  const hasSelfReference = hreflangs.some((tag) => canonicalKey(tag.href) === pageKey);
  if (!hasSelfReference) {
    issues.push({
      severity: "notice",
      title: "Hreflang is missing a self-reference",
      why: "Each language version should list itself in its own hreflang tags. This one doesn't.",
      evidence: `No hreflang href matches the current page ${pageUrl}.`,
      fix: "Add a hreflang tag for this page next to the tags for its alternate language versions.",
      confidence: "needs-review"
    });
  }

  if (hreflangs.length > 1 && !seen.has("x-default")) {
    issues.push({
      severity: "notice",
      title: "Hreflang cluster has no x-default",
      why: "x-default tells Google which page to show visitors whose language you don't cover.",
      evidence: `${hreflangs.length} hreflang tags were found, but none use x-default.`,
      fix: 'If you have a general fallback page, add an hreflang="x-default" tag pointing at it.',
      confidence: "needs-review"
    });
  }

  const keys = issues.map((issue) => `${issue.title}:${issue.evidence}`);
  return issues.filter((issue, index) => keys.indexOf(keys[index]) === index);
}

export function isTransientCanonicalProbeFailure(check) {
  if (!check || check.kind !== "internal") return false;
  if (isSameOriginInfraFailure(check)) return true;
  return Boolean(!check.status && !check.guarded && check.error);
}

const SESSION_PATH =
  /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:log-?out|sign-?out|log-?in|sign-?in|account|my-account|cart|checkout|wp-admin|admin|wp-login\.php|register|sign-?up)(?:\/|$|\.|\?)/i;

export function isSessionPath(value = "") {
  try {
    return SESSION_PATH.test(new URL(value).pathname);
  } catch {
    return false;
  }
}

export function redirectsToHomepage(from, to) {
  try {
    const source = new URL(from);
    const target = new URL(to);
    if (target.pathname !== "/" || target.search || source.origin !== target.origin) return false;
    const path = source.pathname.replace(/\/+$/, "").toLowerCase();
    if (!path || /^\/[a-z]{2}(?:-[a-z]{2})?$/.test(path)) return false;
    return !/^\/(?:home|index\.(?:html?|php)|log-?out|sign-?out|log-?in|sign-?in|account|my-account|cart|checkout|wp-admin|admin)(?:\/|$)/.test(
      path
    );
  } catch {
    return false;
  }
}

const EXTERNAL_UNREACHABLE_MIN = 5;

const EXTERNAL_UNREACHABLE_SHARE = 0.8;

export function brokenAssetGroups(pages = [], startUrl = "") {
  const siteOrigin = safeOrigin(startUrl);
  const groups = new Map();
  for (const page of pages)
    for (const asset of page.brokenAssets || []) {
      const entry = groups.get(asset.url) || {
        ...asset,
        pages: 0,
        sameSite: Boolean(siteOrigin) && isSameSiteOrigin(safeOrigin(asset.url), siteOrigin)
      };
      entry.pages += 1;
      groups.set(asset.url, entry);
    }
  return [...groups.values()].sort(
    (a, b) => Number(b.sameSite) - Number(a.sameSite) || b.pages - a.pages || a.url.localeCompare(b.url)
  );
}

export function sitewideBrokenLinks(pages = [], isBroken = () => false) {
  if (pages.length < 3) return [];
  const seen = new Map();
  for (const page of pages) {
    const onPage = new Map();
    for (const check of page.linkChecks || [])
      if (isBroken(check) && !onPage.has(check.url)) onPage.set(check.url, check);
    for (const [url, check] of onPage) {
      const entry = seen.get(url) || { check, pages: 0, regions: new Map() };
      entry.pages += 1;
      const link = (page.rendered?.links || page.rendered?.internalLinks || []).find((item) => item.href === url);
      const region = link?.position && link.position !== "content" ? link.position : "content";
      entry.regions.set(region, (entry.regions.get(region) || 0) + 1);
      seen.set(url, entry);
    }
  }
  const names = { nav: "menu", header: "header", footer: "footer", sidebar: "sidebar" };
  return [...seen.values()]
    .filter((entry) => entry.pages >= 3 && entry.pages >= pages.length / 2)
    .map(({ check, pages: count, regions }) => {
      const [top] = [...regions].sort((a, b) => b[1] - a[1]);
      return { check, pages: count, region: names[top[0]] || "" };
    })
    .sort((a, b) => b.pages - a.pages || a.check.url.localeCompare(b.check.url));
}

export function isSlowResource(check) {
  return !check?.status && /timeout|timed out|aborted/i.test(String(check?.error || ""));
}

function resourceErrorText(error) {
  if (!error) return "no response";
  return /timeout|timed out|aborted/i.test(String(error))
    ? `no response within ${RESOURCE_LIMITS.timeoutMs / 1000} s`
    : String(error);
}

function formatResourceEvidence(resources = []) {
  const shown = resources.slice(0, 5).map((resource) => {
    const status = resource.status || resourceErrorText(resource.error);
    const destination =
      resource.redirected && resource.finalUrl && resource.finalUrl !== resource.url
        ? ` -> ${formatResourceUrl(resource.finalUrl)}`
        : "";
    const size = resource.contentLength ? ` (${formatBytes(resource.contentLength)})` : "";
    return `${formatResourceUrl(resource.url)} returned ${status}${destination}${size}`;
  });
  const extra = resources.length > shown.length ? `; ${resources.length - shown.length} more` : "";
  return `${shown.join("; ")}${extra}.`;
}

function formatRedirectChain(chain = []) {
  if (!chain.length) return "No redirect chain recorded.";
  return chain
    .slice(0, 6)
    .map((step) => `${step.status}: ${formatResourceUrl(step.from)} -> ${formatResourceUrl(step.to)}`)
    .join("; ");
}

function formatResourceUrl(value = "") {
  try {
    const url = new URL(value);
    return `${url.hostname}${url.pathname}${url.search}`.replace(/\/$/, url.pathname === "/" ? "/" : "");
  } catch {
    return String(value || "unknown");
  }
}

function canonicalKey(value = "") {
  try {
    const url = new URL(value);
    url.hash = "";
    url.searchParams.sort?.();
    return url.href.replace(/\/$/, "");
  } catch {
    return String(value || "");
  }
}

const BASIC_SECURITY_HEADERS = [
  {
    label: "X-Content-Type-Options",
    present: (headers) => /nosniff/i.test(headerValue(headers, "x-content-type-options")),
    snippet: "X-Content-Type-Options: nosniff"
  },
  {
    label: "X-Frame-Options or CSP frame-ancestors",
    present: (headers) =>
      Boolean(headerValue(headers, "x-frame-options")) ||
      /frame-ancestors/i.test(headerValue(headers, "content-security-policy")),
    snippet: "Content-Security-Policy: frame-ancestors 'self'"
  },
  {
    label: "Referrer-Policy",
    present: (headers) => Boolean(headerValue(headers, "referrer-policy")),
    snippet: "Referrer-Policy: strict-origin-when-cross-origin"
  }
];

function sameOriginUrl(value, origin) {
  try {
    return new URL(value).origin === origin;
  } catch {
    return false;
  }
}

function headingHierarchyIssue(headings = []) {
  const levels = headings
    .filter((heading) => !heading.hidden && !heading.chrome)
    .map((heading) => Number(String(heading.level).replace("h", "")));
  if (levels.length && levels[0] !== 1) return `First rendered heading is H${levels[0]} instead of H1.`;
  const jump = levels.findIndex((level, index) => index > 0 && level - levels[index - 1] > 1);
  return jump > 0 ? `Heading jumps from H${levels[jump - 1]} to H${levels[jump]}.` : "";
}
