/** @description Crawling and inspecting pages: the render session and its browser, crawlSite walking the site in link order with politeness and checkpoints, and inspectPage fetching one page raw and rendered and collecting its facts. createSiteCrawler takes the browser launcher, fetchers, guards and settings they need. */
import { aBotCheck, BOT_CHALLENGE, isChallenged, looksLikeChallenge, wallFingerprint } from "../bot-walls.js";
import { browserLaunchError } from "../failure-modes.js";
import { carouselFacts } from "../carousel-rules.js";
import { isEmailProtectionUrl } from "../cloudflare-rules.js";
import { stripRawTextBlocks } from "../html.js";
import { normalizeUrl } from "../audit-basics.js";
import { articleMeta, entityAliases, entityNames, schemaNodes } from "../aeo-signals.js";
import { crawlScope } from "../crawl-settings.js";
import { localBusinessSchema } from "../local-depth.js";
import { buildResourceWaterfall } from "../resource-waterfall.js";
import { matchContentPolicy } from "../content-policy.js";
import { qualitySchemaFacts } from "../quality-audit.js";
import { structuredDataProblems } from "../site-audit-rules.js";
import { findPersonalData } from "../personal-data.js";
import { assetSummary } from "../speed-rules.js";
import { merchantListingGaps, organizationSameAs } from "../coverage-rules.js";
import { leftoverAppCode, APP_ASSET, storeLegalFacts, storeMarkupFacts } from "../store-markup.js";
import { verticalFacts } from "../vertical-rules.js";
import { changedByJavaScript, createRenderPlan } from "../render-sampling.js";
import { retiredMarkup } from "../hygiene-rules.js";
import { servedErrorPage } from "../error-pages.js";
import { brandMarkupFacts } from "../site-name-rules.js";
import { schemaVocabProblems } from "../schema-vocab-rules.js";
import { buyingPageFacts } from "../buying-psychology.js";
import { agentSchemaSignals } from "../agent-jobs.js";
import { orgSchemaFacts } from "../agent-desk.js";
import { createLinkPool, sharePageFacts } from "../crawl-checkpoint.js";
import { canonicalHeader } from "../site-signal-rules.js";
import { safeOrigin, withoutHash } from "../url.js";
import { RENDER_TABS } from "./limits.js";
import { crawlKey, headerValue, hrefOf, isHtmlResponse, isLikelyHtmlUrl, memoized } from "./page-helpers.js";
import { byteLength, createTabPool, sectionSpread } from "./crawl.js";
import { extractRenderedFacts } from "./render-page.js";
import { prefetchDeclaredImages, validatePageResources } from "./resources.js";

import { attr, decodeEntities, extractStaticFacts, stripTags, tagsNamed } from "./static-facts.js";

/** @typedef {import("./types").AuditBrowser} AuditBrowser */
/** @typedef {import("./types").AuditClock} AuditClock */
/** @typedef {import("./types").AuditPage} AuditPage */
/** @typedef {import("./types").PrivateDnsGuard} PrivateDnsGuard */
/** @typedef {import("./types").RenderedPageFacts} RenderedPageFacts */
/** @typedef {import("./types").StaticPageFacts} StaticPageFacts */
/** @typedef {import("./types").TextFetchResult} TextFetchResult */
/** @typedef {import("./types").UrlChecker} UrlChecker */
/** @typedef {import("./types").UrlGuard} UrlGuard */
/** @typedef {import("../custom-extraction.js").ExtractionRule} ExtractionRule */
/** @typedef {import("../content-policy.js").PolicyRule} PolicyRule */
/** @typedef {import("../crawl-checkpoint.js").LinkPool} LinkPool */
/** @typedef {ReturnType<typeof import("./crawl.js").createCrawlPolicy>} CrawlPolicy */
/** @typedef {ReturnType<typeof import("./fetchers.js").createFetchers>} Fetchers */
/** @typedef {ReturnType<typeof createRenderPlan>} RenderPlan */
/** @template T @template {keyof T} K @typedef {Omit<T, K> & Partial<Pick<T, K>>} WithOptional */
/** @typedef {{ size: number, rawOnly?: boolean, run<T>(task: (browser: AuditBrowser) => T | Promise<T>): Promise<T> }} RenderTabs */
/** @typedef {{ from: string, to: string, kind?: string }} ClientRedirect */
/** @typedef {{ pages?: AuditPage[], queue?: string[], head?: number, visited?: string[], crawlOrigin?: string, validationBudget?: number, renderPlan?: { escalated?: string[], trusted?: string[] } | null, failed?: { count?: number, reason?: string, errorPages?: number } }} CrawlResume */

