import { positiveNumber } from "./text.js";
import { parseUrl, safeOrigin } from "./url.js";
import { forCount } from "./for-count.js";

const MAX_RESOURCE_ROWS = 50;
const SLOW_RESOURCE_MS = 1000;
const HEAVY_RESOURCE_BYTES = 250 * 1024;
const HEAVY_SCRIPT_BYTES = 300 * 1024;
const HEAVY_IMAGE_BYTES = 700 * 1024;
const HEAVY_TOTAL_BYTES = 2 * 1024 * 1024;

/** @typedef {import("./audit/types").ResourceTiming} ResourceTiming */
/** @typedef {import("./audit/types").NavigationTiming} NavigationTiming */
/** @typedef {NonNullable<ReturnType<typeof normalizeResource>>} WaterfallResource */
/** @typedef {{ host: string, requests: number, transferBytes: number, slowRequests: number, transferDisplay: string }} ThirdPartyHost */
/** @typedef {{ severity: string, title: string, why: string, evidence: string, fix: string }} WaterfallNote */
/** @typedef {{ id: string, title: string, severity: string, proof: string, fix: string, estimatedEffort: string, workType: string }} RepairOpportunity */
/** @typedef {object} ResourceSummary
 * @property {number} totalRequests
 * @property {number} capturedRows
 * @property {number} totalRows
 * @property {number} totalTransferBytes
 * @property {string} totalTransferDisplay
 * @property {number} scriptRequests
 * @property {number} scriptBytes
 * @property {string} [scriptBytesDisplay]
 * @property {number} stylesheetRequests
 * @property {number} stylesheetBytes
 * @property {string} [stylesheetBytesDisplay]
 * @property {number} imageRequests
 * @property {number} imageBytes
 * @property {string} [imageBytesDisplay]
 * @property {number} fontRequests
 * @property {number} fontBytes
 * @property {string} [fontBytesDisplay]
 * @property {number} thirdPartyRequests
 * @property {number} slowRequests
 * @property {number} renderBlockingCandidates
 * @property {number} largestResourceBytes
 * @property {number} longestDurationMs
 * @property {string} sizeCoverage
 */
/** @typedef {object} ResourceWaterfall
 * @property {string} status
 * @property {string} source
 * @property {string} [reason]
 * @property {ResourceSummary} summary
 * @property {NavigationTiming} navigation
 * @property {WaterfallResource[]} resources
 * @property {WaterfallResource[]} slowResources
 * @property {WaterfallResource[]} heavyResources
 * @property {WaterfallResource[]} renderBlockingCandidates
 * @property {ThirdPartyHost[]} thirdPartyHosts
 * @property {RepairOpportunity[]} repairOpportunities
 */

/** @param {import("./audit/types").AuditPage} [page]
 * @returns {ResourceWaterfall} */
