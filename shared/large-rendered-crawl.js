import { hasNoindex } from "./robots-directives.js";
import { CRAWLRAVEN_PUBLIC_CRAWL_PAGES, SELF_SERVE_MAX_CRAWL_PAGES } from "./crawl-depth.js";
import { cleanText } from "./text.js";
import { bareHost, withoutHash } from "./url.js";
import { normalizeHttpUrl } from "./url-safety.js";
import { canonicalHeader } from "./site-signal-rules.js";

/** @typedef {import("./large-crawl-types").LargeCrawlJob} LargeCrawlJob */
/** @typedef {import("./large-crawl-types").LargeCrawlBatch} LargeCrawlBatch */
/** @typedef {import("./large-crawl-types").LargeCrawlFrontierRow} LargeCrawlFrontierRow */
/** @typedef {import("./large-crawl-types").LargeCrawlProof} LargeCrawlProof */
/** @typedef {import("./large-crawl-types").LargeCrawlJobInput} LargeCrawlJobInput */
/** @typedef {import("./large-crawl-types").LargeCrawlBatchInput} LargeCrawlBatchInput */
/** @typedef {import("./large-crawl-types").LargeCrawlFrontierInput} LargeCrawlFrontierInput */
/** @typedef {import("./large-crawl-types").LargeCrawlProofInput} LargeCrawlProofInput */
/** @typedef {import("./large-crawl-types").LargeCrawlIdFactory} LargeCrawlIdFactory */
/** @typedef {import("./large-crawl-types").LargeCrawlRenderedPage} LargeCrawlRenderedPage */
/** @typedef {import("./audit/types").RenderedPageFacts} RenderedPageFacts */

/** @typedef {string | unknown[] | null | undefined} SeedUrlsInput seed URLs as a caller sends them: a list, or text with one per line or comma */

/** @typedef {{ url?: unknown, loc?: unknown, source?: string, discoveredFrom?: string, depth?: number }} CrawlSourceEntry a sitemap, inventory or seed entry. Some lists hold bare URL strings, which have none of these fields, so a read of any of them on a string gives undefined and the caller falls back to the string itself. */

/** @typedef {{ url: string, source: string, discoveredFrom: string }} NormalizedSource */

export const LARGE_RENDERED_CRAWL_TARGET_PAGES = CRAWLRAVEN_PUBLIC_CRAWL_PAGES;
export const LARGE_RENDERED_CRAWL_BATCH_SIZE = SELF_SERVE_MAX_CRAWL_PAGES;
export const LARGE_RENDERED_CRAWL_MAX_RETRIES = 3;
export const LARGE_RENDERED_CRAWL_DEFAULT_CONCURRENCY = 4;
export const LARGE_RENDERED_CRAWL_MAX_CONCURRENCY = 8;
export const LARGE_RENDERED_CRAWL_MIN_DELAY_MS = 250;
export const LARGE_RENDERED_CRAWL_RETENTION_DAYS = 30;

/** @param {{ url?: string | null, targetUrl?: string, target_url?: string, targetPages?: number | null, target_pages?: number, maxPages?: number, max_pages?: number, maxConcurrency?: number | null, max_concurrency?: number, crawlDelayMs?: number | null, crawl_delay_ms?: number, seedUrls?: SeedUrlsInput, seed_urls?: SeedUrlsInput }} [input]
 * @param {string} [targetUrl] */
