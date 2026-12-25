/** @description Crawl plumbing the audit engine shares: reading capped response bodies, robots.txt politeness and crawl delay, sitemap discovery, the browser tab pool, cached host checks and the section-spread page picker. */
import { isBotWall } from "../bot-walls.js";
import { browserLooksDead } from "../failure-modes.js";
import { sitemapLocationsFromRobots } from "../crawl-inventory.js";
import { robotsRules, robotsUnreachable } from "../site-audit-rules.js";
import { safeOrigin } from "../url.js";
import { decodeHtmlBytes } from "./static-facts.js";
import { sitemapLooksHtml } from "./page-helpers.js";

export const CRAWLER_AGENT = "SEOFixKit";

const MAX_CRAWL_DELAY_MS = 10_000;

/** @typedef {import("./types").FetchedText} FetchedText */
/** @typedef {import("../site-audit-rules.js").RobotsRules & { getCrawlDelay?(ua?: string): number | undefined }} CrawlRules */
/** @typedef {{ close?(): unknown, isConnected?(): boolean, connected?: boolean } | null | undefined} PooledBrowser */
/** @typedef {{ index: number, url: string }} SpreadSlot */
/** @typedef {{ head: number, queue: string[], replaceable: (url: string) => boolean }} SpreadCrawl */

/** @param {B | Promise<B>} browser the open browser, or its launch still under way @param {number} size how many tabs may run at once @param {{ relaunch?: (() => B | Promise<B>) | null }} [options] @template {PooledBrowser} B */
export function createTabPool(browser, size, { relaunch = null } = {}) {
  let active = 0;
  /** @type {((value?: unknown) => void)[]} */
  const waiting = [];
  let current = Promise.resolve(browser);
  const launched = [current];
  let relaunched = false;
  /** @type {unknown} */
  let lost = null;
  /** @param {unknown} cause */
  const goneError = (cause) =>
    Object.assign(new Error("The audit browser stopped responding, so the crawl stopped early."), {
      code: "BROWSER_GONE",
      cause
    });
  /** @type {Set<B>} */
  const handled = new Set();
  /** @param {B} deadBrowser @param {unknown} cause */
  const recover = async (deadBrowser, cause) => {
    if (lost) return false;
    if (handled.has(deadBrowser)) {
      await current.catch(() => null);
      return !lost;
    }
    handled.add(deadBrowser);
    if (relaunched || typeof relaunch !== "function") {
      lost = cause;
      return false;
    }
    relaunched = true;
    Promise.resolve(deadBrowser?.close?.()).catch(() => {});
    current = /** @type {Promise<Awaited<B>>} */ (Promise.resolve().then(relaunch));
    launched.push(current);
    try {
      await current;
      return true;
    } catch (error) {
      lost = error;
      return false;
    }
  };
  /** @param {(browser: B) => T | Promise<T>} task @param {boolean} retried @returns {Promise<T>} @template T */
  const attempt = async (task, retried) => {
    if (lost) throw goneError(lost);
    const opened = await current;
    try {
      return await task(opened);
    } catch (error) {
      if (!browserLooksDead(opened, error)) throw error;
      if (!retried && (await recover(opened, error))) return attempt(task, true);
      throw goneError(lost || error);
    }
  };
  return {
    size,
    get lost() {
      return Boolean(lost);
    },
    /** @param {(browser: B) => T | Promise<T>} task @returns {Promise<T>} @template T */
    async run(task) {
      if (active < size) active += 1;
      else await new Promise((resolve) => waiting.push(resolve));
      try {
        return await attempt(task, false);
      } finally {
        const next = waiting.shift();
        if (next) next();
        else active -= 1;
      }
    },
    close: () =>
      Promise.allSettled(launched.map((pending) => pending.then((opened) => opened?.close?.()))).then(() => {})
  };
}

const ROBOTS_BODY_LIMIT = 64_000;

/** @param {FetchedText | null | undefined} robots */
export function robotsBodyForFixes(robots) {
  if (!robots?.ok || typeof robots.body !== "string" || robots.body.length > ROBOTS_BODY_LIMIT) return null;
  if (isBotWall(robots) || /^\s*</.test(robots.body)) return null;
  return { url: robots.url || "", body: robots.body };
}

