/** @description Renders one page in a browser tab for the audit: it guards which requests the tab may make, tracks network activity until the page settles, reads the page facts, the TLS details and script main-thread time, and runs accessibility checks and custom extraction. */
import { publicAuditUrlStatus } from "../audit-basics.js";
import { runAxe } from "../axe-rules.js";
import { runPageExtraction } from "../custom-extraction.js";
import { NETWORK_BUSY_REQUESTS, NETWORK_IDLE_WAIT_MS } from "./limits.js";
import { pageFacts, phoneFirstScreenFacts, waitForQuietDom } from "./page-facts.browser.js";

const NETWORK_QUIET_MS = 500;

// upstream: https://developer.chrome.com/docs/web-platform/long-animation-frames — Long Animation Frame entries (buffered) attribute main-thread script time to each script's source URL.
/** @param {import("./types").BrowserTab} page @returns {Promise<{ url: string; ms: number }[]>} */
async function scriptMainThreadTime(page) {
  const rows = await page
    .evaluate(
      (/** @type {number} */ waitMs) =>
        new Promise((resolve) => {
          /** @type {Map<string, number>} */
          const totals = new Map();
          /** @param {any[]} entries */
          const add = (entries) => {
            for (const frame of entries || [])
              for (const script of frame.scripts || []) {
                const source = String(script.sourceURL || "");
                if (!/^https?:/.test(source)) continue;
                totals.set(source, (totals.get(source) || 0) + Number(script.duration || 0));
              }
          };
          try {
            const observer = new PerformanceObserver((/** @type {any} */ list) => add(list.getEntries()));
            observer.observe({ type: "long-animation-frame", buffered: true });
            setTimeout(() => {
              add(observer.takeRecords());
              observer.disconnect();
              resolve([...totals].map(([url, ms]) => ({ url, ms: Math.round(ms) })));
            }, waitMs);
          } catch {
            resolve([]);
          }
        }),
      80
    )
    .catch(() => []);
  return Array.isArray(rows)
    ? rows
        .filter((row) => row && typeof row.url === "string" && Number(row.ms) > 0)
        .sort((a, b) => b.ms - a.ms)
        .slice(0, 40)
    : [];
}

const HOME_PATH = /^\/(?:index\.html?|home|[a-z]{2}(?:-[a-z]{2})?)?\/?$/i;
const PHONE_SCREEN = { width: 390, height: 844 };

/** @description Resizes the tab to a phone screen and reads the home page's first screen there, last, so the other facts stay at the desktop size. Puppeteer tabs resize with setViewport and Playwright tabs with setViewportSize. Other pages, and tabs that can't resize, return null.
 * @param {import("./types").BrowserTab} page @param {string} url */
async function phoneScreen(page, url) {
  const resize = page.setViewport?.bind(page) || page.setViewportSize?.bind(page);
  if (!resize || !HOME_PATH.test(new URL(url).pathname)) return null;
  try {
    await resize(PHONE_SCREEN);
    await page.evaluate(waitForQuietDom, { quietMs: 150, maxMs: 1000 }).catch(() => false);
    return await page.evaluate(phoneFirstScreenFacts);
  } catch {
    return null;
  }
}

/** @description Opens a new tab, renders `url` until the network and DOM settle, and returns the page facts, timings, TLS details, script main-thread time, accessibility results and custom extraction. The tab is always closed.
 * @param {import("./types").AuditBrowser} browser The browser to open the tab in.
 * @param {string} url The page to render.
 * @param {{ clock?: { now(): number }, navigationTimeoutMs?: number, extractionRules?: import("../custom-extraction.js").ExtractionRule[], axeSource?: string | null, urlGuard?: import("./types").UrlGuard, privateDnsGuard?: import("./types").PrivateDnsGuard | null }} [options]
 */
