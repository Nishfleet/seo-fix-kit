import {
  CRAWLRAVEN_ENTERPRISE_CRAWL_PAGES,
  CRAWLRAVEN_PUBLIC_CRAWL_PAGES,
  SELF_SERVE_MAX_CRAWL_PAGES
} from "./crawl-depth.js";
import { forCount } from "./for-count.js";

/** @typedef {{ summary?: { urlsDiscovered?: number, truncated?: boolean }, sampleUrls?: { url?: string }[] }} CrawlInventory */
/** @typedef {{ summary?: { pagesScanned?: number, maxPages?: number } | null, pages?: unknown[], crawlDepth?: { pages?: number } }} ScaleReport */
/** @typedef {{ renderedCrawlTarget?: unknown, crawlScaleTarget?: unknown }} ScaleOptions */
/** @typedef {{ severity: string, title: string, proof: string, fix: string, acceptance?: string, estimatedEffort?: string, workType?: string }} ScaleRepairInput */
/** @typedef {ReturnType<typeof buildRenderedCrawlScalePlan>} RenderedCrawlScalePlan */
/** @typedef {Extract<RenderedCrawlScalePlan, { status: "ready" }>["summary"]} ReadyScaleSummary */

export const RENDERED_CRAWL_BATCH_PAGES = SELF_SERVE_MAX_CRAWL_PAGES;
export const RENDERED_CRAWL_TARGETS = [
  {
    id: "standard",
    label: "Standard rendered proof",
    pages: SELF_SERVE_MAX_CRAWL_PAGES,
    description: "Loads the pages you selected in one audit run."
  },
  {
    id: "public-scale",
    label: "50K staged crawl plan",
    pages: CRAWLRAVEN_PUBLIC_CRAWL_PAGES,
    description: "Plans up to 50,000 pages as batches. Nothing beyond this audit has run yet."
  },
  {
    id: "enterprise-scale",
    label: "100K staged crawl plan",
    pages: CRAWLRAVEN_ENTERPRISE_CRAWL_PAGES,
    description: "Plans up to 100,000 pages as batches for very large verified sites."
  }
];

/** @param {unknown} value @param {{ defaultPages?: unknown, maxPages?: unknown }} [options] */
export function normalizeRenderedCrawlTarget(value, options = {}) {
  const defaultPages = Number(options.defaultPages || 0);
  const maxPages = Number(options.maxPages || CRAWLRAVEN_ENTERPRISE_CRAWL_PAGES);
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return defaultPages;
  return Math.min(Math.max(Math.round(parsed), 0), maxPages);
}

/** @param {unknown} value */
export function renderedCrawlTargetSummary(value) {
  const pages = normalizeRenderedCrawlTarget(value);
  const tier = RENDERED_CRAWL_TARGETS.find((item) => item.pages === pages) || {
    id: pages ? "custom-scale" : "none",
    label: pages ? `${pages.toLocaleString("en-US")} staged ${forCount(pages, "page", "pages")}` : "No staged target",
    pages,
    description: pages ? "Custom batch plan size." : "Only the pages you selected will load."
  };
  return {
    pages,
    tierId: tier.id,
    tierLabel: tier.label,
    description: tier.description,
    batchSize: RENDERED_CRAWL_BATCH_PAGES,
    plannedBatches: pages ? Math.ceil(pages / RENDERED_CRAWL_BATCH_PAGES) : 0,
    crawlRavenPublicPages: CRAWLRAVEN_PUBLIC_CRAWL_PAGES,
    crawlRavenEnterprisePages: CRAWLRAVEN_ENTERPRISE_CRAWL_PAGES
  };
}