export const SITEMAP_PROBE_PATHS = [
  "/sitemap.xml",
  "/sitemap_index.xml",
  "/sitemap-index.xml",
  "/wp-sitemap.xml",
  "/sitemap-0.xml"
];

/** @param {FetchedText | null | undefined} response */
const isSitemapResponse = (response) =>
  Boolean(response?.ok) && /<(?:urlset|sitemapindex)\b/i.test(String(response?.body || "").slice(0, 20_000));

/** @param {string} origin @param {FetchedText | null | Promise<FetchedText | null>} robotsPending @param {(url: string) => Promise<FetchedText>} fetchText */
export async function discoverSitemap(origin, robotsPending, fetchText) {
  const first = await fetchText(`${origin}/sitemap.xml`);
  if (first.ok && !sitemapLooksHtml(first)) return first;
  const robots = await Promise.resolve(robotsPending).catch(() => null);
  const listed = sitemapLocationsFromRobots(robots?.ok ? robots.body : "").filter((url) => safeOrigin(url) === origin);
  const candidates = [...new Set([...listed, ...SITEMAP_PROBE_PATHS.slice(1).map((path) => `${origin}${path}`)])].slice(
    0,
    8
  );
  const probed = [`${origin}/sitemap.xml`];
  for (const url of candidates) {
    probed.push(url);
    const response = await fetchText(url);
    if (isSitemapResponse(response)) return { ...response, url: response.url || url, probed };
  }
  return { ...first, probed };
}

/** @param {FetchedText | null | undefined} robots */
export function robotsStatusText(robots) {
  const status = Number(robots?.status) || 0;
  return status ? `GET /robots.txt returned HTTP ${status}` : "GET /robots.txt got no response";
}

/** @param {FetchedText | null | Promise<FetchedText | null>} robotsPending @param {string} [agent] */
export function createCrawlPolicy(robotsPending, agent = CRAWLER_AGENT) {
  /** @type {CrawlRules | null} */
  let rules = null;
  let unreachable = false;
  let known = false;
  let nextRequestAt = 0;
  const ready = Promise.resolve(robotsPending)
    .then((robots) => {
      unreachable = robotsUnreachable(robots);
      rules = robotsRules(robots);
    })
    .catch(() => (unreachable = true))
    .finally(() => (known = true));
  return {
    ready,
    known: () => known,
    /** @param {string} href */
    allows: (href) => !unreachable && (!rules || rules.isAllowed(href, agent) !== false),
    async polite() {
      if (!known) await ready;
      const delayMs = Math.min(Number(rules?.getCrawlDelay?.(agent)) * 1000 || 0, MAX_CRAWL_DELAY_MS);
      if (!(delayMs > 0)) return;
      const now = Date.now();
      const wait = Math.max(0, nextRequestAt - now);
      nextRequestAt = Math.max(now, nextRequestAt) + delayMs;
      if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
    }
  };
}

/** @param {(hostname: string) => T | Promise<T>} check @param {number} ttlMs @template T */
export function cachedHostCheck(check, ttlMs) {
  /** @type {Map<string, { answer: Promise<T>, expiresAt: number }>} */
  const answers = new Map();
  /** @param {string} hostname */
  return (hostname) => {
    const key = String(hostname || "").toLowerCase();
    const now = Date.now();
    const cached = answers.get(key);
    if (cached && cached.expiresAt > now) return cached.answer;
    const answer = Promise.resolve()
      .then(() => check(hostname))
      .catch((error) => {
        answers.delete(key);
        throw error;
      });
    answers.set(key, { answer, expiresAt: now + ttlMs });
    return answer;
  };
}

const SPREAD_SCAN = 32;