export function normalizeLargeRenderedCrawlRequest(input = {}, targetUrl = "") {
  const normalizedTarget = normalizeHttpUrl(input.url || input.targetUrl || input.target_url || targetUrl || "");
  const targetHost = bareHost(normalizedTarget);
  const targetPages = clampNumber(
    input.targetPages || input.target_pages || input.maxPages || input.max_pages || LARGE_RENDERED_CRAWL_TARGET_PAGES,
    1,
    LARGE_RENDERED_CRAWL_TARGET_PAGES
  );
  const batchSize = LARGE_RENDERED_CRAWL_BATCH_SIZE;
  const maxConcurrency = clampNumber(
    input.maxConcurrency || input.max_concurrency || LARGE_RENDERED_CRAWL_DEFAULT_CONCURRENCY,
    1,
    LARGE_RENDERED_CRAWL_MAX_CONCURRENCY
  );
  const crawlDelayMs = clampNumber(
    input.crawlDelayMs || input.crawl_delay_ms || LARGE_RENDERED_CRAWL_MIN_DELAY_MS,
    LARGE_RENDERED_CRAWL_MIN_DELAY_MS,
    10_000
  );
  const seedUrls = normalizeSeedUrls(input.seedUrls || input.seed_urls || [], normalizedTarget);

  return {
    ok: Boolean(normalizedTarget && targetHost),
    error: normalizedTarget ? "" : "Enter a valid public website URL.",
    targetUrl: normalizedTarget,
    targetHost,
    targetPages,
    batchSize,
    maxConcurrency,
    crawlDelayMs,
    seedUrls
  };
}

/** @param {{ id?: string, ownerEmail?: string, accessMode?: string, targetUrl?: string, targetPages?: number, batchSize?: number, maxConcurrency?: number, crawlDelayMs?: number, inventoryUrls?: (string | CrawlSourceEntry)[], seedUrls?: SeedUrlsInput, now?: string, idFactory?: LargeCrawlIdFactory }} [options]
 * @returns {{ job: LargeCrawlJob, batches: LargeCrawlBatch[], frontierRows: LargeCrawlFrontierRow[], proofRows: LargeCrawlProof[] }} */
export function createLargeRenderedCrawlJob({
  id = "",
  ownerEmail = "",
  accessMode = "self-serve",
  targetUrl = "",
  targetPages = LARGE_RENDERED_CRAWL_TARGET_PAGES,
  batchSize = LARGE_RENDERED_CRAWL_BATCH_SIZE,
  maxConcurrency = LARGE_RENDERED_CRAWL_DEFAULT_CONCURRENCY,
  crawlDelayMs = LARGE_RENDERED_CRAWL_MIN_DELAY_MS,
  inventoryUrls = [],
  seedUrls = [],
  now = new Date().toISOString(),
  idFactory = defaultIdFactory
} = {}) {
  const normalizedTarget = normalizeHttpUrl(targetUrl);
  const targetHost = bareHost(normalizedTarget);
  const frontier = buildLargeCrawlFrontier({
    jobId: id || idFactory("lcj"),
    targetUrl: normalizedTarget,
    inventoryUrls,
    seedUrls,
    targetPages,
    batchSize,
    now,
    idFactory
  });
  const jobId = frontier.jobId;
  const batches = buildLargeCrawlBatches({
    jobId,
    frontierRows: frontier.rows,
    targetPages,
    batchSize,
    now,
    idFactory
  });

  return {
    job: {
      id: jobId,
      ownerEmail,
      accessMode,
      targetUrl: normalizedTarget,
      targetHost,
      targetPages,
      batchSize,
      maxConcurrency,
      crawlDelayMs,
      maxRetries: LARGE_RENDERED_CRAWL_MAX_RETRIES,
      status: frontier.rows.length ? "queued" : "needs_inventory",
      frontierUrlCount: frontier.rows.length,
      renderedUrlCount: 0,
      failedUrlCount: 0,
      completedBatchCount: 0,
      totalBatchCount: batches.length,
      reportId: "",
      error: frontier.rows.length ? "" : "No crawlable sitemap or seed URLs were available.",
      createdAt: now,
      updatedAt: now,
      startedAt: "",
      completedAt: "",
      expiresAt: isoDaysFromDate(now, LARGE_RENDERED_CRAWL_RETENTION_DAYS)
    },
    batches,
    frontierRows: frontier.rows,
    proofRows: []
  };
}