/** @param {ScaleReport} [report] @param {CrawlInventory} [inventory] @param {ScaleOptions} [options] */
export function buildRenderedCrawlScalePlan(report = {}, inventory = {}, options = {}) {
  const renderedPages = Number(report.summary?.pagesScanned || report.pages?.length || 0);
  const selectedMaxPages = Number(report.summary?.maxPages || report.crawlDepth?.pages || renderedPages || 0);
  const inventoryUrls = Number(inventory.summary?.urlsDiscovered || 0);
  const requestedTarget = normalizeRenderedCrawlTarget(options.renderedCrawlTarget || options.crawlScaleTarget || 0);
  const shouldPlan = requestedTarget > selectedMaxPages || inventoryUrls > selectedMaxPages;

  if (!shouldPlan) {
    return {
      status: /** @type {const} */ ("skipped"),
      source: "rendered-crawl-scale-plan",
      summary: {
        renderedPages,
        selectedMaxPages,
        requestedTargetPages: requestedTarget,
        inventoryUrlsAvailable: inventoryUrls
      },
      batches: [],
      repairOpportunities: []
    };
  }

  const targetPages =
    requestedTarget || Math.min(Math.max(inventoryUrls, selectedMaxPages), CRAWLRAVEN_PUBLIC_CRAWL_PAGES);
  const plannedUrlCount = inventoryUrls ? Math.min(inventoryUrls, targetPages) : targetPages;
  const plannedBatches = Math.ceil(plannedUrlCount / RENDERED_CRAWL_BATCH_PAGES);
  const renderedCoveragePercent = plannedUrlCount
    ? Math.round((Math.min(renderedPages, plannedUrlCount) / plannedUrlCount) * 100)
    : 0;
  const batches = buildBatchPreview(inventory.sampleUrls || [], plannedUrlCount, renderedPages);
  const repairOpportunities = scaleRepairOpportunities({
    renderedPages,
    selectedMaxPages,
    requestedTarget: targetPages,
    inventoryUrls,
    plannedUrlCount,
    plannedBatches,
    inventory
  });

  return {
    status: /** @type {const} */ ("ready"),
    source: "rendered-crawl-scale-plan",
    note: "This is a plan for a large crawl in batches. The 50K or 100K crawl is not complete until every batch has run and has results.",
    summary: {
      renderedPages,
      selectedMaxPages,
      requestedTargetPages: targetPages,
      inventoryUrlsAvailable: inventoryUrls,
      plannedUrlCount,
      batchSize: RENDERED_CRAWL_BATCH_PAGES,
      plannedBatches,
      renderedCoveragePercent,
      unrenderedPlannedUrls: Math.max(plannedUrlCount - renderedPages, 0),
      crawlRavenPublicPages: CRAWLRAVEN_PUBLIC_CRAWL_PAGES,
      crawlRavenEnterprisePages: CRAWLRAVEN_ENTERPRISE_CRAWL_PAGES,
      publicScaleReady: plannedUrlCount >= CRAWLRAVEN_PUBLIC_CRAWL_PAGES,
      enterpriseScaleReady: plannedUrlCount >= CRAWLRAVEN_ENTERPRISE_CRAWL_PAGES,
      repairOpportunityCount: repairOpportunities.length
    },
    batches,
    repairOpportunities
  };
}

/** @param {Partial<RenderedCrawlScalePlan>} [plan] */
export function renderedCrawlScaleBriefLines(plan = {}) {
  if (plan.status !== "ready") return [];
  /** @type {Partial<ReadyScaleSummary>} */
  const summary = plan.summary || {};
  const lines = [
    "## Rendered crawl scale plan",
    "",
    `Rendered pages in this run: ${summary.renderedPages || 0}`,
    `Requested rendered target: ${summary.requestedTargetPages || 0}`,
    `Inventory URLs available: ${summary.inventoryUrlsAvailable || 0}`,
    `Planned rendered batches: ${summary.plannedBatches || 0}`,
    `Batch size: ${summary.batchSize || RENDERED_CRAWL_BATCH_PAGES}`,
    `Rendered coverage of staged plan: ${summary.renderedCoveragePercent || 0}%`,
    ""
  ];

  if (plan.repairOpportunities?.length) {
    lines.push("### Scale readiness actions", "");
    for (const item of plan.repairOpportunities.slice(0, 8)) {
      lines.push(
        `${item.priority}. [${String(item.severity).replace(/^./, (first) => first.toUpperCase())}] ${item.title}`
      );
      lines.push(`   Proof: ${item.proof}`);
      lines.push(`   Fix: ${item.fix}`);
      lines.push(`   Done when: ${item.acceptance}`);
    }
    lines.push("");
  }

  return lines;
}

/** @param {Partial<RenderedCrawlScalePlan>} [plan] */
export function renderedCrawlScaleSummaryCopy(plan = {}) {
  if (plan.status !== "ready") return "";
  /** @type {Partial<ReadyScaleSummary>} */
  const summary = plan.summary || {};
  return [
    `This audit loaded ${summary.renderedPages || 0} ${forCount(summary.renderedPages, "page", "pages")} and planned batches for ${formatCount(summary.plannedUrlCount || summary.requestedTargetPages || 0)} ${forCount(summary.plannedUrlCount || summary.requestedTargetPages, "URL", "URLs")}.`,
    `At ${formatCount(summary.batchSize || RENDERED_CRAWL_BATCH_PAGES)} ${forCount(summary.batchSize || RENDERED_CRAWL_BATCH_PAGES, "page", "pages")} per batch, that is ${formatCount(summary.plannedBatches || 0)} ${forCount(summary.plannedBatches, "batch", "batches")} to run before the full crawl is done.`
  ].join(" ");
}

