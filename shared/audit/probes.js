/** @description The site-wide probes the audit runs once per audit: discovery files, security and policy files, AI crawler reach, public scripts and documents, social and app files. createSiteProbes takes the fetchers and settings they need. */
import { aBotCheck, isBotWall, wallFingerprint } from "../bot-walls.js";
import { hasNoindex } from "../robots-directives.js";
import { CRAWL_USER_AGENTS } from "../crawl-settings.js";
import { clickIdProbeUrls } from "../paid-ads.js";
import {
  AI_PROBE_AGENTS,
  contentSubdomains,
  firewallBlocked,
  probeRedirectedAway,
  robotsAccess,
  sectionBlocks
} from "../robots-access.js";
import { hostVariantProbes, robotsAllows, robotsRules, hreflangProbeTargets } from "../site-audit-rules.js";
import { headMetadata, platformProbeTargets } from "../platform-rules.js";
import {
  appLookupUrl,
  appProbeTargets,
  feedProbeTarget,
  podcastFeedFacts,
  videoProbeTargets,
  youtubeOembedUrl
} from "../media-app-rules.js";
import { SECURITY_PROBE_PATHS, lookupEmailDns } from "../security-audit.js";
import { MAX_DOCUMENT_BYTES, dataFileTargets, documentText, findPersonalData } from "../personal-data.js";
import { cloakProbeTargets, cloakView } from "../seo-spam-rules.js";
import { checkYouTubeVideos, youtubeEmbedSummary, youtubeEmbedsByVideo } from "../youtube-embeds.js";
import {
  JS_MAP_MAX_PROBES,
  firstPartyScripts,
  isSourceMap,
  scanForSecrets,
  sourceMapCandidate
} from "../js-secrets.js";
import { faviconProblem } from "../speed-rules.js";
import { lookupWikidataEntity } from "../entity-rules.js";
import {
  AGENT_DISCOVERY_FILES,
  MARKDOWN_ACCEPT,
  markdownAlternateUrl,
  summariseAgentProbes,
  poppyManifest
} from "../agent-readiness.js";
import { serviceDescUrl } from "../agent-tool-quality.js";
import { conditionalRequestHeaders } from "../technical-rules.js";
import { ampProbeTargets, docsProbeHosts, pdfFacts, pdfProbeTargets } from "../site-signal-rules.js";
import { PARITY_AGENTS, paritySample } from "../parity-rules.js";
import { safeOrigin } from "../url.js";
import { crawlKey, isLocalhost, landedAddress, hrefOf, isHtmlResponse } from "./page-helpers.js";

import { extractStaticFacts } from "./static-facts.js";

/** @typedef {import("./types").AuditFetcher} AuditFetcher */
/** @typedef {import("./types").AuditPage} AuditPage */
/** @typedef {import("./types").FetchedText} FetchedText */
/** @typedef {import("./types").TextFetchResult} TextFetchResult */
/** @typedef {import("./types").StaticPageFacts} StaticPageFacts */
/** @typedef {import("./types").RenderedPageFacts} RenderedPageFacts */
/** @typedef {ReturnType<typeof import("./fetchers.js").createFetchers>} Fetchers */
/** @typedef {import("./types").AddressedPage} ProbedPage */