/** @param {LargeCrawlJobInput} [job] @param {LargeCrawlBatchInput[]} [batches] @param {LargeCrawlFrontierInput[]} [frontierRows] @param {LargeCrawlProofInput[]} [proofRows] */
export function largeRenderedCrawlResponse(job = {}, batches = [], frontierRows = [], proofRows = []) {
  const progress = largeRenderedCrawlProgress(job, batches, frontierRows, proofRows);
  return {
    id: job.id || "",
    status: job.status || "queued",
    targetUrl: job.targetUrl || job.target_url || "",
    targetHost: job.targetHost || job.target_host || "",
    targetPages: Number(job.targetPages || job.target_pages || 0),
    batchSize: Number(job.batchSize || job.batch_size || LARGE_RENDERED_CRAWL_BATCH_SIZE),
    maxConcurrency: Number(job.maxConcurrency || job.max_concurrency || LARGE_RENDERED_CRAWL_DEFAULT_CONCURRENCY),
    crawlDelayMs: Number(job.crawlDelayMs || job.crawl_delay_ms || LARGE_RENDERED_CRAWL_MIN_DELAY_MS),
    maxRetries: Number(job.maxRetries || job.max_retries || LARGE_RENDERED_CRAWL_MAX_RETRIES),
    progress,
    batches: batches.slice(0, 100).map(largeRenderedCrawlBatchResponse),
    sampleFrontier: frontierRows.slice(0, 20).map(largeRenderedCrawlFrontierResponse),
    sampleProof: proofRows.slice(0, 20).map(largeRenderedCrawlProofResponse),
    reportId: job.reportId || "",
    error: job.error || "",
    createdAt: job.createdAt || job.created_at || "",
    updatedAt: job.updatedAt || job.updated_at || "",
    startedAt: job.startedAt || job.started_at || "",
    completedAt: job.completedAt || job.completed_at || "",
    expiresAt: job.expiresAt || job.expires_at || ""
  };
}

/** @param {LargeCrawlJobInput} [job] @param {LargeCrawlBatchInput[]} [batches] @param {LargeCrawlFrontierInput[]} [frontierRows] @param {LargeCrawlProofInput[]} [proofRows] */
export function largeRenderedCrawlProgress(job = {}, batches = [], frontierRows = [], proofRows = []) {
  const totalBatches = Number(job.totalBatchCount || job.total_batch_count || batches.length || 0);
  const completedBatches =
    Number(job.completedBatchCount || job.completed_batch_count || 0) ||
    batches.filter((batch) => batch.status === "completed").length;
  const failedBatches = batches.filter((batch) => batch.status === "failed").length;
  const runningBatches = batches.filter((batch) => batch.status === "running").length;
  const frontierUrlCount = Number(job.frontierUrlCount || job.frontier_url_count || frontierRows.length || 0);
  const renderedUrlCount = Number(job.renderedUrlCount || job.rendered_url_count || 0) || proofRows.length;
  const failedUrlCount =
    Number(job.failedUrlCount || job.failed_url_count || 0) ||
    frontierRows.filter((row) => row.status === "failed").length;
  const pendingUrlCount = Math.max(frontierUrlCount - renderedUrlCount - failedUrlCount, 0);
  const frontierIngestionComplete = ["", "complete"].includes(
    job.frontierIngestionStatus || job.frontier_ingestion_status || "complete"
  );
  const readyToMerge =
    frontierIngestionComplete && frontierUrlCount > 0 && completedBatches === totalBatches && failedBatches === 0;

  return {
    totalBatches,
    completedBatches,
    failedBatches,
    runningBatches,
    queuedBatches: Math.max(totalBatches - completedBatches - failedBatches - runningBatches, 0),
    frontierUrlCount,
    renderedUrlCount,
    failedUrlCount,
    pendingUrlCount,
    renderedPercent: frontierUrlCount ? Math.round((renderedUrlCount / frontierUrlCount) * 100) : 0,
    batchPercent: totalBatches ? Math.round((completedBatches / totalBatches) * 100) : 0,
    readyToMerge,
    canClaim50kRendered: readyToMerge && renderedUrlCount >= LARGE_RENDERED_CRAWL_TARGET_PAGES
  };
}