export function buildResourceWaterfall(page = {}) {
  /** @type {import("./audit/types").RenderedPageFacts} */
  const rendered = page.rendered || {};
  const rawResources = Array.isArray(rendered.resourceTimings) ? rendered.resourceTimings : [];
  const navigation = rendered.navigationTiming || {};
  const pageUrl = rendered.finalUrl || page.finalUrl || page.url || "";
  const pageOrigin = safeOrigin(pageUrl);
  const resources = /** @type {WaterfallResource[]} */ (
    rawResources.map((resource) => normalizeResource(resource, pageOrigin)).filter(Boolean)
  ).sort((a, b) => a.startTimeMs - b.startTimeMs || b.durationMs - a.durationMs);

  if (!resources.length) {
    return {
      status: "empty",
      source: "browser-resource-timing",
      reason:
        rendered.source === "static-fallback"
          ? "No browser timing data for this page."
          : "The browser returned no file timing data for this page.",
      summary: {
        totalRequests: 0,
        capturedRows: 0,
        totalRows: 0,
        totalTransferBytes: 0,
        totalTransferDisplay: "0 B",
        scriptRequests: 0,
        scriptBytes: 0,
        scriptBytesDisplay: "0 B",
        stylesheetRequests: 0,
        stylesheetBytes: 0,
        stylesheetBytesDisplay: "0 B",
        imageRequests: 0,
        imageBytes: 0,
        imageBytesDisplay: "0 B",
        fontRequests: 0,
        fontBytes: 0,
        fontBytesDisplay: "0 B",
        thirdPartyRequests: 0,
        slowRequests: 0,
        renderBlockingCandidates: 0,
        largestResourceBytes: 0,
        longestDurationMs: 0,
        sizeCoverage: "bytes-unavailable"
      },
      navigation,
      resources: [],
      slowResources: [],
      heavyResources: [],
      renderBlockingCandidates: [],
      thirdPartyHosts: [],
      repairOpportunities: []
    };
  }

  const renderBlockingCandidates = resources.filter((resource) => isRenderBlockingCandidate(resource, navigation));
  const slowResources = resources
    .filter((resource) => resource.durationMs >= SLOW_RESOURCE_MS)
    .sort((a, b) => b.durationMs - a.durationMs)
    .slice(0, 10);
  const heavyResources = resources
    .filter((resource) => resource.sizeBytes >= HEAVY_RESOURCE_BYTES)
    .sort((a, b) => b.sizeBytes - a.sizeBytes)
    .slice(0, 10);
  const summary = buildSummary(resources, {
    capturedRows: resources.length,
    totalRows: rendered.resourceTimingsTotal || resources.length,
    slowResources,
    renderBlockingCandidates
  });
  /** @type {ResourceWaterfall} */
  const waterfall = {
    status: "ready",
    source: "browser-resource-timing",
    summary,
    navigation,
    resources: resources.slice(0, MAX_RESOURCE_ROWS),
    slowResources,
    heavyResources,
    renderBlockingCandidates: renderBlockingCandidates.slice(0, 10),
    thirdPartyHosts: summarizeThirdPartyHosts(resources),
    repairOpportunities: []
  };
  waterfall.repairOpportunities = resourceWaterfallFindings(waterfall, "home", "")
    .map((finding, index) => ({
      id: `waterfall-${index + 1}`,
      title: finding.title.replace(/ on home$/, ""),
      severity: finding.severity,
      proof: finding.evidence,
      fix: finding.fix,
      estimatedEffort: finding.severity === "warning" ? "1-3 hours" : "30-90 min",
      workType: "performance"
    }))
    .slice(0, 6);
  return waterfall;
}

/** @param {Partial<ResourceWaterfall>} [waterfall] */
export function resourceWaterfallFindings(waterfall = {}, pageLabel = "home", source = "") {
  if (waterfall.status !== "ready") return [];
  const summary = /** @type {ResourceSummary} */ (waterfall.summary || {});
  /** @type {(WaterfallNote & { type: string, source: string, confidence: string })[]} */
  const findings = [];
  /** @param {WaterfallNote} finding */
  const add = (finding) => findings.push({ type: "performance", source, confidence: "needs-review", ...finding });

  if ((waterfall.renderBlockingCandidates || []).length >= 2) {
    add({
      severity: "warning",
      title: `Render-blocking resources on ${pageLabel}`,
      why: "Scripts and stylesheets loaded at the top hold back the page until they finish, which can hurt Core Web Vitals.",
      evidence: formatResourceList(waterfall.renderBlockingCandidates, "duration"),
      fix: "Inline the CSS the first view needs, defer other JavaScript, and load the remaining styles after the page shows."
    });
  }

  if (summary.scriptBytes >= HEAVY_SCRIPT_BYTES) {
    add({
      severity: "warning",
      title: `Heavy JavaScript payload on ${pageLabel}`,
      why: "Large JavaScript files take longer to download and run, so the page responds late to taps and clicks.",
      evidence: `Browser resource timing observed ${formatWaterfallBytes(summary.scriptBytes)} of JavaScript across ${summary.scriptRequests} request${summary.scriptRequests === 1 ? "" : "s"}.`,
      fix: "Split out the code the first view needs, remove packages you don't use, and defer the rest."
    });
  }

  if (summary.imageBytes >= HEAVY_IMAGE_BYTES) {
    add({
      severity: "notice",
      title: `Heavy image payload on ${pageLabel}`,
      why: "Heavy images are a common cause of slow Largest Contentful Paint and eat mobile data.",
      evidence: `Browser resource timing observed ${formatWaterfallBytes(summary.imageBytes)} of image payload.`,
      fix: "Compress large images, serve smaller sizes to phones, and use WebP or AVIF for images at the top of the page."
    });
  }

  if ((waterfall.slowResources || []).length) {
    add({
      severity: "notice",
      title: `Slow resource requests on ${pageLabel}`,
      why: "One slow file can hold the page up even when the HTML itself loads fast.",
      evidence: formatResourceList(waterfall.slowResources, "duration"),
      fix: "Preload the file if the page needs it early, load it later if it doesn't, or replace a slow third-party file."
    });
  }

  if (summary.totalTransferBytes >= HEAVY_TOTAL_BYTES) {
    add({
      severity: "notice",
      title: `Large total page payload on ${pageLabel}`,
      why: "A heavy page is slow for mobile visitors and for search engine crawlers.",
      evidence: `Browser resource timing observed ${formatWaterfallBytes(summary.totalTransferBytes)} across ${summary.totalRequests} ${forCount(summary.totalRequests, "request", "requests")}.`,
      fix: "Remove files you don't use, compress HTML, CSS and JavaScript, and lazy-load pictures and video below the fold."
    });
  }

  if (summary.thirdPartyRequests >= 12) {
    add({
      severity: "notice",
      title: `Many third-party resources on ${pageLabel}`,
      why: "Each third-party script or tracking pixel adds load time you don't control.",
      evidence: `${summary.thirdPartyRequests} third-party ${forCount(summary.thirdPartyRequests, "request was", "requests were")} observed, led by ${formatThirdPartyHosts(waterfall.thirdPartyHosts)}.`,
      fix: "Remove tags you no longer use, cut duplicate vendors, and load the rest after the main content."
    });
  }

  return findings;
}