export async function extractRenderedFacts(browser, url, options = {}) {
  const clock = options.clock || SYSTEM_CLOCK;
  const page = await browser.newPage();
  const started = clock.now();

  try {
    const network = trackRequests(page);
    await installRenderRequestGuard(page, options);

    // upstream: https://chromedevtools.github.io/devtools-protocol/tot/Page/#event-lifecycleEvent — networkAlmostIdle is at most 2 requests in flight for 500ms; beacons, polling and chat widgets keep a request or two open, so waiting for zero would hold every such page to the ceiling.
    const navigationTimeoutMs = Number(options.navigationTimeoutMs) > 0 ? Number(options.navigationTimeoutMs) : 25_000;
    let loadSettled = true;
    let response;
    try {
      response = await page.goto(url, {
        waitUntil: "load",
        timeout: navigationTimeoutMs
      });
      loadSettled = await waitForNetworkAlmostIdle(page, network, NETWORK_IDLE_WAIT_MS);
    } catch (navigationError) {
      if (!/timeout/i.test(String(/** @type {any} */ (navigationError)?.message || ""))) throw navigationError;
      loadSettled = false;
      if (network) network.tracker.documents = 0;
      response = await page.goto(url, {
        waitUntil: "domcontentloaded",
        timeout: navigationTimeoutMs
      });
    }
    await waitForDomQuiet(page);

    const facts = await page.evaluate(pageFacts);

    const extraction = await runPageExtraction(page, options.extractionRules);
    const scriptMainThread = await scriptMainThreadTime(page);
    const loadDurationMs = clock.now() - started;
    const axe = await runAxe(page, options.axeSource);
    const phoneFirstScreen = await phoneScreen(page, url);

    return {
      ...facts,
      ...(extraction ? { extraction } : {}),
      ...(axe ? { axe } : {}),
      ...(phoneFirstScreen ? { phoneFirstScreen } : {}),
      ...(scriptMainThread.length ? { scriptMainThread } : {}),
      status: response?.status() || null,
      tls: await tlsDetails(response),
      assetHeaders: network?.assets || [],
      ...(network ? { documentLoads: network.tracker.documents } : {}),
      ...(network?.errors?.length && facts.domHygiene
        ? { domHygiene: { ...facts.domHygiene, jsErrors: network.errors.slice(0, 3) } }
        : {}),
      loadSettled,
      loadDurationMs
    };
  } finally {
    await page.close();
  }
}

/** @param {import("./types").BrowserResponse | null | undefined} response */
async function tlsDetails(response) {
  try {
    const details = await response?.securityDetails?.();
    if (!details) return null;
    /** @param {string} key */
    const read = (key) => (typeof details[key] === "function" ? details[key]() : details[key]);
    return {
      validTo: Number(read("validTo")) || null,
      protocol: String(read("protocol") || ""),
      issuer: String(read("issuer") || "")
    };
  } catch {
    return null;
  }
}

/** @param {import("./types").BrowserRequest} request */
function isMainDocumentLoad(request) {
  try {
    return Boolean(
      request.resourceType?.() === "document" &&
      request.isNavigationRequest?.() &&
      !request.frame?.()?.parentFrame?.() &&
      !request.redirectedFrom?.() &&
      !request.redirectChain?.()?.length
    );
  } catch {
    return false;
  }
}

/** @param {import("./types").BrowserTab} page */
function trackRequests(page) {
  if (typeof page.on !== "function") return null;
  /** @type {Set<import("./types").BrowserRequest>} */
  const inFlight = new Set();
  /** @type {Set<() => void>} */
  const listeners = new Set();
  const changed = () => listeners.forEach((listener) => listener());
  const tracker = { documents: 0 };
  page.on("request", (request) => {
    inFlight.add(request);
    if (isMainDocumentLoad(request)) tracker.documents += 1;
    changed();
  });
  /** @type {import("./types").AssetHeader[]} */
  const assets = [];
  page.on("response", (response) => {
    try {
      const type = response.request?.()?.resourceType?.() || "";
      if (assets.length >= 60 || !["script", "stylesheet", "image", "font"].includes(type)) return;
      const headers = response.headers?.() || {};
      assets.push({
        url: response.url(),
        type,
        status: response.status(),
        cacheControl: String(headers["cache-control"] || ""),
        contentEncoding: String(headers["content-encoding"] || ""),
        contentLength: Number(headers["content-length"]) || 0
      });
    } catch {
      return;
    }
  });
  /** @type {string[]} */
  const errors = [];
  page.on("pageerror", (error) => {
    if (errors.length < 5)
      errors.push(
        String(/** @type {any} */ (error)?.message || error)
          .split("\n")[0]
          .slice(0, 160)
      );
  });
  for (const event of /** @type {const} */ (["requestfinished", "requestfailed"])) {
    page.on(event, (request) => {
      inFlight.delete(request);
      changed();
    });
  }
  return { inFlight, listeners, assets, errors, tracker };
}