/** @param {Partial<LargeCrawlJob>} [job] @param {LargeCrawlBatch[]} [batches] sorted in place by batch index @param {string} [now]
 * @returns {{ ok: false, error: string } | { ok: true, job: Partial<LargeCrawlJob>, batch: LargeCrawlBatch }} */
export function claimNextLargeRenderedCrawlBatch(job = {}, batches = [], now = new Date().toISOString()) {
  if (!["queued", "running", "retrying"].includes(job.status || "queued")) {
    return { ok: false, error: "Large crawl job is not runnable." };
  }
  const ordered = batches.sort((a, b) => Number(a.batchIndex || 0) - Number(b.batchIndex || 0));
  const batch =
    ordered.find((item) => item.status === "queued") ||
    ordered.find((item) => item.status === "failed" && Number(item.retryCount || 0) < LARGE_RENDERED_CRAWL_MAX_RETRIES);
  if (!batch) return { ok: false, error: "No runnable batch is available." };
  return {
    ok: true,
    job: { ...job, status: "running", startedAt: job.startedAt || now, updatedAt: now },
    batch: {
      ...batch,
      status: "running",
      retryCount: batch.status === "failed" ? Number(batch.retryCount || 0) + 1 : Number(batch.retryCount || 0),
      leasedAt: now,
      startedAt: batch.startedAt || now,
      updatedAt: now,
      error: ""
    }
  };
}

/** @param {Partial<LargeCrawlJob>} [job] @param {LargeCrawlBatch[]} [batches] @param {LargeCrawlFrontierRow[]} [frontierRows] @param {string} [now] */
export function retryLargeRenderedCrawlFailures(
  job = {},
  batches = [],
  frontierRows = [],
  now = new Date().toISOString()
) {
  const retryableBatches = new Set(
    batches
      .filter((batch) => batch.status === "failed" && Number(batch.retryCount || 0) < LARGE_RENDERED_CRAWL_MAX_RETRIES)
      .map((batch) => batch.id)
  );
  const updatedBatches = batches.map((batch) =>
    retryableBatches.has(batch.id) ? { ...batch, status: "queued", error: "", updatedAt: now } : batch
  );
  const updatedFrontier = frontierRows.map((row) =>
    retryableBatches.has(row.batchId) &&
    row.status === "failed" &&
    Number(row.retryCount || 0) < LARGE_RENDERED_CRAWL_MAX_RETRIES
      ? { ...row, status: "queued", lastError: "", updatedAt: now }
      : row
  );
  return {
    job: { ...job, status: retryableBatches.size ? "queued" : job.status, updatedAt: now },
    batches: updatedBatches,
    frontierRows: updatedFrontier,
    retryableBatchCount: retryableBatches.size
  };
}

/** @param {Partial<LargeCrawlJob>} [job] @param {Partial<LargeCrawlBatch>} [batch] @param {Partial<LargeCrawlFrontierRow>} [frontierRow] @param {LargeCrawlRenderedPage} [page] @param {string} [now]
 * @returns {LargeCrawlProof} */
export function largeRenderedCrawlProofFromPage(
  job = {},
  batch = {},
  frontierRow = {},
  page = {},
  now = new Date().toISOString()
) {
  const rendered = /** @type {RenderedPageFacts} */ (page.rendered || page.static || {});
  const canonical =
    rendered.canonical || canonicalHeader(page.headers?.link || "", page.finalUrl || page.url || "")[0] || "";
  return {
    id: defaultIdFactory("lcp"),
    crawlJobId: job.id || "",
    batchId: batch.id || frontierRow.batchId || "",
    frontierId: frontierRow.id || "",
    url: frontierRow.url || page.url || "",
    finalUrl: page.finalUrl || rendered.finalUrl || page.url || "",
    statusCode: Number(page.status || rendered.status || 0),
    contentType: page.contentType || "",
    title: cleanText(rendered.title || "", 220),
    description: cleanText(rendered.description || "", 320),
    h1s: (rendered.h1s || []).slice(0, 5),
    canonical,
    robots: rendered.robots || "",
    internalLinksCount: (rendered.internalLinks || []).length,
    externalLinksCount: (rendered.externalLinks || []).length,
    schemaTypes: (rendered.schemaTypes || []).slice(0, 20),
    resourceTiming: page.resourceWaterfall?.summary || {},
    issueFacts: {
      missingTitle: !rendered.title,
      missingDescription: !rendered.description,
      missingH1: !(rendered.h1s || []).length,
      noindex: hasNoindex(rendered.robots),
      canonical,
      wordCount: rendered.wordCount || 0
    },
    renderedAt: now,
    createdAt: now
  };
}