/** @param {Partial<ResourceWaterfall> | null} [waterfall] */
export function resourceWaterfallBriefLines(waterfall = {}) {
  if (!waterfall || !(/** @type {(string | undefined)[]} */ (["ready", "empty"]).includes(waterfall.status))) return [];
  if (waterfall.status === "empty") {
    return [
      "## Resource waterfall proof snapshot",
      "",
      `- Source: ${waterfall.source || "browser-resource-timing"}`,
      `- Note: ${waterfall.reason || "No file timing data was available."}`,
      ""
    ];
  }

  const summary = /** @type {ResourceSummary} */ (waterfall.summary || {});
  const lines = [
    "## Resource waterfall proof snapshot",
    "",
    `- Source: ${waterfall.source || "browser-resource-timing"}`,
    `- Requests captured: ${summary.totalRequests}${summary.totalRows > summary.capturedRows ? ` of ${summary.totalRows}` : ""}`,
    `- Transfer observed: ${formatWaterfallBytes(summary.totalTransferBytes)}`,
    `- JavaScript: ${formatWaterfallBytes(summary.scriptBytes)} across ${summary.scriptRequests} request${summary.scriptRequests === 1 ? "" : "s"}`,
    `- CSS: ${formatWaterfallBytes(summary.stylesheetBytes)}; images: ${formatWaterfallBytes(summary.imageBytes)}; fonts: ${formatWaterfallBytes(summary.fontBytes)}`,
    `- Third-party requests: ${summary.thirdPartyRequests}`,
    `- Slow resources: ${summary.slowRequests}; render-blocking candidates: ${summary.renderBlockingCandidates}`
  ];

  if (waterfall.heavyResources?.length) {
    lines.push(
      `- Heaviest resource: ${resourceLabel(waterfall.heavyResources[0])} (${formatWaterfallBytes(waterfall.heavyResources[0].sizeBytes)})`
    );
  }
  if (waterfall.slowResources?.length) {
    lines.push(
      `- Slowest resource: ${resourceLabel(waterfall.slowResources[0])} (${Math.round(waterfall.slowResources[0].durationMs)}ms)`
    );
  }
  if (waterfall.repairOpportunities?.length) {
    lines.push(`- Top waterfall repair: ${waterfall.repairOpportunities[0].title}`);
  }
  lines.push("");
  return lines;
}