/** @param {AuditPage} page @param {string} requested */
export function clientRedirectKind(page, requested) {
  if (page.static?.metaRefresh || page.rendered?.metaRefresh) return "meta refresh";
  if (Object.keys(page.headers || {}).some((key) => key.toLowerCase() === "refresh")) return "Refresh header";
  try {
    const from = new URL(requested);
    const to = new URL(page.rendered?.finalUrl || "");
    const samePath = from.origin === to.origin && from.pathname === to.pathname;
    const loads = page.rendered?.documentLoads;
    if (Number.isFinite(loads)) return Number(loads) > 1 ? "JavaScript" : "";
    const sameTitle = (page.static?.title || "").trim() === (page.rendered?.title || "").trim();
    return samePath && sameTitle ? "" : "JavaScript";
  } catch {
    return "";
  }
}

/** @param {unknown} error */
export function failedPageReason(error) {
  const failure =
    /** @type {{ code?: string, message?: string } | null | undefined} a thrown value of any kind is read with optional field reads */ (
      error
    );
  if (failure?.code === "BROWSER_GONE") return "the audit browser stopped responding partway through the crawl";
  const message = String(failure?.message || "")
    .replace(/\s+/g, " ")
    .trim();
  if (/timeout|timed out/i.test(message)) return "the pages took too long to load";
  return message ? message.slice(0, 160).replace(/\.$/, "") : "the pages did not load";
}

/** @param {RenderedPageFacts} [rendered] */
export function brokenPageAssets(rendered = {}) {
  /** @type {Set<string>} */
  const seen = new Set();
  return (rendered.assetHeaders || [])
    .filter((asset) => ["script", "stylesheet"].includes(asset.type) && Number(asset.status) >= 400)
    .filter((asset) => asset.url && !APP_ASSET.test(asset.url) && !seen.has(asset.url) && seen.add(asset.url))
    .slice(0, 10)
    .map(({ url, type, status }) => ({ url, type, status: Number(status) }));
}

/** @param {Partial<TextFetchResult>} [staticFetch] @param {{ wordCount?: number }} [staticFacts] @param {{ status?: number, title?: string } | null} [rendered] */
export function rawHtmlUnavailable(staticFetch = {}, staticFacts = {}, rendered = null) {
  const renderedStatus = Number(rendered?.status || 0);
  if (!rendered || renderedStatus < 200 || renderedStatus >= 400) return "";
  if (!staticFetch.status) return `the plain request failed${staticFetch.error ? `: ${staticFetch.error}` : ""}`;
  if (isChallenged(staticFetch))
    return `the plain request got ${aBotCheck(staticFetch)} (HTTP ${staticFetch.status}) instead of the page`;
  if (staticFetch.status >= 400) return `the server refused the plain request with HTTP ${staticFetch.status}`;
  const thinRaw = Number(staticFacts.wordCount || 0) < 50;
  const sample = String(staticFetch.body || "").slice(0, 20_000);
  if (thinRaw && looksLikeChallenge(sample) && !BOT_CHALLENGE.test(String(rendered.title || "")))
    return `the plain request got ${aBotCheck(staticFetch)} instead of the page`;
  return "";
}