/** @param {{ url?: string }[]} [sampleUrls] @param {number} [plannedUrlCount] @param {number} [renderedPages] */
function buildBatchPreview(sampleUrls = [], plannedUrlCount = 0, renderedPages = 0) {
  const batches = [];
  const previewCount = Math.min(Math.ceil(plannedUrlCount / RENDERED_CRAWL_BATCH_PAGES), 5);
  for (let index = 0; index < previewCount; index += 1) {
    const start = index * RENDERED_CRAWL_BATCH_PAGES;
    const end = Math.min(start + RENDERED_CRAWL_BATCH_PAGES, plannedUrlCount);
    batches.push({
      batch: index + 1,
      startIndex: start + 1,
      endIndex: end,
      plannedUrlCount: Math.max(end - start, 0),
      status: renderedPages >= end ? "rendered" : "planned",
      sampleUrls:
        index === 0
          ? sampleUrls
              .slice(0, 10)
              .map((item) => item.url || item)
              .filter(Boolean)
          : []
    });
  }
  return batches;
}

/** @param {{ renderedPages: number, selectedMaxPages: number, requestedTarget: number, inventoryUrls: number, plannedUrlCount: number, plannedBatches: number, inventory: CrawlInventory }} plan */
function scaleRepairOpportunities({
  renderedPages,
  selectedMaxPages,
  requestedTarget,
  inventoryUrls,
  plannedUrlCount,
  plannedBatches,
  inventory
}) {
  /** @type {(ScaleRepairInput & { priority: number, confidence: string, estimatedEffort: string, workType: string, acceptance: string, source: string })[]} */
  const repairs = [];
  /** @param {ScaleRepairInput} item */
  const addRepair = (item) => {
    repairs.push({
      priority: repairs.length + 1,
      confidence: "needs-review",
      estimatedEffort: item.estimatedEffort || "30-90 min",
      workType: item.workType || "technical",
      acceptance: item.acceptance || "Run the planned batches and check each one saved results for every page.",
      source: "rendered-crawl-scale-plan",
      ...item
    });
  };

  if (requestedTarget > selectedMaxPages) {
    addRepair({
      severity: "warning",
      title: "Requested crawl scale needs staged rendered batches",
      proof: `This run rendered ${renderedPages} ${forCount(renderedPages, "page", "pages")} from a selected limit of ${selectedMaxPages}, while the staged target is ${requestedTarget} ${forCount(requestedTarget, "page", "pages")}.`,
      fix: "Run the crawl in batches that can resume, and merge the batch reports only once every batch has results for each page.",
      acceptance: "Every planned batch has finished with results before you report the full crawl as done."
    });
  }

  if (!inventoryUrls) {
    addRepair({
      severity: "warning",
      title: "Large rendered crawl needs complete sitemap inventory",
      proof: "The sitemap had no URLs to build batches from.",
      fix: "Publish a complete sitemap index and add it to robots.txt before running a large crawl.",
      acceptance: "The sitemap lists enough URLs for the planned crawl."
    });
  } else if (inventoryUrls < requestedTarget) {
    addRepair({
      severity: "notice",
      title: "Sitemap inventory is smaller than the rendered crawl target",
      proof: `The staged target is ${requestedTarget} ${forCount(requestedTarget, "page", "pages")}, but sitemap inventory found ${inventoryUrls} ${forCount(inventoryUrls, "URL", "URLs")}.`,
      fix: "Check the sitemap lists every canonical URL, or lower the crawl target to match it.",
      acceptance: "The sitemap URL count matches the crawl target."
    });
  }

  if (inventory?.summary?.truncated) {
    addRepair({
      severity: "notice",
      title: "Inventory was truncated before large-crawl planning finished",
      proof: "Sitemap reading stopped at its URL limit before it finished.",
      fix: "Raise the sitemap limit or split the sitemap index so the whole site can be planned.",
      acceptance: "The sitemap is read in full before batches start."
    });
  }

  if (plannedBatches > 1) {
    addRepair({
      severity: "notice",
      title: "Track large-crawl progress by batch",
      proof: `${plannedUrlCount} planned URLs require ${plannedBatches} rendered batches at ${RENDERED_CRAWL_BATCH_PAGES} pages per batch.`,
      fix: "Show each batch's status, failed URLs, retries and merged changes before calling the crawl complete.",
      acceptance: "The report lists finished, failed, retried and pending batches separately."
    });
  }

  return repairs;
}

/** @param {unknown} value */
function formatCount(value) {
  const number = Number(value || 0);
  if (!Number.isFinite(number)) return "0";
  return Math.round(number).toLocaleString("en-US");
}