/** @param {LargeCrawlJobInput} [job] @param {LargeCrawlBatchInput[]} [batches] @param {LargeCrawlFrontierInput[]} [frontierRows] @param {LargeCrawlProofInput[]} [proofRows] */
export function largeRenderedCrawlMergeReadiness(job = {}, batches = [], frontierRows = [], proofRows = []) {
  const progress = largeRenderedCrawlProgress(job, batches, frontierRows, proofRows);
  const blockers = [];
  const frontierIngestionStatus = job.frontierIngestionStatus || job.frontier_ingestion_status || "complete";
  if (!["", "complete"].includes(frontierIngestionStatus)) blockers.push("URL frontier ingestion is not complete yet.");
  if (!progress.frontierUrlCount) blockers.push("No URL frontier is stored.");
  if (progress.runningBatches) blockers.push("Rendered batches are still running.");
  if (progress.queuedBatches) blockers.push("Rendered batches are still queued.");
  if (progress.failedBatches || progress.failedUrlCount)
    blockers.push("Failed batches or URLs need retry or explicit exclusion.");
  if (progress.renderedUrlCount < progress.frontierUrlCount)
    blockers.push("Not every frontier URL has lightweight render proof.");
  return { ready: blockers.length === 0, blockers, progress };
}

/** @param {{ jobId: string, targetUrl: string, inventoryUrls?: (string | CrawlSourceEntry)[], seedUrls?: SeedUrlsInput, targetPages: number, batchSize: number, now: string, idFactory: LargeCrawlIdFactory }} options */
function buildLargeCrawlFrontier({
  jobId,
  targetUrl,
  inventoryUrls = [],
  seedUrls = [],
  targetPages,
  batchSize,
  now,
  idFactory
}) {
  const targetHost = bareHost(targetUrl);
  /** @type {(string | NormalizedSource)[]} */
  const sources = [...normalizeSeedUrls(seedUrls, targetUrl), ...normalizeInventoryUrls(inventoryUrls)];
  if (targetUrl) sources.unshift(targetUrl);
  const seen = new Set();
  const rows = [];
  for (const item of /** @type {CrawlSourceEntry[]} */ (sources)) {
    if (rows.length >= targetPages) break;
    const url = normalizeHttpUrl(item.url || item);
    if (!url || bareHost(url) !== targetHost || seen.has(url)) continue;
    seen.add(url);
    rows.push({
      id: idFactory("lcf"),
      crawlJobId: jobId,
      batchId: "",
      url,
      normalizedUrl: withoutHash(url),
      status: "queued",
      retryCount: 0,
      lastError: "",
      discoveredFrom: item.discoveredFrom || item.source || "sitemap-or-seed",
      depth: Number(item.depth || 0),
      priority: rows.length + 1,
      createdAt: now,
      updatedAt: now
    });
  }
  return { jobId, rows: assignFrontierBatches(rows, jobId, batchSize, idFactory, now) };
}

/** @param {{ jobId: string, frontierRows?: LargeCrawlFrontierRow[], targetPages: number, batchSize: number, now: string, idFactory: LargeCrawlIdFactory }} options
 * @returns {LargeCrawlBatch[]} */
