import { createHash } from "node:crypto";
import { chromium } from "playwright";
import { createAuditEngine } from "../../shared/audit-engine.js";
import { FIXTURES, SITES } from "./accuracy-corpus.mjs";
import { fakeBrowser, runFixture, startCorpus } from "./accuracy-harness.mjs";

export const PAGE_FACTS_FILE = new URL("../fixtures/page-facts.json", import.meta.url);
const BROWSER_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
export const CHROMIUM_MISSING = "Chromium not installed, run npx playwright install chromium";

/** @description Starts headless Chromium, or fails with one plain message that says how to install it. */
export async function launchChromium() {
  try {
    return await chromium.launch({ headless: true });
  } catch (error) {
    throw new Error(`${CHROMIUM_MISSING}. Cause: ${String(error?.message || error).split("\n")[0]}`, {
      cause: error
    });
  }
}

/** @description Replaces each corpus server's port with its site name, so the facts do not depend on the ports the OS
 * hands out. */
export function placeholders(origins) {
  const byPort = new Map(Object.entries(origins).map(([name, origin]) => [new URL(origin).port, name]));
  return (value) =>
    JSON.parse(
      JSON.stringify(value).replace(/(?:https?:\/\/)?127\.0\.0\.1:(\d+)(?!\d)/g, (match, port) =>
        byPort.has(port) ? `{${byPort.get(port)}}` : match
      )
    );
}

const LONG_TEXT = 2000;

/** @description Stands a long string in for its length and SHA-256, so a page's raw markup still has to match exactly
 * without the fixture holding megabytes of it. */
function digestLongText(value) {
  if (typeof value === "string")
    return value.length > LONG_TEXT
      ? { length: value.length, sha256: createHash("sha256").update(value).digest("hex") }
      : value;
  if (Array.isArray(value)) return value.map(digestLongText);
  if (value && typeof value === "object")
    return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, digestLongText(inner)]));
  return value;
}

/** @description Drops the values that depend on the machine and its timing rather than on the page: the navigation
 * timing numbers, and the resource timing list. Which resources made it into the list before the script ran depends on
 * timing too (a lazy image or a preload can land either side), so only the field names of each are kept. */
export function stableFacts(facts) {
  if (!facts || typeof facts !== "object") return facts;
  const { navigationTiming, resourceTimings, resourceTimingsTotal, ...rest } = facts;
  const fieldsOf = (value) => (value && typeof value === "object" ? Object.keys(value).sort() : value);
  return digestLongText({
    ...rest,
    navigationTiming: fieldsOf(navigationTiming),
    resourceTimings: Array.isArray(resourceTimings)
      ? [...new Set(resourceTimings.map((entry) => JSON.stringify(fieldsOf(entry))))]
          .sort()
          .map((keys) => JSON.parse(keys))
      : resourceTimings,
    resourceTimingsTotal: typeof resourceTimingsTotal
  });
}

/** @description Wraps the accuracy harness's fake browser so that the engine's in-page facts script runs in real
 * Chromium. The fake page still answers navigation, so outcomes match the accuracy corpus; when the engine asks for the
 * page's facts, a real Chromium tab opens the same URL with the same request headers and the engine's own function is
 * passed to that tab's page.evaluate, exactly as in production. Requests to the corpus servers go through and every
 * other host is refused, so nothing leaves the machine. Each page's facts are recorded under its final URL. */
export function chromiumFactsBrowser(browser, origins, recorded) {
  const corpusOrigins = new Set(Object.values(origins));
  const launchFake = fakeBrowser();
  return async () => {
    const fake = await launchFake();
    return {
      ...fake,
      newPage: async () => {
        const fakePage = await fake.newPage();
        let opened = "";
        return {
          ...fakePage,
          async goto(url, options) {
            const response = await fakePage.goto(url, options);
            opened = url;
            return response;
          },
          async evaluate(fn, ...args) {
            if (args.length || typeof fn !== "function" || !opened) return fakePage.evaluate(fn, ...args);
            return renderFacts(browser, corpusOrigins, opened, fn, recorded);
          }
        };
      }
    };
  };
}

const originOf = (url) => {
  try {
    return new URL(url).origin;
  } catch {
    return "";
  }
};

/** @description Opens the page in a fresh tab and runs the engine's function there, once the page has loaded and the
 * network has gone idle, so late images and preloads have settled before the facts are read. Network idle alone can
 * fire while a large page is still being parsed on a busy machine. */
async function renderFacts(browser, corpusOrigins, url, fn, recorded) {
  const context = await factsContext(browser);
  const page = await context.newPage();
  try {
    await page.route("**/*", (route) =>
      corpusOrigins.has(originOf(route.request().url())) ? route.continue() : route.abort()
    );
    await page.goto(url, { waitUntil: "load", timeout: 20_000 });
    await page.waitForLoadState("networkidle", { timeout: 20_000 });
    const facts = await page.evaluate(fn);
    recorded.set(facts.finalUrl, facts);
    return facts;
  } finally {
    await context.close();
  }
}

/** @description Opens a fresh Chromium context that sends the same render header and user agent as the harness's fake
 * browser, so each corpus site serves the tab the page it serves the engine. A fresh context per page means no cached
 * resource hides a resource timing entry. */
export function factsContext(browser) {
  return browser.newContext({ userAgent: BROWSER_UA, extraHTTPHeaders: { "x-fixture-render": "1" } });
}

/** @description Audits every corpus page with the facts script running in real Chromium, and returns each page's facts. */
export async function recordPageFacts() {
  const browser = await launchChromium();
  const corpus = await startCorpus(SITES);
  try {
    const normalise = placeholders(corpus.origins);
    const snapshots = {};
    for (const fixture of FIXTURES)
      snapshots[fixture.name] = await pageFactsFor(browser, corpus.origins, normalise, fixture);
    return snapshots;
  } finally {
    await corpus.close();
    await browser.close();
  }
}

/** @description Audits one corpus page and returns the stable facts of every page the audit rendered, keyed by URL. */
export async function pageFactsFor(browser, origins, normalise, fixture) {
  const recorded = new Map();
  const engine = createAuditEngine({
    launchBrowser: chromiumFactsBrowser(browser, origins, recorded),
    pagespeedDisabled: true,
    allowLocalAudits: true,
    clock: { now: () => Date.UTC(2026, 11, 1), sleep: async () => {} }
  });
  await runFixture(engine, fixture, origins);
  const pages = {};
  for (const url of [...recorded.keys()].sort()) pages[url] = recorded.get(url);
  const normalised = normalise(pages);
  return Object.fromEntries(Object.entries(normalised).map(([url, facts]) => [url, stableFacts(facts)]));
}