/** @param {Partial<ResourceWaterfall>} [waterfall] */
export function resourceWaterfallSummaryCopy(waterfall = {}) {
  if (waterfall.status !== "ready") return waterfall.reason || "No file timing data for this page.";
  const summary = /** @type {ResourceSummary} */ (waterfall.summary || {});
  return `${summary.totalRequests} browser-loaded ${forCount(summary.totalRequests, "resource was", "resources were")} captured with ${formatWaterfallBytes(summary.totalTransferBytes)} observed transfer, including ${summary.renderBlockingCandidates} render-blocking candidate${summary.renderBlockingCandidates === 1 ? "" : "s"} and ${summary.slowRequests} slow request${summary.slowRequests === 1 ? "" : "s"}.`;
}

/** @param {unknown} [bytes] */
export function formatWaterfallBytes(bytes = 0) {
  const number = Number(bytes);
  if (!Number.isFinite(number) || number <= 0) return "0 B";
  if (number < 1024) return `${Math.round(number)} B`;
  if (number < 1024 * 1024) return `${Math.round(number / 1024)} KB`;
  return `${(number / (1024 * 1024)).toFixed(1)} MB`;
}

/** @param {ResourceTiming} [resource] */
function normalizeResource(resource = {}, pageOrigin = "") {
  const name = String(resource.name || resource.url || "").trim();
  if (!name) return null;
  const url = parseUrl(name);
  const host = url?.hostname || "";
  const type = classifyResource(resource.initiatorType, url?.pathname || name);
  const sizeBytes =
    positiveNumber(resource.transferSize) ||
    positiveNumber(resource.encodedBodySize) ||
    positiveNumber(resource.decodedBodySize);
  const startTimeMs = rounded(resource.startTime ?? resource.startTimeMs);
  const durationMs = rounded(resource.duration ?? resource.durationMs);
  const responseEndMs = rounded(resource.responseEnd ?? startTimeMs + durationMs);

  return {
    url: url?.href || name,
    host,
    label: resourceLabelFromUrl(url, name),
    type,
    initiatorType: String(resource.initiatorType || "other"),
    firstParty: pageOrigin && url?.origin ? url.origin === pageOrigin : true,
    startTimeMs,
    durationMs,
    responseEndMs,
    transferSize: positiveNumber(resource.transferSize),
    encodedBodySize: positiveNumber(resource.encodedBodySize),
    decodedBodySize: positiveNumber(resource.decodedBodySize),
    sizeBytes,
    renderBlockingStatus: String(resource.renderBlockingStatus || ""),
    protocol: String(resource.nextHopProtocol || resource.protocol || "")
  };
}

/** @param {WaterfallResource[]} resources
 * @param {{ capturedRows?: number, totalRows?: number, slowResources?: unknown[], renderBlockingCandidates?: unknown[] }} [details] */
function buildSummary(resources, details = {}) {
  /** @param {string} type */
  const byType = (type) => resources.filter((resource) => resource.type === type);
  const scriptResources = byType("script");
  const stylesheetResources = byType("stylesheet");
  const imageResources = byType("image");
  const fontResources = byType("font");
  const totalTransferBytes = sum(resources.map((resource) => resource.sizeBytes));
  /** @type {ResourceSummary} */
  const summary = {
    totalRequests: resources.length,
    capturedRows: details.capturedRows || resources.length,
    totalRows: details.totalRows || resources.length,
    totalTransferBytes,
    totalTransferDisplay: formatWaterfallBytes(totalTransferBytes),
    scriptRequests: scriptResources.length,
    scriptBytes: sum(scriptResources.map((resource) => resource.sizeBytes)),
    stylesheetRequests: stylesheetResources.length,
    stylesheetBytes: sum(stylesheetResources.map((resource) => resource.sizeBytes)),
    imageRequests: imageResources.length,
    imageBytes: sum(imageResources.map((resource) => resource.sizeBytes)),
    fontRequests: fontResources.length,
    fontBytes: sum(fontResources.map((resource) => resource.sizeBytes)),
    thirdPartyRequests: resources.filter((resource) => !resource.firstParty).length,
    slowRequests: details.slowResources?.length || 0,
    renderBlockingCandidates: details.renderBlockingCandidates?.length || 0,
    largestResourceBytes: Math.max(0, ...resources.map((resource) => resource.sizeBytes || 0)),
    longestDurationMs: Math.max(0, ...resources.map((resource) => resource.durationMs || 0)),
    sizeCoverage: totalTransferBytes > 0 ? "bytes-observed" : "bytes-unavailable"
  };
  summary.scriptBytesDisplay = formatWaterfallBytes(summary.scriptBytes);
  summary.stylesheetBytesDisplay = formatWaterfallBytes(summary.stylesheetBytes);
  summary.imageBytesDisplay = formatWaterfallBytes(summary.imageBytes);
  summary.fontBytesDisplay = formatWaterfallBytes(summary.fontBytes);
  return summary;
}