function buildLargeCrawlBatches({ jobId, frontierRows = [], targetPages, batchSize, now, idFactory }) {
  const totalBatches = Math.ceil(Math.min(frontierRows.length || targetPages, targetPages) / batchSize);
  return Array.from({ length: totalBatches }, (_, index) => {
    const batchIndex = index + 1;
    const startIndex = index * batchSize + 1;
    const endIndex = Math.min(startIndex + batchSize - 1, frontierRows.length || targetPages);
    const rows = frontierRows.filter((row) => row.batchIndex === batchIndex);
    return {
      id: rows[0]?.batchId || idFactory("lcb"),
      crawlJobId: jobId,
      batchIndex,
      startIndex,
      endIndex,
      plannedUrlCount: rows.length || Math.max(endIndex - startIndex + 1, 0),
      renderedUrlCount: 0,
      failedUrlCount: 0,
      status: rows.length ? "queued" : "waiting_for_frontier",
      retryCount: 0,
      error: "",
      leasedAt: "",
      startedAt: "",
      completedAt: "",
      createdAt: now,
      updatedAt: now
    };
  });
}

/** @param {Omit<LargeCrawlFrontierRow, "batchIndex">[]} rows @param {string} jobId @param {number} batchSize @param {LargeCrawlIdFactory} idFactory @param {string} now
 * @returns {LargeCrawlFrontierRow[]} */
function assignFrontierBatches(rows, jobId, batchSize, idFactory, now) {
  /** @type {Map<number, string>} */
  const batchIds = new Map();
  return rows.map((row, index) => {
    const batchIndex = Math.floor(index / batchSize) + 1;
    if (!batchIds.has(batchIndex)) batchIds.set(batchIndex, idFactory("lcb"));
    return {
      ...row,
      crawlJobId: jobId,
      batchId: /** @type {string} */ (batchIds.get(batchIndex)),
      batchIndex,
      updatedAt: now
    };
  });
}

/** @param {LargeCrawlBatchInput} [batch] */
const largeRenderedCrawlBatchResponse = (batch = {}) => ({
  id: batch.id || "",
  batchIndex: Number(batch.batchIndex || batch.batch_index || 0),
  startIndex: Number(batch.startIndex || batch.start_index || 0),
  endIndex: Number(batch.endIndex || batch.end_index || 0),
  plannedUrlCount: Number(batch.plannedUrlCount || batch.planned_url_count || 0),
  renderedUrlCount: Number(batch.renderedUrlCount || batch.rendered_url_count || 0),
  failedUrlCount: Number(batch.failedUrlCount || batch.failed_url_count || 0),
  status: batch.status || "queued",
  retryCount: Number(batch.retryCount || batch.retry_count || 0),
  error: batch.error || "",
  updatedAt: batch.updatedAt || batch.updated_at || ""
});

/** @param {LargeCrawlFrontierInput} [row] */
const largeRenderedCrawlFrontierResponse = (row = {}) => ({
  id: row.id || "",
  batchId: row.batchId || row.batch_id || "",
  url: row.url || "",
  status: row.status || "queued",
  retryCount: Number(row.retryCount || row.retry_count || 0),
  lastError: row.lastError || row.last_error || ""
});

/** @param {LargeCrawlProofInput} [row] */
const largeRenderedCrawlProofResponse = (row = {}) => ({
  id: row.id || "",
  batchId: row.batchId || row.batch_id || "",
  url: row.url || "",
  finalUrl: row.finalUrl || row.final_url || "",
  statusCode: Number(row.statusCode || row.status_code || 0),
  title: row.title || "",
  canonical: row.canonical || "",
  renderedAt: row.renderedAt || row.rendered_at || ""
});

/** @param {(string | CrawlSourceEntry)[] | null} [items]
 * @returns {NormalizedSource[]} */
const normalizeInventoryUrls = (items = []) =>
  /** @type {CrawlSourceEntry[]} */ (items || [])
    .map((item) => ({
      url: normalizeHttpUrl(item.url || item.loc || item),
      source: item.source || "sitemap",
      discoveredFrom: item.discoveredFrom || "sitemap"
    }))
    .filter((item) => item.url);

/** @param {SeedUrlsInput} [items] @param {string} [targetUrl]
 * @returns {NormalizedSource[]} */