/** @param {{ url?: string, finalUrl?: string }[]} [pages] @param {string[]} [queue] @param {number} [head] */
export function sectionSpread(pages = [], queue = [], head = 0) {
  /** @type {Map<string, number>} */
  const counts = new Map();
  /** @type {Map<string, SpreadSlot[]>} */
  const waiting = new Map();
  let biggest = "";
  /** @param {string} section @param {number} by */
  const bump = (section, by) => {
    const count = (counts.get(section) || 0) + by;
    counts.set(section, count);
    if (by > 0 && count > (counts.get(biggest) || 0)) biggest = section;
  };
  /** @param {string} url @param {number} index */
  const add = (url, index) => {
    const section = pathSection(url);
    bump(section, 1);
    if (index >= head) {
      if (!waiting.has(section)) waiting.set(section, []);
      /** @type {SpreadSlot[]} */ (waiting.get(section)).push({ index, url });
    }
  };
  for (const page of pages) bump(pathSection(page.url || page.finalUrl), 1);
  queue.forEach((url, index) => index >= head && add(url, index));
  /** @param {string} section @param {SpreadCrawl} crawl */
  const freeSlot = (section, { head: from, queue: list, replaceable }) => {
    const slots = waiting.get(section) || [];
    for (let at = slots.length - 1; at >= 0 && at >= slots.length - SPREAD_SCAN; at -= 1) {
      const slot = slots[at];
      if (slot.index < from || list[slot.index] !== slot.url) {
        slots.splice(at, 1);
        continue;
      }
      if (replaceable(slot.url)) return { ...slot, at };
    }
    return null;
  };
  /** @param {string} url @param {SpreadCrawl} crawl */
  const swapIn = (url, crawl) => {
    const section = pathSection(url);
    const own = counts.get(section) || 0;
    if (own + 1 >= (counts.get(biggest) || 0)) return -1;
    let victim = "";
    let slot = freeSlot(biggest, crawl);
    if (slot) victim = biggest;
    else
      for (const [name, count] of counts) {
        if (count <= own + 1 || (victim && count <= (counts.get(victim) || 0))) continue;
        const free = freeSlot(name, crawl);
        if (free) {
          victim = name;
          slot = free;
        }
      }
    if (!slot) return -1;
    /** @type {SpreadSlot[]} */ (waiting.get(victim)).splice(slot.at, 1);
    bump(victim, -1);
    if (victim === biggest) for (const [name, count] of counts) if (count > (counts.get(biggest) || 0)) biggest = name;
    add(url, slot.index);
    return slot.index;
  };
  return { add, swapIn, counts };
}

export const pathSection = (url = "") => {
  try {
    const segments = new URL(url).pathname.split("/").filter(Boolean);
    return segments.length > 1 ? segments[0] : `/${segments[0] || ""}`;
  } catch {
    return url;
  }
};

/** @param {unknown} value */
export function byteLength(value) {
  return new TextEncoder().encode(String(value || "")).length;
}

/** @param {Response} response a binary response
 * @param {number} maxBytes how much of its start to keep
 * @returns {Promise<{ text: string, bytes: number, head: Uint8Array }>} its first bytes; the rest is not downloaded
 */
export async function readBytesLimited(response, maxBytes) {
  if (!response.body) return { text: "", bytes: 0, head: new Uint8Array(0) };
  const reader = response.body.getReader();
  const head = new Uint8Array(maxBytes);
  let kept = 0;
  while (kept < maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    const take = value.subarray(0, maxBytes - kept);
    head.set(take, kept);
    kept += take.byteLength;
  }
  if (kept >= maxBytes) await reader.cancel("enough bytes").catch(() => {});
  return { text: "", bytes: kept, head: head.subarray(0, kept) };
}

/** @param {Response} response @param {number} maxBytes how much of the body to keep @param {number} [countUpTo] how far to keep counting bytes before giving up */
export async function readTextLimited(response, maxBytes, countUpTo = maxBytes) {
  if (!response.body) return { text: "", bytes: 0 };
  const reader = response.body.getReader();
  /** @type {Uint8Array[]} */
  const chunks = [];
  let total = 0;
  let kept = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (kept < maxBytes) {
      chunks.push(value);
      kept += value.byteLength;
    }
    if (total > countUpTo) {
      await reader.cancel("HTML byte limit exceeded");
      break;
    }
  }

  const merged = new Uint8Array(Math.min(kept, maxBytes));
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk.slice(0, Math.max(0, merged.length - offset)), offset);
    offset += chunk.byteLength;
    if (offset >= merged.length) break;
  }
  return { text: decodeHtmlBytes(merged, response.headers?.get?.("content-type") || ""), bytes: total };
}