/** @param {WaterfallResource} resource
 * @param {NavigationTiming} [navigation] */
function isRenderBlockingCandidate(resource, navigation = {}) {
  const renderBlockingStatus = String(resource.renderBlockingStatus || "").toLowerCase();
  if (renderBlockingStatus === "blocking") return true;
  if (renderBlockingStatus === "non-blocking") return false;
  if (!["script", "stylesheet"].includes(resource.type)) return false;
  const cutoff = positiveNumber(navigation.domContentLoadedMs) || positiveNumber(navigation.loadEventMs) || 1500;
  return resource.startTimeMs <= Math.max(1500, cutoff);
}

/** @param {WaterfallResource[]} resources */
function summarizeThirdPartyHosts(resources) {
  /** @type {Map<string, Omit<ThirdPartyHost, "transferDisplay">>} */
  const hosts = new Map();
  for (const resource of resources) {
    if (resource.firstParty || !resource.host) continue;
    const current = hosts.get(resource.host) || { host: resource.host, requests: 0, transferBytes: 0, slowRequests: 0 };
    current.requests += 1;
    current.transferBytes += resource.sizeBytes || 0;
    if (resource.durationMs >= SLOW_RESOURCE_MS) current.slowRequests += 1;
    hosts.set(resource.host, current);
  }
  return [...hosts.values()]
    .sort((a, b) => b.requests - a.requests || b.transferBytes - a.transferBytes)
    .slice(0, 10)
    .map((host) => ({ ...host, transferDisplay: formatWaterfallBytes(host.transferBytes) }));
}

function classifyResource(initiatorType = "", pathname = "") {
  const type = String(initiatorType || "").toLowerCase();
  if (["script"].includes(type)) return "script";
  if (["css", "link"].includes(type) || /\.(css)(?:[?#]|$)/i.test(pathname)) return "stylesheet";
  if (["img", "image"].includes(type) || /\.(png|jpe?g|gif|webp|avif|svg)(?:[?#]|$)/i.test(pathname)) return "image";
  if (["font"].includes(type) || /\.(woff2?|ttf|otf|eot)(?:[?#]|$)/i.test(pathname)) return "font";
  if (["fetch", "xmlhttprequest", "beacon"].includes(type)) return "fetch";
  if (["iframe", "frame"].includes(type)) return "frame";
  if (["navigation"].includes(type)) return "document";
  return type || "other";
}

/** @param {WaterfallResource[]} [resources] */
const formatResourceList = (resources = [], mode = "size") =>
  resources
    .slice(0, 3)
    .map((resource) => {
      const value =
        mode === "duration" ? `${Math.round(resource.durationMs)}ms` : formatWaterfallBytes(resource.sizeBytes);
      return `${resourceLabel(resource)} (${value})`;
    })
    .join("; ");

/** @param {ThirdPartyHost[]} [hosts] */
const formatThirdPartyHosts = (hosts = []) =>
  hosts
    .slice(0, 3)
    .map((host) => `${host.host} (${host.requests})`)
    .join(", ") || "third-party hosts";

/** @param {{ label?: string, host?: string, url?: string }} [resource] */
const resourceLabel = (resource = {}) => resource.label || resource.host || resource.url || "resource";

/** @param {URL | null | undefined} url */
function resourceLabelFromUrl(url, fallback = "") {
  if (!url) return fallback.slice(0, 120);
  const path = url.pathname.split("/").filter(Boolean).pop() || url.hostname;
  return path.slice(0, 120);
}

/** @param {unknown} value */
function rounded(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.round(number) : 0;
}

/** @param {number[]} values */
const sum = (values) => values.reduce((total, value) => total + (Number(value) || 0), 0);