/** @description Builds the site probes for one audit engine from its fetchers and settings. @param {{ fetchText: Fetchers["fetchText"], fetchBytes: Fetchers["fetchBytes"], fetchImpl: AuditFetcher, youtubeApiKey?: string, allowLocalAudits?: boolean }} fetchers */
export function createSiteProbes({ fetchText, fetchBytes, fetchImpl, youtubeApiKey = "", allowLocalAudits = false }) {
  /** @param {string} startUrl @param {ProbedPage[]} pages @param {string[]} sitemapUrls @param {FetchedText | null} robots @param {Promise<TextFetchResult[]>} variantResultsPending @param {ProbedPage | undefined} [home] */
  async function probeSite(startUrl, pages, sitemapUrls, robots, variantResultsPending, home = pages[0]) {
    const crawled = new Set(
      pages.flatMap((page) =>
        /** @type {string[]} filter(Boolean) drops a missing finalUrl */ (
          [page.url, page.finalUrl].filter(Boolean)
        ).map(crawlKey)
      )
    );
    const uncrawled = sitemapUrls.filter((url) => !crawled.has(crawlKey(url))).slice(0, 10);
    const variants = hostVariantProbes(startUrl);
    const origin = new URL(startUrl).origin;
    const hostname = new URL(startUrl).hostname;
    const declaredFavicon = home?.rendered?.favicon || home?.static?.favicon;
    const slashPage = pages.find((page) => {
      try {
        const url = new URL(page.finalUrl || page.url);
        return (
          Number(page.status) >= 200 &&
          Number(page.status) < 300 &&
          url.pathname.length > 1 &&
          !url.search &&
          page.isHtml !== false
        );
      } catch {
        return false;
      }
    });
    const slashSource = slashPage ? slashPage.finalUrl || slashPage.url : "";
    const slashVariant = slashSource ? (slashSource.endsWith("/") ? slashSource.slice(0, -1) : `${slashSource}/`) : "";
    const homeOk = home && home.isHtml !== false && home.status === 200 && !home.rawUnavailable;
    const validators = homeOk ? conditionalRequestHeaders(home.headers) : null;
    const conditionalUrl = homeOk ? home.finalUrl || home.url : "";
    const ampTargets = ampProbeTargets(pages);
    const pdfTargets = pdfProbeTargets(pages);
    const cloakTargets = cloakProbeTargets(pages);
    const checkGreenHost = !allowLocalAudits && !isLocalhost(hostname) && !/^[\d.]+$|:/.test(hostname);
    const hreflangTargets = hreflangProbeTargets(pages);
    const videoTargets = checkGreenHost ? videoProbeTargets(pages) : [];
    const appTargets = checkGreenHost ? appProbeTargets(pages) : [];
    const feedTarget = feedProbeTarget(pages);
    const platformTargets = home
      ? platformProbeTargets(JSON.stringify(home.static || {}).slice(0, 500_000), hostname)
      : [];
    const docsHosts = docsProbeHosts(pages);
    const youtubeEmbedIds = youtubeEmbedsByVideo(pages);
    /** @type {{ android?: boolean, ios?: boolean }[]} */
    const appSignals = pages.map((page) => page.static?.hygiene?.technical?.signals?.app || {});
    const appPaths = [
      appSignals.some((signal) => signal.android) ? "/.well-known/assetlinks.json" : "",
      appSignals.some((signal) => signal.ios) ? "/.well-known/apple-app-site-association" : ""
    ].filter(Boolean);
    const [
      sitemapResults,
      variantResults,
      aiReach,
      securityResults,
      emailDns,
      faviconProbe,
      slashResult,
      parityResults,
      wikidata,
      clickIdResults,
      conditionalResult,
      ampResults,
      docsResults,
      appLinkResults,
      localeResult,
      pdfResults,
      greenResult,
      hreflangResults,
      platformResults,
      videoResults,
      appResults,
      feedResult,
      cloakResults,
      youtubeCheck,
      publicJs,
      documents
    ] = await Promise.all([
      probeSitemapUrls(uncrawled, fetchText),
      variantResultsPending,
      probeAiReach(startUrl, pages, sitemapUrls, robots, home),
      Promise.all(SECURITY_PROBE_PATHS.map((path) => fetchText(`${origin}${path}`))),
      allowLocalAudits || isLocalhost(hostname) || /^[\d.]+$|:/.test(hostname)
        ? null
        : lookupEmailDns(fetchImpl, hostname),
      !home ? null : fetchText(declaredFavicon || `${origin}/favicon.ico`, { headBytes: 64 * 1024 }),
      slashVariant ? fetchText(slashVariant) : null,
      Promise.all(
        paritySample(pages).map((url) =>
          Promise.all([
            fetchText(url, { userAgent: PARITY_AGENTS.desktop }),
            fetchText(url, { userAgent: PARITY_AGENTS.mobile })
          ]).then(([desktop, mobile]) => ({ url, desktop, mobile }))
        )
      ),
      allowLocalAudits || isLocalhost(hostname) ? null : lookupWikidataEntity(fetchImpl, hostname),
      Promise.all(clickIdProbeUrls(home?.finalUrl || home?.url || startUrl).map((url) => fetchText(url))),
      validators?.request ? fetchText(conditionalUrl, { headers: validators.request }) : null,
      Promise.all(ampTargets.map((target) => fetchText(target.amp))),
      Promise.all(
        docsHosts.map((host) => Promise.all([fetchText(`https://${host}/`), fetchText(`https://${host}/sitemap.xml`)]))
      ),
      Promise.all(appPaths.map((path) => fetchText(`${origin}${path}`))),
      homeOk ? fetchText(conditionalUrl, { headers: { "accept-language": "de-DE,de;q=0.9" } }) : null,
      Promise.all(pdfTargets.map((url) => fetchText(url, { anyType: true }))),
      checkGreenHost
        ? fetchText(`https://api.thegreenwebfoundation.org/api/v3/greencheck/${encodeURIComponent(hostname)}`, {
            anyType: true
          })
        : null,
      Promise.all(hreflangTargets.map((url) => fetchText(url))).then(async (results) => {
        const origins = [
          ...new Set(
            hreflangTargets
              .map((url) => safeOrigin(url))
              .filter((value) => value && new URL(value).hostname !== hostname)
          )
        ].slice(0, 3);
        const robotsByOrigin = new Map(
          await Promise.all(
            origins.map(async (value) => {
              const robots = await fetchText(`${value}/robots.txt`, { anyType: true });
              return /** @type {[string, ReturnType<typeof robotsRules>]} */ ([
                value,
                robotsRules({ ...robots, url: `${value}/robots.txt` })
              ]);
            })
          )
        );
        return results.map((result, position) => ({
          ...result,
          offHostRobots: robotsByOrigin.get(safeOrigin(hreflangTargets[position])) || null
        }));
      }),
      Promise.all(platformTargets.map((host) => fetchText(`https://${host}/`))),
      Promise.all(videoTargets.map((video) => fetchText(youtubeOembedUrl(video.id), { anyType: true }))),
      Promise.all(appTargets.map((id) => fetchText(appLookupUrl(id), { anyType: true }))),
      feedTarget ? fetchText(feedTarget, { anyType: true }) : null,
      Promise.all(
        cloakTargets.map((url) =>
          Promise.all([
            fetchText(url, { userAgent: CRAWL_USER_AGENTS.chrome.value }),
            fetchText(url, { userAgent: CRAWL_USER_AGENTS["googlebot-smartphone"].value }),
            fetchText(url, {
              userAgent: CRAWL_USER_AGENTS.chrome.value,
              headers: { referer: "https://www.google.com/" }
            })
          ])
        )
      ),
      youtubeEmbedIds.size && youtubeApiKey && !allowLocalAudits
        ? checkYouTubeVideos(fetchImpl, [...youtubeEmbedIds.keys()], { apiKey: youtubeApiKey }).catch(() => null)
        : null,
      homeOk ? scanPublicJavaScript(home, origin, conditionalUrl) : null,
      scanPublicDocuments([...pdfTargets, ...dataFileTargets(pages)])
    ]);
    const securityProbes = Object.fromEntries(
      SECURITY_PROBE_PATHS.map((path, position) => [
        path,
        { status: securityResults[position].status, body: securityResults[position].body.slice(0, 2000) }
      ])
    );
    const hasFavicon =
      Boolean(declaredFavicon) || !home || (faviconProbe?.status === 200 && !/html/i.test(faviconProbe.contentType));
    const declaredFaviconProblem = declaredFavicon
      ? faviconProblem({
          url: declaredFavicon,
          probe: faviconProbe,
          allowed: robotsAllows(robotsRules(robots), declaredFavicon)
        })
      : "";
    /** @param {TextFetchResult} result @param {string} url @returns {StaticPageFacts} */
    const factsFor = (result, url) =>
      isHtmlResponse(result, url)
        ? /** @type {StaticPageFacts} the static reader gives null where StaticPageFacts says undefined for fields it could not read, such as canonical and viewport */ (
            extractStaticFacts(result.body, result.url, result)
          )
        : {};
    const sitemapProbes = sitemapResults.map((result, position) => {
      const url = uncrawled[position];
      const facts = factsFor(result, url);
      return {
        url,
        finalUrl: result.url,
        status: result.status,
        ...(result.unanswered ? { unanswered: true } : {}),
        redirected: crawlKey(result.url) !== crawlKey(url),
        headers: result.headers,
        static: facts,
        rendered:
          /** @type {RenderedPageFacts} a probe has no browser render, so its static facts stand in for the rendered ones */ (
            facts
          )
      };
    });
    const hostVariants = variantResults.map((result, position) => ({
      ...variants[position],
      result: {
        status: result.status,
        url: result.url,
        canonical: factsFor(result, variants[position].url).canonical || ""
      }
    }));
    const slashProbe = slashResult
      ? {
          url: slashSource,
          variant: slashVariant,
          status: slashResult.status,
          redirected: slashResult.url !== slashVariant,
          challenged: isBotWall(slashResult),
          canonical: factsFor(slashResult, slashVariant).canonical || ""
        }
      : null;
    const parity = parityResults
      .filter(
        ({ desktop, mobile }) =>
          desktop.ok && mobile.ok && isHtmlResponse(desktop, desktop.url) && isHtmlResponse(mobile, mobile.url)
      )
      .map(({ url, desktop, mobile }) => ({
        url,
        desktop: factsFor(desktop, url),
        mobile: factsFor(mobile, url),
        vary: { desktop: desktop.headers?.vary || "", mobile: mobile.headers?.vary || "" },
        bytes: { desktop: desktop.body.length, mobile: mobile.body.length }
      }));
    const ownSite = hostname.replace(/^www\./, "");
    const hreflangProbes = hreflangResults.map((result, position) => {
      const url = hreflangTargets[position];
      const facts = factsFor(result, url);
      return {
        url,
        finalUrl: result.url,
        redirected: Boolean(result.url) && hrefOf(result.url) !== hrefOf(url),
        robotsBlocked: Boolean(result.offHostRobots) && !robotsAllows(result.offHostRobots, url),
        status: result.status,
        headers: result.headers,
        static: facts,
        rendered:
          /** @type {RenderedPageFacts} a probe has no browser render, so its static facts stand in for the rendered ones */ (
            facts
          )
      };
    });
    const signalProbes = {
      videos: videoTargets.map((video, position) => ({ ...video, status: videoResults[position].status })),
      apps: appTargets.map((id, position) => {
        const result = appResults[position];
        try {
          return { id, found: result.status === 200 ? JSON.parse(result.body).resultCount > 0 : null };
        } catch {
          return { id, found: null };
        }
      }),
      podcast:
        feedResult?.status === 200
          ? (() => {
              const facts = podcastFeedFacts(feedResult.body);
              return facts ? { url: feedTarget, ...facts } : null;
            })()
          : null,
      platformHosts: platformTargets.map((host, position) => {
        const result = platformResults[position];
        const facts = factsFor(result, `https://${host}/`);
        return {
          host,
          status: result.status,
          finalUrl: result.url,
          canonical: facts.canonical || "",
          title: facts.title || "",
          robotsNoindex: hasNoindex(facts.robots) || hasNoindex(result.headers?.["x-robots-tag"])
        };
      }),
      cloak: cloakTargets.map((url, position) => {
        const [browser, googlebot, fromGoogle] = cloakResults[position];
        return { url, browser: cloakView(browser), googlebot: cloakView(googlebot), fromGoogle: cloakView(fromGoogle) };
      }),
      amp: ampTargets.map((target, position) => ({
        ...target,
        status: ampResults[position].status,
        canonical: factsFor(ampResults[position], target.amp).canonical || ""
      })),
      docs: docsHosts.map((host, position) => {
        const [docsHome, docsSitemap] = docsResults[position];
        const links = factsFor(docsHome, `https://${host}/`).links || [];
        return {
          host,
          status: docsHome.status,
          linksBack: links.some((link) => {
            try {
              return new URL(link.href).hostname.replace(/^www\./, "") === ownSite;
            } catch {
              return false;
            }
          }),
          sitemap: docsSitemap.status === 200 && /<(?:urlset|sitemapindex)\b/i.test(docsSitemap.body)
        };
      }),
      appLinks: appPaths.map((path, position) => ({
        path,
        status: appLinkResults[position].status,
        redirected: appLinkResults[position].url !== `${origin}${path}`,
        body: appLinkResults[position].body.slice(0, 20_000)
      })),
      pdfs: pdfTargets.map((url, position) => {
        const result = pdfResults[position];
        return {
          url,
          status: result.status,
          bytes: Number(result.headers?.["content-length"]) || result.htmlBytes || 0,
          ...(result.status === 200 && /pdf/i.test(result.contentType) ? pdfFacts(result.body, result.htmlBytes) : {})
        };
      }),
      greenHost: (() => {
        try {
          const data = greenResult?.status === 200 ? JSON.parse(greenResult.body) : null;
          return data && typeof data.green === "boolean" ? { green: data.green, hostedBy: data.hosted_by || "" } : null;
        } catch {
          return null;
        }
      })(),
      locale: localeResult
        ? {
            status: localeResult.status,
            finalUrl: localeResult.url,
            lang: factsFor(localeResult, conditionalUrl).lang || "",
            title: factsFor(localeResult, conditionalUrl).title || ""
          }
        : null
    };
    const conditionalProbe = validators
      ? {
          url: conditionalUrl,
          etag: validators.etag,
          lastModified: validators.lastModified,
          status: conditionalResult?.status ?? null
        }
      : null;
    const clickIdProbes = clickIdProbeUrls(home?.finalUrl || home?.url || startUrl).map((url, position) => ({
      url,
      finalUrl: clickIdResults[position].url,
      status: clickIdResults[position].status
    }));
    return {
      sitemapProbes,
      hostVariants,
      clickIdProbes,
      aiReach,
      securityProbes,
      publicJs,
      documents,
      emailDns,
      youtubeEmbeds: youtubeCheck ? youtubeEmbedSummary(youtubeEmbedIds, youtubeCheck) : null,
      hasFavicon,
      faviconProblem: declaredFaviconProblem,
      wikidata,
      slashProbe,
      parity,
      conditionalProbe,
      signalProbes,
      hreflangProbes
    };
  }

  /** @param {AuditPage} home @param {string} origin @param {string} homeUrl */
  async function scanPublicJavaScript(home, origin, homeUrl) {
    const scripts = firstPartyScripts(home, origin);
    const [page, ...bodies] = await Promise.all([
      fetchText(homeUrl),
      ...scripts.map((url) => fetchText(url, { anyType: true }))
    ]);
    const secrets = [
      ...scanForSecrets(page?.body, homeUrl),
      ...bodies.flatMap((result, index) => (result?.ok ? scanForSecrets(result.body, scripts[index]) : []))
    ];
    const mapUrls = [
      ...new Set(
        bodies
          .map((result, index) => (result?.ok ? sourceMapCandidate(result.body, scripts[index]) : ""))
          .filter(Boolean)
      )
    ].slice(0, JS_MAP_MAX_PROBES);
    const maps = await Promise.all(mapUrls.map((url) => fetchText(url, { anyType: true })));
    return { secrets, sourceMaps: mapUrls.filter((url, index) => isSourceMap(maps[index])) };
  }

  /** @param {string} startUrl @param {ProbedPage[]} pages @param {string[]} [sitemapUrls] @param {FetchedText | null} [robots] @param {ProbedPage | undefined} [home] */
  async function probeAiReach(startUrl, pages, sitemapUrls = [], robots = null, home = pages[0]) {
    const homeUrl = landedAddress(home) || startUrl;
    const sections = sectionBlocks(robots, [
      ...pages.flatMap((page) => [page.finalUrl || page.url]),
      ...(home?.rendered?.internalLinks || []).map((link) => link.href),
      ...sitemapUrls
    ]);
    const hrefs = [...(home?.rendered?.links || []), ...(home?.static?.links || [])].map((link) => link.href);
    const origin = new URL(homeUrl).origin;
    /** @param {(typeof AGENT_DISCOVERY_FILES)[number]} file */
    const discoveryFile = async (file) => {
      const result = await fetchText(`${origin}${file.path}`, { headers: { accept: "application/json" } });
      if (result.status === 200 || !file.alt) return [file.key, result];
      return [file.key, await fetchText(`${origin}${file.alt}`, { headers: { accept: "application/json" } })];
    };
    const productPage = pages.find((page) => page.storeFacts?.products?.some((product) => product.hasOffer));
    const alternateUrl = markdownAlternateUrl({
      headLink: home?.static?.agent?.head?.markdownAlternate,
      linkHeader: home?.headers?.link,
      base: homeUrl
    });
    const [subdomainRobots, probes, markdown, markdownAlternate, agentFiles, productProbe] = await Promise.all([
      Promise.all(
        contentSubdomains(startUrl, /** @type {string[]} contentSubdomains skips any it cannot parse */ (hrefs)).map(
          (origin) => fetchText(`${origin}/robots.txt`)
        )
      ),
      Promise.all(AI_PROBE_AGENTS.map(({ userAgent }) => fetchText(homeUrl, { userAgent }))),
      fetchText(homeUrl, { headers: { accept: MARKDOWN_ACCEPT } }),
      alternateUrl && alternateUrl !== homeUrl
        ? fetchText(alternateUrl, { headers: { accept: MARKDOWN_ACCEPT }, anyType: true })
        : null,
      Promise.all(AGENT_DISCOVERY_FILES.map(discoveryFile)),
      productPage
        ? fetchText(productPage.finalUrl || productPage.url, {
            userAgent: AI_PROBE_AGENTS[0].userAgent,
            headers: { accept: "text/html, application/json;q=0.9" },
            anyType: true
          })
        : null
    ]);
    const files = Object.fromEntries(agentFiles);
    const specUrl = serviceDescUrl(files.apiCatalog, origin);
    const poppyIssuer = poppyManifest(files.poppy).issuer;
    const [openapi, poppyResource] = await Promise.all([
      specUrl ? fetchText(specUrl, { headers: { accept: "application/json" } }) : null,
      poppyIssuer
        ? fetchText(`${origin}/.well-known/oauth-protected-resource`, { headers: { accept: "application/json" } })
        : null
    ]);
    if (poppyResource) files.poppyResource = poppyResource;
    const agents = summariseAgentProbes({
      homeUrl,
      homeHeaders: home?.headers || {},
      markdown,
      markdownAlternate,
      files,
      openapi,
      productProbe
    });
    const subdomains = subdomainRobots
      .map((result) => {
        const origin = new URL(result.url).origin;
        const access = robotsAccess(result, `${origin}/`);
        return access
          ? {
              origin,
              blocked: [...access.blockedSearch, ...access.blockedAnswerBots].map(
                ({ agent, product, purpose = "search", rule = "" }) => ({ agent, product, purpose, rule })
              )
            }
          : null;
      })
      .filter((row) => row && row.blocked.length);
    const baseline = {
      status: home?.status ?? home?.rendered?.status ?? null,
      url: homeUrl,
      plainFailed: /^the plain request failed/.test(home?.rawUnavailable || "")
    };
    const plainWall = home?.plainWall || "";
    const firewall = probes
      .map((probe, position) =>
        firewallBlocked(baseline, probe) && !(plainWall && wallFingerprint(probe) === plainWall)
          ? {
              agent: AI_PROBE_AGENTS[position].agent,
              status: probe.status,
              url: homeUrl,
              ...(isBotWall(probe) ? { wall: aBotCheck(probe) } : {}),
              ...(probeRedirectedAway(baseline, probe) ? { redirectedTo: new URL(probe.url).hostname } : {}),
              ...(probe.status === 402 && probe.headers?.["crawler-price"]
                ? { price: String(probe.headers["crawler-price"]).slice(0, 40) }
                : {})
            }
          : null
      )
      .filter(Boolean);
    const aiHeads = probes
      .map((probe, position) => ({
        agent: AI_PROBE_AGENTS[position].agent,
        status: probe.status,
        ...(probe.status === 200 && /html/i.test(probe.contentType || "") && !isBotWall(probe)
          ? headMetadata(probe.body)
          : {})
      }))
      .filter(
        /** @type {(probe: { agent: string, status: number | null, head?: unknown }) => probe is import("../platform-rules.js").AiHeadProbe} */ (
          (probe) => Boolean(probe.head)
        )
      );
    return { sections, subdomains, firewall, firewallBaselineStatus: baseline.status, agents, aiHeads };
  }

  /** @param {string[]} [urls] */
  async function scanPublicDocuments(urls = []) {
    /** @type {(import("../personal-data.js").DocumentFacts | null)[]} */
    const results = await Promise.all(
      urls.map(async (url) => {
        try {
          const bytes = await fetchBytes(url, MAX_DOCUMENT_BYTES);
          if (!bytes?.length) return null;
          const facts = findPersonalData(await documentText(url, bytes));
          return { url, dataFile: !/\.pdf$/i.test(new URL(url).pathname), facts };
        } catch {
          return null;
        }
      })
    );
    return results.filter(
      /** @type {(doc: import("../personal-data.js").DocumentFacts | null) => doc is import("../personal-data.js").DocumentFacts} */ (
        (doc) => Boolean(doc)
      )
    );
  }

  return { probeSite };
}

/** @description Fetches sitemap URLs the crawl didn't reach, all at once. Any that got no answer or a server error are asked again one at a time, because a small server often times out or fails under ten requests at once and then serves each page normally. One that still gets no answer is left without a status, so it can't be reported as an error page. */
/** @param {string[]} urls @param {(url: string) => Promise<TextFetchResult>} fetchText */
export async function probeSitemapUrls(urls, fetchText) {
  const results = await Promise.all(urls.map((url) => fetchText(url)));
  for (const [position, result] of results.entries()) {
    const serverError = Number(result.status) >= 500 && result.status !== 503;
    if (result.status != null && !serverError) continue;
    const again = await fetchText(urls[position]);
    results[position] = again.status == null ? { ...again, unanswered: true } : again;
  }
  return results;
}