/** @param {import("./types").BrowserTab} page @param {ReturnType<typeof trackRequests>} network @param {number} timeoutMs @returns {Promise<boolean>} */
async function waitForNetworkAlmostIdle(page, network, timeoutMs) {
  if (!network) {
    if (typeof page.waitForNetworkIdle !== "function") return true;
    return page.waitForNetworkIdle({ idleTime: NETWORK_QUIET_MS, timeout: timeoutMs }).then(
      () => true,
      () => false
    );
  }
  return new Promise((resolve) => {
    /** @type {ReturnType<typeof setTimeout> | null} */
    let quiet = null;
    /** @param {boolean} settled */
    const finish = (settled) => {
      if (quiet) clearTimeout(quiet);
      clearTimeout(ceiling);
      network.listeners.delete(check);
      resolve(settled);
    };
    const check = () => {
      if (network.inFlight.size > NETWORK_BUSY_REQUESTS) {
        if (quiet) clearTimeout(quiet);
        quiet = null;
      } else if (!quiet) {
        quiet = setTimeout(() => finish(true), NETWORK_QUIET_MS);
      }
    };
    const ceiling = setTimeout(() => finish(false), timeoutMs);
    network.listeners.add(check);
    check();
  });
}

/** @param {import("./types").BrowserTab} page */
async function waitForDomQuiet(page) {
  await page.evaluate(waitForQuietDom, { quietMs: 150, maxMs: 1500 }).catch(() => false);
}

/** @description Intercepts every request the tab makes and aborts any that fails the audit's URL guard or resolves to a private address, so a rendered page can't reach internal hosts.
 * @param {import("./types").BrowserTab} page The browser tab.
 * @param {{ urlGuard?: import("./types").UrlGuard, privateDnsGuard?: import("./types").PrivateDnsGuard | null }} [options]
 */
export async function installRenderRequestGuard(page, options = {}) {
  /** @param {import("./types").BrowserRoute | import("./types").BrowserRequest} target @param {import("./types").BrowserRequest | null} request */
  const intercept = async (target, request) => {
    const requestUrl = typeof request?.url === "function" ? request.url() : String(request?.url || "");
    const allowed = await isAllowedRenderRequest(requestUrl, options);
    const action = allowed ? target?.continue : target?.abort;
    if (typeof action === "function") await action.call(target);
  };
  if (typeof page?.route === "function") {
    await page.route("**/*", (route) => intercept(route, typeof route.request === "function" ? route.request() : null));
    return;
  }
  if (typeof page?.setRequestInterception !== "function" || typeof page?.on !== "function") return;
  await page.setRequestInterception(true);
  page.on("request", (request) => intercept(request, request));
}

/** @param {string} [requestUrl] @param {{ urlGuard?: import("./types").UrlGuard, privateDnsGuard?: import("./types").PrivateDnsGuard | null }} [options] */
async function isAllowedRenderRequest(requestUrl = "", options = {}) {
  let parsed;
  try {
    parsed = new URL(requestUrl);
  } catch {
    return false;
  }
  if (!["http:", "https:"].includes(parsed.protocol)) return ["about:", "blob:", "data:"].includes(parsed.protocol);
  const status =
    typeof options.urlGuard === "function" ? options.urlGuard(parsed.href) : publicAuditUrlStatus(parsed.href);
  return status.ok && !(options.privateDnsGuard && (await options.privateDnsGuard(parsed.hostname)));
}

/** @description The wall clock render timings use unless a test passes its own. */
export const SYSTEM_CLOCK = Object.freeze({ now: () => Date.now() });
