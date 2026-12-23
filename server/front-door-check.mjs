/** @file Checks the site through a front door (the Pages project, or the live domain after the cutover).
 * Usage: node server/front-door-check.mjs <base URL> [--pages]
 * With --pages every answer must carry the front door's x-front-door: pages header.
 * Prints one line per check and exits 1 when any fails. Prints no cookie or header values.
 */
import { pathToFileURL } from "node:url";
import { checkHealth, checkPage } from "./smoke-production.mjs";

const CANONICAL_ORIGIN = "https://seofixkit.com";

/** @param {string} message @returns {never} */
function fail(message) {
  throw new Error(message);
}

/** @param {Response} response @param {boolean} pages */
function frontDoor(response, pages) {
  if (pages && response.headers.get("x-front-door") !== "pages")
    fail("answer did not come through the Pages front door");
}

/** @param {{ base: string, fetcher: typeof fetch, pages: boolean }} options */
export async function checkEdge({ base, fetcher, pages }) {
  const response = await fetcher(`${base}/api/edge-check`, { headers: { "cache-control": "no-cache" } });
  frontDoor(response, pages);
  if (response.status !== 200) fail(`/api/edge-check answered HTTP ${response.status}`);
  const seen = await response.json();
  const host = new URL(base).hostname;
  if (seen.host !== host) fail(`Worker saw host ${seen.host}, expected ${host}`);
  if (seen.https !== true) fail("Worker saw a plain http URL");
  if (!seen.country) fail("Worker saw no visitor country");
  if (seen.clientIp !== true) fail("Worker saw no client IP");
  return `host ${seen.host}, country ${seen.country}, data centre ${seen.colo || "unknown"}`;
}

/** @param {{ base: string, fetcher: typeof fetch, pages: boolean }} options */
export async function checkCrawlFiles({ base, fetcher, pages }) {
  const robots = await fetcher(`${base}/robots.txt`);
  frontDoor(robots, pages);
  const robotsText = await robots.text();
  if (robots.status !== 200 || !/sitemap:/i.test(robotsText)) fail(`/robots.txt answered HTTP ${robots.status}`);
  const sitemap = await fetcher(`${base}/sitemap.xml`);
  frontDoor(sitemap, pages);
  const sitemapText = await sitemap.text();
  if (sitemap.status !== 200 || (!sitemapText.includes("<urlset") && !sitemapText.includes("<sitemapindex")))
    fail(`/sitemap.xml answered HTTP ${sitemap.status} without a sitemap`);
  const own = new URL(base).origin;
  if (!sitemapText.includes(`<loc>${CANONICAL_ORIGIN}/`) && !sitemapText.includes(`<loc>${own}/`))
    fail(`sitemap URLs start with neither ${CANONICAL_ORIGIN} nor ${own}`);
  return "robots.txt and sitemap.xml answer";
}

/** @param {{ base: string, fetcher: typeof fetch, pages: boolean }} options */
export async function checkCanonical({ base, fetcher, pages }) {
  for (const path of ["/", "/pricing"]) {
    const response = await fetcher(`${base}${path}`);
    frontDoor(response, pages);
    const html = await response.text();
    if (response.status !== 200) fail(`${path} answered HTTP ${response.status}`);
    const canonical = html.match(/<link[^>]+rel="canonical"[^>]+href="([^"]+)"/i)?.[1] || "";
    const origin = URL.parse(canonical)?.origin;
    if (origin !== CANONICAL_ORIGIN && origin !== new URL(base).origin)
      fail(`${path} canonical is ${canonical || "missing"}`);
  }
  return `canonicals point at ${CANONICAL_ORIGIN} or the checked host`;
}

/** @param {{ base: string, fetcher: typeof fetch, pages: boolean }} options */
export async function checkSignIn({ base, fetcher, pages }) {
  const response = await fetcher(`${base}/beta`, { redirect: "manual" });
  frontDoor(response, pages);
  if (response.status >= 500) fail(`/beta answered HTTP ${response.status}`);
  const cookies = response.headers.getSetCookie?.() || [];
  const loose = cookies.filter((cookie) => !/;\s*secure/i.test(cookie));
  if (loose.length) fail(`${loose.length} cookie(s) set without Secure`);
  const location = response.headers.get("location") || "";
  if (location && /^https?:\/\//i.test(location) && new URL(location).hostname !== new URL(base).hostname)
    fail(`/beta sends visitors to another host (${new URL(location).hostname})`);
  return `/beta answers HTTP ${response.status}, ${cookies.length} cookie(s), all Secure`;
}

/** @description Asks again, up to three times, when the edge answers 5xx or the request fails: a new Pages deploy
 * answers 522 for its first minute or two.
 * @param {typeof fetch} fetcher
 * @param {number} retryMs
 * @returns {typeof fetch}
 */
export function retrying(fetcher, retryMs) {
  return async (url, init) => {
    for (let attempt = 1; ; attempt += 1) {
      try {
        const response = await fetcher(url, init);
        if (response.status < 500 || attempt === 3) return response;
      } catch (error) {
        if (attempt === 3) throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, retryMs * attempt));
    }
  };
}

/** @param {string} base @param {{ pages?: boolean, fetcher?: typeof fetch, retryMs?: number }} [options] */
export async function runFrontDoorChecks(base, { pages = false, fetcher = fetch, retryMs = 15_000 } = {}) {
  const clean = base.replace(/\/+$/, "");
  const options = { base: clean, fetcher: retrying(fetcher, retryMs), pages };
  const checks = [
    ["what the Worker sees", checkEdge],
    ["health and webhook self-test", checkHealth],
    ["check page", checkPage],
    ["robots and sitemap", checkCrawlFiles],
    ["canonical tags", checkCanonical],
    ["sign-in page and cookies", checkSignIn]
  ];
  let failed = 0;
  for (const [label, check] of checks) {
    try {
      console.log(`ok   ${label}: ${await check(options)}`);
    } catch (error) {
      failed += 1;
      console.log(`FAIL ${label}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return failed;
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const base = process.argv[2];
  if (!base) fail("Usage: node server/front-door-check.mjs <base URL> [--pages]");
  const failed = await runFrontDoorChecks(base, { pages: process.argv.includes("--pages") });
  process.exit(failed ? 1 : 0);
}