/** @param {R} rendered @template {{ extraction?: unknown, schemaJson?: unknown }} R */
export function rawStandIn(rendered) {
  const facts = { ...rendered, source: "raw-unavailable" };
  delete facts.extraction;
  delete facts.schemaJson;
  return facts;
}

/** @description Builds the crawler for one audit engine from its browser launcher, fetchers, guards, clock and accessibility budget.
 * @param {{ launchBrowser: () => Promise<AuditBrowser & { close(): Promise<unknown> }>, fetchText: Fetchers["fetchText"], canonicalNoindex: Fetchers["canonicalNoindex"], urlGuard: UrlGuard, privateDnsGuard: PrivateDnsGuard | null, freshDnsGuard: PrivateDnsGuard | null, clock: AuditClock, axeFor: (url: string) => string | null, axeRuns: Map<string, number> }} deps */
export function createSiteCrawler({
  launchBrowser,
  fetchText,
  canonicalNoindex,
  urlGuard,
  privateDnsGuard,
  freshDnsGuard,
  clock,
  axeFor,
  axeRuns
}) {
  async function launchAuditBrowser() {
    try {
      return await launchBrowser();
    } catch (error) {
      throw browserLaunchError(error);
    }
  }

  /** @param {{ tabs?: number }} [settings] */
  async function openRenderSession({ tabs: tabCount = RENDER_TABS } = {}) {
    const browser = await launchAuditBrowser();
    const tabs = createTabPool(browser, Math.min(Math.max(Math.trunc(tabCount) || 1, 1), 8));
    return {
      concurrency: tabs.size,
      /** @param {string} inputUrl */
      async renderPage(inputUrl) {
        const page = await inspectPage(withoutHash(normalizeUrl(inputUrl)), tabs);
        if (!page.isHtml) throw new Error("No rendered page proof was returned.");
        return page;
      },
      close: () => browser.close().catch(() => {})
    };
  }

  /** @param {string} startUrl @param {string} origin @param {number} maxPages @param {RenderTabs} tabs @param {ExtractionRule[]} [extractionRules] @param {((done: number, total: number) => void) | null} [onProgress] @param {{ resume?: CrawlResume | null, linkPool?: LinkPool, stopAt?: number, checkUrl: UrlChecker, crawlPolicy: CrawlPolicy, robotsSkipped?: Set<string>, robotsRedirects?: { from: string, to: string }[], clientRedirects?: ClientRedirect[], scope?: ReturnType<typeof crawlScope>, renderAll?: boolean, onPage?: ((page: InspectedPage, pages: AuditPage[]) => void) | null, policyRules?: PolicyRule[] }} [options] */
  async function crawlSite(
    startUrl,
    origin,
    maxPages,
    tabs,
    extractionRules = [],
    onProgress = null,
    {
      resume = null,
      linkPool = createLinkPool(),
      stopAt = 0,
      checkUrl,
      crawlPolicy,
      robotsSkipped = new Set(),
      robotsRedirects = [],
      clientRedirects = [],
      scope = crawlScope(),
      renderAll = false,
      onPage = null,
      policyRules = []
    } = /** @type {{ checkUrl: UrlChecker, crawlPolicy: CrawlPolicy }} every caller passes checkUrl and crawlPolicy, and the crawl stops at the first use without them as before */ ({})
  ) {
    let crawlOrigin = resume?.crawlOrigin || origin;
    let startOrigin = origin;
    const pages = resume?.pages || [];
    const failed = {
      count: Number(resume?.failed?.count || 0),
      reason: String(resume?.failed?.reason || ""),
      errorPages: Number(resume?.failed?.errorPages || 0),
      browserLost: false
    };
    const queue = resume?.queue || [...new Set([startUrl, ...scope.seeds])];
    const queued = new Set(queue.map(crawlKey));
    const seedKeys = new Set([startUrl, ...scope.seeds].map(crawlKey));
    const visited = new Set(resume?.visited || []);
    const loading = new Map();
    const speculative = new Set();
    /** @type {{ href: string }[][]} */
    const linkLists = [];
    const lookahead = tabs.size * 2;
    let inFlight = 0;
    let finished = false;
    let resourceValidationBudget = resume ? Number(resume.validationBudget || 0) : maxPages > 50 ? 10 : maxPages;
    const validateEarly = resourceValidationBudget >= maxPages - pages.length;
    const validations = [];
    const validationFor = memoized(
      /** @param {AuditPage & { url: string, rendered: RenderedPageFacts }} page @returns {Promise<unknown>} */
      (page) => {
        prefetchDeclaredImages(page, checkUrl);
        return validatePageResources(page.rendered, checkUrl, canonicalNoindex).then((resources) => {
          page.linkChecks = resources.links;
          page.imageChecks = resources.images;
          page.canonicalCheck = resources.canonical;
        });
      }
    );
    /** @param {Promise<InspectedPage | null>} pending */
    const validateWhenLoaded = (pending) => pending.then((page) => page?.isHtml && validationFor(page)).catch(() => {});
    let head = Number(resume?.head || 0);
    const sections = sectionSpread(pages, queue, head);
    const pagesAtStart = pages.length;
    const startKey = crawlKey(startUrl);
    const renderPlan = createRenderPlan({
      renderAll: renderAll || extractionRules.length > 0,
      startKey,
      state: resume?.renderPlan
    });
    const { polite, allows: allowedByRobots, known: robotsKnown, ready: robotsReady } = crawlPolicy;

    /** @param {string} url */
    const load = (url) => {
      inFlight += 1;
      const key = crawlKey(url);
      const pending = inspectPage(url, tabs, extractionRules, {
        wanted: () => !finished,
        renderPlan,
        policyRules,
        polite: key === startKey ? null : polite,
        robotsStop:
          key === startKey
            ? null
            : (target) => robotsKnown() && target.startsWith(crawlOrigin) && !allowedByRobots(target),
        onLinks: (links, finalUrl) => {
          if (!linkLists.length) startOrigin = safeOrigin(finalUrl) || origin;
          linkLists.push(links.map(linkPool.share));
          loadAhead();
        }
      });
      const entry = { url, pending, settled: false };
      loading.set(key, entry);
      if (validateEarly && !speculative.has(key)) validateWhenLoaded(pending);
      pending
        .then((page) => {
          if (page?.isHtml) linkLists.push((page.rendered.internalLinks || []).map(linkPool.share));
        })
        .catch(() => {})
        .finally(() => {
          entry.settled = true;
          inFlight -= 1;
          loadAhead();
        });
      return pending;
    };
    const loadAhead = () => {
      if (finished) return;
      for (let index = head; index < queue.length && inFlight < lookahead; index += 1) {
        const url = withoutHash(queue[index]);
        const key = crawlKey(url);
        if (!visited.has(key) && !loading.has(key)) load(url);
      }
      if (!scope.followLinks) return;
      for (const links of linkLists) {
        for (const link of links) {
          if (inFlight >= lookahead || visited.size + queue.length - head + speculative.size >= maxPages) return;
          const href = scope.clean(withoutHash(link.href));
          if (!href.startsWith(pages.length ? crawlOrigin : startOrigin) || !isLikelyHtmlUrl(href)) continue;
          if (!scope.allows(href)) continue;
          if (!robotsKnown() || !allowedByRobots(href)) continue;
          const key = crawlKey(href);
          if (visited.has(key) || loading.has(key)) continue;
          speculative.add(key);
          load(href);
        }
      }
    };

    try {
      while (head < queue.length && pages.length < maxPages) {
        if (stopAt && pages.length > pagesAtStart && clock.now() >= stopAt) {
          await Promise.all(validations);
          return {
            pages,
            checkpoint: {
              pages,
              queue,
              head,
              visited: [...visited],
              crawlOrigin,
              validationBudget: Math.max(0, resourceValidationBudget),
              renderPlan: renderPlan.snapshot(),
              axeUsed: Object.fromEntries(axeRuns),
              robotsSkipped: [...robotsSkipped],
              robotsRedirects,
              clientRedirects,
              failed: { count: failed.count, reason: failed.reason, errorPages: failed.errorPages }
            }
          };
        }
        const nextUrl = withoutHash(queue[head]);
        const nextKey = crawlKey(nextUrl);
        head += 1;
        if (visited.has(nextKey)) continue;
        visited.add(nextKey);

        const loaded = loading.get(nextKey);
        const pending = loaded?.url === nextUrl ? loaded.pending : load(nextUrl);
        loading.delete(nextKey);
        loadAhead();
        let page;
        try {
          page = await pending;
        } catch (error) {
          const failure =
            /** @type {{ code?: string } | null | undefined} a thrown value of any kind is read with an optional field read */ (
              error
            );
          if (!pages.length || failure?.code === "BROWSER_BUSY") throw error;
          failed.count += 1;
          if (!failed.reason) failed.reason = failedPageReason(error);
          if (failure?.code === "BROWSER_GONE") {
            failed.browserLost = true;
            failed.reason = failedPageReason(error);
            failed.count += Math.max(0, Math.min(queue.length - head, maxPages - pages.length - 1));
            break;
          }
          continue;
        }
        if (!page?.isHtml) continue;
        if (pages.length && Number(page.status) >= 400) continue;
        if (pages.length && servedErrorPage(page)) {
          failed.errorPages += 1;
          continue;
        }
        const finalKey = page.rendered?.finalUrl ? crawlKey(withoutHash(page.rendered.finalUrl)) : nextKey;
        const served = withoutHash(page.finalUrl || nextUrl);
        const clientKind =
          page.rendered?.finalUrl && hrefOf(withoutHash(page.rendered.finalUrl)) !== hrefOf(served)
            ? clientRedirectKind(page, served)
            : "";
        if (clientKind) {
          const hop = { from: served, to: withoutHash(page.rendered.finalUrl), kind: clientKind };
          if (clientRedirects.length < 200) clientRedirects.push(hop);
          page.clientRedirect = hop;
        }
        const landed = withoutHash(page.rendered?.finalUrl || page.finalUrl || nextUrl);
        if (page.robotsStopped) {
          visited.add(finalKey);
          if (robotsRedirects.length < 50) robotsRedirects.push({ from: nextUrl, to: landed });
          continue;
        }
        if (pages.length && finalKey !== nextKey && landed.startsWith(crawlOrigin) && !allowedByRobots(landed)) {
          visited.add(finalKey);
          if (robotsRedirects.length < 50) robotsRedirects.push({ from: nextUrl, to: landed });
          continue;
        }
        if (finalKey !== nextKey) {
          if (visited.has(finalKey)) continue;
          visited.add(finalKey);
          queued.add(finalKey);
        }
        pages.push(sharePageFacts(page, linkPool));
        try {
          onProgress?.(pages.length, maxPages);
          onPage?.(page, pages);
        } catch (error) {
          console.error("Audit progress callback failed", error);
        }
        if (resourceValidationBudget-- > 0) validations.push(validationFor(page));
        if (pages.length === 1 && page.rendered?.finalUrl) {
          crawlOrigin = new URL(page.rendered.finalUrl).origin;
        }

        if (!robotsKnown()) await robotsReady;
        for (const link of scope.followLinks ? page.rendered.internalLinks : []) {
          const href = scope.clean(withoutHash(link.href));
          const hrefKey = crawlKey(href);
          if (!href.startsWith(crawlOrigin) || !scope.allows(href)) continue;
          if (!allowedByRobots(href)) {
            robotsSkipped.add(hrefKey);
            continue;
          }
          if (!isLikelyHtmlUrl(href) || isEmailProtectionUrl(href) || visited.has(hrefKey) || queued.has(hrefKey))
            continue;
          if (queue.length - head + pages.length < maxPages) {
            sections.add(href, queue.push(href) - 1);
          } else {
            const index = sections.swapIn(href, {
              head,
              queue,
              replaceable: (url) => !seedKeys.has(crawlKey(url)) && loading.get(crawlKey(url))?.settled !== false
            });
            if (index < 0) continue;
            queued.delete(crawlKey(queue[index]));
            loading.delete(crawlKey(queue[index]));
            queue[index] = href;
          }
          queued.add(hrefKey);
          const loaded = speculative.delete(hrefKey) && loading.get(hrefKey);
          if (loaded && validateEarly) validateWhenLoaded(loaded.pending);
        }
        loadAhead();
      }
    } finally {
      finished = true;
    }

    return { pages, failed, validated: Promise.all(validations), checkpoint: null };
  }

  /** @typedef {Awaited<ReturnType<typeof inspectPage>>} InspectedPage */
  /** @param {string} url @param {RenderTabs} tabs @param {ExtractionRule[]} [extractionRules] @param {{ wanted?: () => boolean, onLinks?: ((links: import("./types").PageLink[], finalUrl: string) => void) | null, renderPlan?: RenderPlan | null, polite?: (() => Promise<void>) | null, policyRules?: PolicyRule[], robotsStop?: ((target: string) => boolean) | null }} [options] */
  async function inspectPage(
    url,
    tabs,
    extractionRules = [],
    { wanted = () => true, onLinks = null, renderPlan = null, polite = null, policyRules = [], robotsStop = null } = {}
  ) {
    /** @param {string} target */
    const renderAt = (target) =>
      tabs.run(async (browser) => {
        if (!wanted()) throw new Error("The crawl no longer needs this page.");
        await polite?.();
        if (freshDnsGuard && (await freshDnsGuard(new URL(target).hostname))) return null;
        return extractRenderedFacts(browser, target, {
          urlGuard,
          privateDnsGuard,
          clock,
          extractionRules,
          axeSource: axeFor(target)
        });
      });
    const key = crawlKey(url);
    const early =
      !tabs.rawOnly && urlGuard(url).ok && isLikelyHtmlUrl(url) && (!renderPlan || renderPlan.early(url, key))
        ? renderAt(url)
        : null;
    early?.catch(() => {});
    await polite?.();
    const staticFetch = await fetchText(url, robotsStop ? { stopRedirect: robotsStop } : {});
    if (staticFetch.stoppedAt)
      return {
        url,
        finalUrl: staticFetch.stoppedAt,
        isHtml: true,
        robotsStopped: true,
        status: staticFetch.status,
        rendered: { finalUrl: staticFetch.stoppedAt, internalLinks: [] }
      };
    const isHtml = isHtmlResponse(staticFetch, url);
    const finalUrl = staticFetch.url || url;
    const finalUrlCheck = urlGuard(finalUrl);
    const staticFacts =
      /** @type {WithOptional<ReturnType<typeof extractStaticFacts>, "schemaJson" | "inlineSchemaJson"> & StaticPageFacts} the static reader gives null where StaticPageFacts says undefined for fields it could not read, such as canonical, description and image src */ (
        extractStaticFacts(staticFetch.body, finalUrl, staticFetch)
      );
    if (isHtml) onLinks?.(staticFacts.internalLinks || [], finalUrl);
    /** @type {{ render: boolean } & Partial<Awaited<ReturnType<RenderPlan["decide"]>>>} */
    const decision = tabs.rawOnly
      ? { render: false, reason: "raw-html-only" }
      : isHtml && finalUrlCheck.ok && renderPlan
        ? await renderPlan.decide({ key, finalUrl, html: staticFetch.body, staticFacts })
        : { render: true };
    const renderPending =
      isHtml && finalUrlCheck.ok && decision.render ? (finalUrl === url && early) || renderAt(finalUrl) : null;
    let renderedFacts = null;
    try {
      renderedFacts = renderPending ? await renderPending : null;
    } finally {
      decision.settle?.(
        renderedFacts ? (changedByJavaScript(staticFacts, renderedFacts) ? "changed" : "same") : "failed"
      );
    }
    const renderPrivateDnsBlocked = Boolean(renderPending) && !renderedFacts;
    const safeToRender = finalUrlCheck.ok && !renderPrivateDnsBlocked;
    const rendered = renderedFacts || staticFacts;
    const rawUnavailable = rawHtmlUnavailable(staticFetch, staticFacts, renderedFacts);

    const headerCanonical = rawUnavailable
      ? ""
      : canonicalHeader(headerValue(staticFetch.headers, "link"), finalUrl)[0];
    if (headerCanonical)
      for (const facts of new Set([staticFacts, renderedFacts].filter(Boolean)))
        if (!facts.canonical) Object.assign(facts, { canonical: headerCanonical, canonicalFromHeader: true });
    const pageStatic = rawUnavailable ? rawStandIn(renderedFacts) : staticFacts;
    const resourceWaterfall = buildResourceWaterfall({ url, finalUrl, rendered });
    const schemaProblems = structuredDataProblems([
      ...(rendered.schemaJson || staticFacts.schemaJson || []),
      ...(staticFacts.inlineSchemaJson || [])
    ]);
    const merchantGaps = merchantListingGaps(rendered.schemaJson || staticFacts.schemaJson || []);
    const orgSameAs = organizationSameAs(rendered.schemaJson || staticFacts.schemaJson || []);
    const storeFacts = storeMarkupFacts(rendered.schemaJson || staticFacts.schemaJson || []);
    const pageVerticalFacts = isHtml
      ? verticalFacts(rendered.schemaJson || staticFacts.schemaJson || [], {
          html: staticFetch.body || "",
          bodyText: rendered.bodyText || staticFacts.bodyText || ""
        })
      : null;
    const policyHits =
      isHtml && policyRules.length
        ? matchContentPolicy(
            policyRules,
            `${decodeEntities(stripTags(stripRawTextBlocks(String(staticFetch.body || "").slice(0, 2_000_000))))} ${renderedFacts?.bodyText || ""}`.replace(
              /\s+/g,
              " "
            ),
            finalUrl
          )
        : null;
    const personalData = isHtml
      ? findPersonalData(
          `${decodeEntities(stripTags(stripRawTextBlocks(String(staticFetch.body || "").slice(0, 2_000_000))))} ${renderedFacts?.bodyText || ""}`,
          {
            links: tagsNamed(staticFetch.body, "a")
              .map((tag) => attr(tag, "href"))
              .filter((href) => /^(?:mailto|tel):/i.test(href || ""))
          }
        )
      : null;
    const pageSchemaNodes = schemaNodes(rendered.schemaJson || staticFacts.schemaJson || []);
    const schemaArticle = articleMeta(pageSchemaNodes);
    const qualitySchema = qualitySchemaFacts(pageSchemaNodes);
    const localSchema = localBusinessSchema(pageSchemaNodes);
    const pageCarousel = isHtml ? carouselFacts(pageSchemaNodes) : null;
    const rawSchema = rendered.schemaJson || staticFacts.schemaJson || [];
    const agentSchema = { signals: agentSchemaSignals(rawSchema), org: orgSchemaFacts(rawSchema) };
    const schemaFacts = isHtml
      ? {
          vocab: schemaVocabProblems(rawSchema),
          entityNames: entityNames(pageSchemaNodes),
          entityAliases: entityAliases(pageSchemaNodes),
          brand: brandMarkupFacts(rawSchema, finalUrl),
          retired: [...retiredMarkup(staticFacts.schemaJson || rendered.schemaJson || [])]
        }
      : null;
    delete staticFacts.schemaJson;
    delete staticFacts.inlineSchemaJson;
    delete rendered.schemaJson;

    const extraction = rendered.extraction || null;
    delete rendered.extraction;
    const assets = assetSummary(rendered, finalUrl);
    const leftoverCode = leftoverAppCode(rendered);
    const brokenAssets = brokenPageAssets(rendered);
    const storeLegal = isHtml
      ? storeLegalFacts({
          html: staticFetch.body || "",
          bodyText: rendered.bodyText || staticFacts.bodyText || "",
          lang: rendered.lang || staticFacts.lang || "",
          links: rendered.links || staticFacts.links || []
        })
      : null;
    delete rendered.assetHeaders;
    const builtByScript = renderedFacts && (renderedFacts.wordCount || 0) > (staticFacts.wordCount || 0) * 2 + 50;
    const buyingHtml = renderedFacts?.buyingMarkup || (builtByScript ? "" : staticFetch.body || "");
    const buying = isHtml && buyingHtml ? buyingPageFacts(buyingHtml, finalUrl, { now: clock.now() }) : null;
    if (renderedFacts) delete renderedFacts.buyingMarkup;

    return {
      url,
      finalUrl,
      ...(extraction ? { extraction } : {}),
      ...(assets ? { assetSummary: assets } : {}),
      ...(merchantGaps.length ? { merchantGaps } : {}),
      ...(orgSameAs ? { orgSameAs } : {}),
      ...(localSchema ? { localSchema } : {}),
      ...(agentSchema.signals.length || Object.keys(agentSchema.org).length ? { agentSchema } : {}),
      ...(storeFacts ? { storeFacts } : {}),
      ...(pageCarousel?.lists.length || pageCarousel?.entities.length ? { carouselFacts: pageCarousel } : {}),
      ...(pageVerticalFacts ? { verticalFacts: pageVerticalFacts } : {}),
      ...(leftoverCode ? { leftoverCode } : {}),
      ...(brokenAssets.length ? { brokenAssets } : {}),
      ...(schemaFacts ? { schemaFacts } : {}),
      ...(storeLegal ? { storeLegal } : {}),
      ...(buying ? { buying } : {}),
      redirected: crawlKey(finalUrl) !== crawlKey(url),
      renderMode: renderedFacts ? "rendered" : "raw",
      ...(decision.reason ? { renderReason: decision.reason } : {}),
      ...(decision.template && !decision.render ? { renderTemplate: decision.template } : {}),
      renderSkippedReason:
        isHtml && !safeToRender
          ? renderPrivateDnsBlocked
            ? "This URL points at a private or internal address and cannot be audited."
            : finalUrlCheck.error || "Final URL left the audited origin."
          : "",
      status: rawUnavailable ? renderedFacts.status : staticFetch.status,
      ok: rawUnavailable ? true : staticFetch.ok,
      ...(rawUnavailable ? { rawUnavailable } : {}),
      ...(/ bot check /.test(rawUnavailable) ? { plainWall: wallFingerprint(staticFetch) } : {}),
      contentType: staticFetch.contentType,
      headers: rawUnavailable ? {} : staticFetch.headers,
      redirectChain: rawUnavailable ? [] : staticFetch.redirectChain,
      responseTimeMs: staticFetch.responseTimeMs || null,
      transferSize: rawUnavailable ? null : staticFetch.contentLength || byteLength(staticFetch.body),
      htmlBytes: rawUnavailable ? null : staticFetch.htmlBytes || null,
      isHtml,
      static: pageStatic,
      rendered,
      linkChecks: [],
      imageChecks: [],
      canonicalCheck: null,
      resourceWaterfall,
      schemaProblems,
      schemaArticle,
      qualitySchema,
      ...(policyHits ? { policyHits } : {}),
      ...(personalData && (personalData.emails || personalData.phones || personalData.ids.length)
        ? { personalData }
        : {})
    };
  }

  return { crawlSite, inspectPage, launchAuditBrowser, openRenderSession };
}