function normalizeSeedUrls(items = [], targetUrl = "") {
  const values = Array.isArray(items) ? items : String(items || "").split(/\r?\n|,/);
  const targetHost = bareHost(targetUrl);
  return values
    .map((value) => normalizeHttpUrl(/** @type {CrawlSourceEntry | null | undefined} */ (value)?.url || value))
    .filter((url) => url && (!targetHost || bareHost(url) === targetHost))
    .map((url) => ({ url, source: "seed", discoveredFrom: "manual-seed" }));
}

/** @param {unknown} value @param {number} min @param {number} max */
function clampNumber(value, min, max) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return min;
  return Math.min(Math.max(Math.round(parsed), min), max);
}

/** @param {string} value @param {number} days */
function isoDaysFromDate(value, days) {
  const start = new Date(value);
  const base = Number.isNaN(start.getTime()) ? Date.now() : start.getTime();
  return new Date(base + Number(days || 0) * 24 * 60 * 60 * 1000).toISOString();
}

function defaultIdFactory(prefix = "id") {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return `${prefix}_${crypto.randomUUID()}`;
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

const NON_PAGE_EXTENSION =
  /\.(?:jpe?g|png|gif|webp|avif|svg|ico|bmp|tiff?|pdf|zip|gz|rar|7z|mp[34]|m4[av]|mov|avi|webm|wav|ogg|css|js|mjs|json|xml|txt|csv|xlsx?|docx?|pptx?|woff2?|ttf|eot|dmg|exe)$/i;

/** @param {{ jobId: string, targetUrl: string, pages?: { depth?: number, links?: unknown[] }[], known?: Set<string>, remaining?: number, batchIndex: number, batchSize?: number, priorityStart?: number, now?: string, idFactory?: LargeCrawlIdFactory }} options
 * @returns {{ rows: LargeCrawlFrontierRow[], batch: LargeCrawlBatch | null }} */
export function discoveredLargeCrawlRows({
  jobId,
  targetUrl,
  pages = [],
  known = new Set(),
  remaining = 0,
  batchIndex,
  batchSize = LARGE_RENDERED_CRAWL_BATCH_SIZE,
  priorityStart = 0,
  now = new Date().toISOString(),
  idFactory = defaultIdFactory
}) {
  const targetHost = bareHost(targetUrl);
  const limit = Math.min(Math.max(Math.trunc(remaining) || 0, 0), batchSize);
  if (!targetHost || !limit) return { rows: [], batch: null };
  const seen = new Set(known);
  const rows = [];
  const batchId = idFactory("lcb");
  for (const page of pages) {
    const depth = Number(page.depth || 0) + 1;
    for (const link of page.links || []) {
      if (rows.length >= limit) break;
      const url = normalizeHttpUrl(/** @type {{ href?: unknown } | null | undefined} */ (link)?.href || link);
      if (!url || bareHost(url) !== targetHost) continue;
      const normalizedUrl = withoutHash(url);
      if (seen.has(normalizedUrl) || NON_PAGE_EXTENSION.test(new URL(normalizedUrl).pathname)) continue;
      seen.add(normalizedUrl);
      rows.push({
        id: idFactory("lcf"),
        crawlJobId: jobId,
        batchId,
        batchIndex,
        url: normalizedUrl,
        normalizedUrl,
        status: "queued",
        retryCount: 0,
        lastError: "",
        discoveredFrom: "link",
        depth,
        priority: priorityStart + rows.length + 1,
        createdAt: now,
        updatedAt: now
      });
    }
  }
  if (!rows.length) return { rows: [], batch: null };
  const batch = {
    id: batchId,
    crawlJobId: jobId,
    batchIndex,
    startIndex: priorityStart + 1,
    endIndex: priorityStart + rows.length,
    plannedUrlCount: rows.length,
    renderedUrlCount: 0,
    failedUrlCount: 0,
    status: "queued",
    retryCount: 0,
    error: "",
    leasedAt: "",
    startedAt: "",
    completedAt: "",
    createdAt: now,
    updatedAt: now
  };
  return { rows, batch };
}
