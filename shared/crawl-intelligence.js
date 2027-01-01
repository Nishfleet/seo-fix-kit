import { cleanText } from "./text.js";
import { pathLabel } from "./url.js";
import { forCount } from "./for-count.js";

/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {{ url?: string, origin?: string, pages?: AuditPage[] }} CrawlReport */
/** @typedef {{ status?: string, sampleUrls?: { url?: string, lastmod?: string }[], summary?: { urlsDiscovered?: number, uncrawledInventoryUrls?: number } }} CrawlInventorySample */
/** @typedef {Readonly<{ href: string, text: string }>} LinkRow */
/** @typedef {(link: { href?: string, text?: string }, base: string) => LinkRow | null} LinkRowMaker */
/** @typedef {ReturnType<typeof pageRow>} PageRow */
/** @typedef {ReturnType<typeof contentFingerprint>} Fingerprint */
/** @typedef {PageRow & { fingerprint: Fingerprint }} ContentCandidate */
/** @typedef {ReturnType<typeof pageSummary>} PageSummary */
/** @typedef {ReturnType<typeof buildGraph>} LinkGraph */
/** @typedef {{ url: string, label: string, inboundLinks: number, depth: number | null }} LowInboundPage */
/** @typedef {{ url: string, label: string, depth: number | undefined }} DeepPage */
/** @typedef {{ similarityPercent: number, left: PageSummary, right: PageSummary }} SimilarPair */
/** @typedef {{ linkGraph: { nodes: { url: string, label: string, depth: number | null, inboundLinks: number, outboundInternalLinks: number }[], edges: LinkGraph["edges"] }, orphanInventoryCandidates: ReturnType<typeof inventoryOrphanCandidates>, lowInboundPages: LowInboundPage[], deepPages: DeepPage[], duplicateTitles: ReturnType<typeof duplicateGroups>, duplicateDescriptions: ReturnType<typeof duplicateGroups>, duplicateH1s: ReturnType<typeof duplicateGroups>, duplicateContentPairs: SimilarPair[], semanticDuplicatePairs: SimilarPair[], offTopicPages: (PageSummary & { relevancePercent: number })[], cannibalizationGroups: ReturnType<typeof keywordCannibalizationGroups>, parameterizedLinks: ReturnType<typeof parameterLinks> }} CrawlChecks */
/** @typedef {{ severity: string, title: string, proof: string, fix: string, confidence?: string, estimatedEffort?: string, workType?: string, acceptance?: string }} CrawlRepairInput */
/** @typedef {ReturnType<typeof buildCrawlIntelligence>} CrawlIntelligence */
/** @typedef {Extract<CrawlIntelligence, { status: "ready" }>} ReadyCrawlIntelligence */

const MAX_CONTENT_PAIR_CHECKS = 250;
/** @description Edges a report shows; the graph keeps no more, and counts the rest. */
const MAX_GRAPH_EDGES_KEPT = 200;
const DUPLICATE_CONTENT_THRESHOLD = 0.82;
const SEMANTIC_DUPLICATE_THRESHOLD = 0.85;
const OFF_TOPIC_THRESHOLD = 0.04;
const OFF_TOPIC_MIN_PAGES = 8;
const OFF_TOPIC_MIN_TOKENS = 120;
const NON_TOPICAL_PATH =
  /(?:privacy|terms|cookie|legal|imprint|impressum|contact|login|sign-?in|sign-?up|register|cart|checkout|account|search|sitemap|404)/i;
const DEEP_PAGE_THRESHOLD = 3;
const LOW_INBOUND_THRESHOLD = 1;
const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "best",
  "by",
  "for",
  "from",
  "home",
  "in",
  "is",
  "near",
  "of",
  "on",
  "or",
  "our",
  "page",
  "services",
  "the",
  "to",
  "with",
  "your"
]);

const PARAMETER_RISK_NAMES = new Set([
  "filter",
  "sort",
  "orderby",
  "page",
  "paged",
  "variant",
  "color",
  "size",
  "brand",
  "min_price",
  "max_price",
  "q",
  "s",
  "search"
]);

/** @param {CrawlReport} [report] @param {CrawlInventorySample} [crawlInventory] */
export function buildCrawlIntelligence(report = {}, crawlInventory = {}) {
  const startUrl = report.url || report.origin || "";
  const linkRow = sharedLinkRows();
  const pages = (report.pages || []).map((page) => pageRow(page, startUrl, linkRow));
  if (!pages.length) {
    return {
      status: /** @type {const} */ ("skipped"),
      source: "rendered-crawl-graph",
      summary: { crawledPages: 0 },
      repairOpportunities: []
    };
  }

  const graph = buildGraph(pages, report.url || pages[0]?.url || "");
  const duplicateTitles = duplicateGroups(pages, "title");
  const duplicateDescriptions = duplicateGroups(pages, "description");
  const duplicateH1s = duplicateGroups(pages, "h1");
  const candidates = contentCandidates(pages, report.pages || []);
  const duplicateContentPairs = contentSimilarityPairs(candidates);
  const { semanticDuplicatePairs, offTopicPages } = semanticChecks(candidates, duplicateContentPairs);
  const cannibalizationGroups = keywordCannibalizationGroups(pages);
  const parameterizedLinks = parameterLinks(pages);
  const orphanInventoryCandidates = inventoryOrphanCandidates(crawlInventory, graph);
  const lowInboundPages = pages
    .filter((page, index) => index > 0 && (graph.inboundCount.get(page.key) || 0) <= LOW_INBOUND_THRESHOLD)
    .map((page) => ({
      url: page.url,
      label: page.label,
      inboundLinks: graph.inboundCount.get(page.key) || 0,
      depth: graph.depth.get(page.key) ?? null
    }))
    .slice(0, 20);
  const deepPages = pages
    .filter((page) => (graph.depth.get(page.key) || 0) > DEEP_PAGE_THRESHOLD)
    .map((page) => ({ url: page.url, label: page.label, depth: graph.depth.get(page.key) }))
    .slice(0, 20);

  /** @type {CrawlChecks} */
  const checks = {
    linkGraph: {
      nodes: pages.map((page) => ({
        url: page.url,
        label: page.label,
        depth: graph.depth.get(page.key) ?? null,
        inboundLinks: graph.inboundCount.get(page.key) || 0,
        outboundInternalLinks: graph.outboundCount.get(page.key) || 0
      })),
      edges: graph.edges
    },
    orphanInventoryCandidates,
    lowInboundPages,
    deepPages,
    duplicateTitles,
    duplicateDescriptions,
    duplicateH1s,
    duplicateContentPairs,
    semanticDuplicatePairs,
    offTopicPages,
    cannibalizationGroups,
    parameterizedLinks
  };
  const repairOpportunities = crawlIntelligenceRepairs(checks, crawlInventory);
  const summary = {
    crawledPages: pages.length,
    linkedEdges: graph.edgeCount,
    maxDepth: maxNumber([...graph.depth.values()]),
    averageInboundLinks: average([...graph.inboundCount.values()]),
    orphanInventoryCandidates: orphanInventoryCandidates.length,
    lowInboundPages: lowInboundPages.length,
    deepPages: deepPages.length,
    duplicateTitleGroups: duplicateTitles.length,
    duplicateDescriptionGroups: duplicateDescriptions.length,
    duplicateH1Groups: duplicateH1s.length,
    duplicateContentPairs: duplicateContentPairs.length,
    semanticDuplicatePairs: semanticDuplicatePairs.length,
    offTopicPages: offTopicPages.length,
    cannibalizationGroups: cannibalizationGroups.length,
    parameterizedLinks: parameterizedLinks.length,
    repairOpportunityCount: repairOpportunities.length
  };

  return {
    status: /** @type {const} */ ("ready"),
    source: "rendered-crawl-graph",
    note: "Based on the internal links and text of the pages loaded, plus a sample of your sitemap. Keyword overlap is a rule of thumb, not rank-tracking data.",
    summary,
    checks,
    repairOpportunities
  };
}

/** @param {Partial<CrawlIntelligence>} [audit] */
export function crawlIntelligenceBriefLines(audit = {}) {
  if (audit.status !== "ready") return [];
  /** @type {Partial<ReadyCrawlIntelligence["summary"]>} */
  const summary = audit.summary || {};
  const lines = [
    "## Crawl intelligence audit",
    "",
    `Rendered crawl pages: ${summary.crawledPages || 0}`,
    `Rendered internal link edges: ${summary.linkedEdges || 0}`,
    `Maximum rendered crawl depth: ${summary.maxDepth || 0}`,
    `Sitemap orphan candidates: ${summary.orphanInventoryCandidates || 0}`,
    `Duplicate title groups: ${summary.duplicateTitleGroups || 0}`,
    `Duplicate content pairs: ${summary.duplicateContentPairs || 0}`,
    `Keyword cannibalization groups: ${summary.cannibalizationGroups || 0}`,
    `Parameterized internal links: ${summary.parameterizedLinks || 0}`,
    ""
  ];

  if (audit.repairOpportunities?.length) {
    lines.push("### Crawl-intelligence repair actions", "");
    for (const item of audit.repairOpportunities.slice(0, 8)) {
      lines.push(
        `${item.priority}. [${String(item.severity).replace(/^./, (first) => first.toUpperCase())}] ${item.title}`
      );
      lines.push(`   Proof: ${item.proof}`);
      lines.push(`   Fix: ${item.fix}`);
      lines.push(`   Done when: ${item.acceptance}`);
    }
    lines.push("");
  } else {
    lines.push("No link structure problems found in this crawl.", "");
  }

  return lines;
}

/** @param {Partial<CrawlIntelligence>} [audit] */
export function crawlIntelligenceSummaryCopy(audit = {}) {
  if (audit.status !== "ready") return "Link structure analysis is not available for this report.";
  /** @type {Partial<ReadyCrawlIntelligence["summary"]>} */
  const summary = audit.summary || {};
  return `${summary.linkedEdges || 0} internal ${forCount(summary.linkedEdges, "link", "links")} across ${summary.crawledPages || 0} ${forCount(summary.crawledPages, "page", "pages")}. ${summary.orphanInventoryCandidates || 0} sitemap ${forCount(summary.orphanInventoryCandidates, "page with no links to it", "pages with no links to them")}, ${summary.duplicateContentPairs || 0} near-duplicate page ${forCount(summary.duplicateContentPairs, "pair", "pairs")}, ${summary.cannibalizationGroups || 0} ${forCount(summary.cannibalizationGroups, "group", "groups")} of pages competing for the same search.`;
}

/** @description The pages whose text is compared for duplicates: the first MAX_CONTENT_PAIR_CHECKS with at least 40 words that count. Only these get a fingerprint, so a 1,000-page crawl doesn't tokenise every page's text at once. */
/** @param {PageRow[]} [rows] @param {AuditPage[]} [pages] */
function contentCandidates(rows = [], pages = []) {
  /** @type {ContentCandidate[]} */
  const candidates = [];
  for (let index = 0; index < rows.length && candidates.length < MAX_CONTENT_PAIR_CHECKS; index += 1) {
    const page = pages[index] || {};
    const text = cleanText(page.rendered?.bodyText || page.static?.bodyText || "", 6000);
    const fingerprint = contentFingerprint(text);
    if (fingerprint.tokens.length >= 40) candidates.push({ ...rows[index], fingerprint });
  }
  return candidates;
}

/** @description One `{ href, text }` row per distinct link for the whole crawl, so the header and footer links on every page are built once. */
/** @returns {LinkRowMaker} */
function sharedLinkRows() {
  /** @type {Map<string, string>} */
  const hrefs = new Map();
  /** @type {Map<string, LinkRow>} */
  const rows = new Map();
  return (link, base) => {
    const raw = link.href || "";
    const hrefKey = `${base}\n${raw}`;
    let href = hrefs.get(hrefKey);
    if (href === undefined) {
      href = normalizeUrl(raw, base);
      hrefs.set(hrefKey, href);
    }
    if (!href) return null;
    const text = cleanText(link.text || "", 120);
    const rowKey = `${href}\n${text}`;
    let row = rows.get(rowKey);
    if (!row) {
      row = Object.freeze({ href, text });
      rows.set(rowKey, row);
    }
    return row;
  };
}

/** @param {AuditPage} [page] @param {string} [startUrl] @param {LinkRowMaker} [linkRow] */
function pageRow(page = {}, startUrl = "", linkRow = sharedLinkRows()) {
  const rendered = page.rendered || {};
  const fallback = page.static || {};
  const url = rendered.finalUrl || page.finalUrl || page.url || "";
  const title = cleanText(rendered.title || fallback.title || "", 180);
  const h1 = cleanText(rendered.h1s?.[0] || fallback.h1s?.[0] || "", 180);
  const description = cleanText(rendered.description || fallback.description || "", 260);
  const links = /** @type {LinkRow[]} filter(Boolean) drops the links that are not http or https */ (
    (rendered.internalLinks || fallback.internalLinks || [])
      .map((link) => linkRow(link, startUrl || url))
      .filter(Boolean)
  );
  return {
    url,
    key: canonicalKey(url),
    label: pathLabel(url),
    title,
    h1,
    description,
    canonical: rendered.canonical || fallback.canonical || "",
    robots: rendered.robots || fallback.robots || "",
    wordCount: Number(rendered.wordCount || fallback.wordCount || 0),
    primaryKeyword: primaryKeyword(title || h1 || pathLabel(url)),
    links
  };
}

/** @param {PageRow[]} [pages] @param {string} [startUrl] */
function buildGraph(pages = [], startUrl = "") {
  const pageKeys = new Set(pages.map((page) => page.key));
  const startKey = canonicalKey(startUrl || pages[0]?.url || "");
  const inboundCount = new Map(pages.map((page) => [page.key, 0]));
  const outboundCount = new Map(pages.map((page) => [page.key, 0]));
  const adjacency = new Map(pages.map((page) => [page.key, /** @type {string[]} */ ([])]));
  const keyOf = memoizedBy(canonicalKey);
  /** @type {{ from: string, to: string, text: string }[]} */
  const edges = [];
  /** @type {Set<string>} */
  const linkedTargets = new Set();
  let edgeCount = 0;

  for (const page of pages) {
    for (const link of page.links) {
      const targetKey = keyOf(link.href);
      if (!pageKeys.has(targetKey)) continue;
      if (targetKey === page.key) continue;
      edgeCount += 1;
      linkedTargets.add(targetKey);
      if (edges.length < MAX_GRAPH_EDGES_KEPT) edges.push({ from: page.url, to: link.href, text: link.text });
      adjacency.get(page.key)?.push(targetKey);
      inboundCount.set(targetKey, (inboundCount.get(targetKey) || 0) + 1);
      outboundCount.set(page.key, (outboundCount.get(page.key) || 0) + 1);
    }
  }

  /** @type {Map<string, number>} */
  const depth = new Map();
  const first = pageKeys.has(startKey) ? startKey : pages[0]?.key;
  const queue = first ? [first] : [];
  if (first) depth.set(first, 0);
  for (let head = 0; head < queue.length; head += 1) {
    const key = queue[head];
    for (const nextKey of adjacency.get(key) || []) {
      if (depth.has(nextKey)) continue;
      depth.set(nextKey, Number(depth.get(key)) + 1);
      queue.push(nextKey);
    }
  }

  return { edges, edgeCount, linkedTargets, inboundCount, outboundCount, adjacency, depth };
}

/** @description `fn` remembering its answer for each argument, for the same few thousand links seen on every page. */
/** @template A, R @param {(value: A) => R} fn @returns {(value: A) => R} */
function memoizedBy(fn) {
  /** @type {Map<A, R>} */
  const known = new Map();
  return (value) => {
    if (known.has(value)) return /** @type {R} has() just found it */ (known.get(value));
    const answer = fn(value);
    known.set(value, answer);
    return answer;
  };
}

/** @param {PageRow[]} pages @param {"title" | "description" | "h1"} field */
function duplicateGroups(pages = [], field) {
  /** @type {Map<string, { value: string, pages: PageSummary[] }>} */
  const groups = new Map();
  for (const page of pages) {
    const raw = page[field] || "";
    const key = normalizeText(raw);
    if (!key || key.length < 12) continue;
    const current = groups.get(key) || { value: raw, pages: [] };
    current.pages.push(pageSummary(page));
    groups.set(key, current);
  }
  return [...groups.values()]
    .filter((group) => group.pages.length > 1)
    .sort((a, b) => b.pages.length - a.pages.length)
    .slice(0, 10);
}

/** @param {ContentCandidate[]} [candidates] */
function contentSimilarityPairs(candidates = []) {
  /** @type {SimilarPair[]} */
  const pairs = [];
  for (let leftIndex = 0; leftIndex < candidates.length; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < candidates.length; rightIndex += 1) {
      const left = candidates[leftIndex];
      const right = candidates[rightIndex];
      const similarity = jaccard(left.fingerprint.tokenSet, right.fingerprint.tokenSet);
      if (similarity < DUPLICATE_CONTENT_THRESHOLD) continue;
      pairs.push({
        similarityPercent: Math.round(similarity * 100),
        left: pageSummary(left),
        right: pageSummary(right)
      });
    }
  }
  return pairs.sort((a, b) => b.similarityPercent - a.similarityPercent).slice(0, 10);
}

/** @param {string[][]} [tokenLists] */
export function tfidfVectors(tokenLists = []) {
  /** @type {Map<string, number>} */
  const documentFrequency = new Map();
  for (const tokens of tokenLists)
    for (const token of new Set(tokens)) documentFrequency.set(token, (documentFrequency.get(token) || 0) + 1);
  const total = tokenLists.length;
  return tokenLists.map((tokens) => {
    /** @type {Map<string, number>} */
    const counts = new Map();
    for (const token of tokens) counts.set(token, (counts.get(token) || 0) + 1);
    /** @type {Map<string, number>} */
    const vector = new Map();
    let norm = 0;
    for (const [token, count] of counts) {
      const weight = (1 + Math.log(count)) * Math.log((1 + total) / (1 + Number(documentFrequency.get(token))));
      if (weight <= 0) continue;
      vector.set(token, weight);
      norm += weight * weight;
    }
    norm = Math.sqrt(norm);
    if (norm > 0) for (const [token, weight] of vector) vector.set(token, weight / norm);
    return vector;
  });
}

/** @param {Map<string, number>} [left] @param {Map<string, number>} [right] */
export function cosine(left = new Map(), right = new Map()) {
  const [small, large] = left.size <= right.size ? [left, right] : [right, left];
  let sum = 0;
  for (const [token, weight] of small) sum += weight * (large.get(token) || 0);
  return sum;
}

/** @param {ContentCandidate[]} [candidates] @param {SimilarPair[]} [lexicalPairs] */
function semanticChecks(candidates = [], lexicalPairs = []) {
  if (candidates.length < 2) return { semanticDuplicatePairs: [], offTopicPages: [] };
  const vectors = tfidfVectors(candidates.map((page) => page.fingerprint.tokens));
  const lexical = new Set(lexicalPairs.map((pair) => [pair.left.url, pair.right.url].sort().join(" ")));
  /** @type {SimilarPair[]} */
  const semanticDuplicatePairs = [];
  for (let leftIndex = 0; leftIndex < candidates.length; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < candidates.length; rightIndex += 1) {
      const left = candidates[leftIndex];
      const right = candidates[rightIndex];
      if (lexical.has([left.url, right.url].sort().join(" "))) continue;
      const similarity = cosine(vectors[leftIndex], vectors[rightIndex]);
      if (similarity < SEMANTIC_DUPLICATE_THRESHOLD) continue;
      semanticDuplicatePairs.push({
        similarityPercent: Math.round(similarity * 100),
        left: pageSummary(left),
        right: pageSummary(right)
      });
    }
  }
  /** @type {CrawlChecks["offTopicPages"]} */
  const offTopicPages = [];
  if (candidates.length >= OFF_TOPIC_MIN_PAGES) {
    /** @type {Map<string, number>} */
    const centroid = new Map();
    for (const vector of vectors)
      for (const [token, weight] of vector) centroid.set(token, (centroid.get(token) || 0) + weight);
    candidates.forEach((page, index) => {
      if (index === 0 || page.fingerprint.tokens.length < OFF_TOPIC_MIN_TOKENS || NON_TOPICAL_PATH.test(page.label))
        return;
      /** @type {Map<string, number>} */
      const others = new Map();
      let norm = 0;
      for (const [token, weight] of centroid) {
        const rest = weight - (vectors[index].get(token) || 0);
        if (rest <= 1e-9) continue;
        others.set(token, rest);
        norm += rest * rest;
      }
      norm = Math.sqrt(norm);
      if (!norm) return;
      const similarity = cosine(vectors[index], others) / norm;
      if (similarity < OFF_TOPIC_THRESHOLD)
        offTopicPages.push({ ...pageSummary(page), relevancePercent: Math.round(similarity * 100) });
    });
  }
  return {
    semanticDuplicatePairs: semanticDuplicatePairs
      .sort((a, b) => b.similarityPercent - a.similarityPercent)
      .slice(0, 10),
    offTopicPages: offTopicPages.sort((a, b) => a.relevancePercent - b.relevancePercent).slice(0, 10)
  };
}

/** @param {PageRow[]} [pages] */
function keywordCannibalizationGroups(pages = []) {
  /** @type {Map<string, { keyword: string, pages: PageSummary[] }>} */
  const groups = new Map();
  for (const page of pages) {
    const keyword = page.primaryKeyword;
    if (!keyword || keyword.split(" ").length < 2) continue;
    const current = groups.get(keyword) || { keyword, pages: [] };
    current.pages.push(pageSummary(page));
    groups.set(keyword, current);
  }
  return [...groups.values()]
    .filter((group) => group.pages.length > 1)
    .sort((a, b) => b.pages.length - a.pages.length)
    .slice(0, 10);
}

/** @param {PageRow[]} [pages] */
function parameterLinks(pages = []) {
  /** @type {{ pageUrl: string, pageLabel: string, href: string, text: string }[]} */
  const links = [];
  for (const page of pages) {
    for (const link of page.links) {
      if (!parameterRisk(link.href)) continue;
      links.push({ pageUrl: page.url, pageLabel: page.label, href: link.href, text: link.text });
    }
  }
  return dedupeBy(links, (link) => link.href).slice(0, 30);
}

/** @param {CrawlInventorySample} [crawlInventory] @param {Partial<LinkGraph>} [graph] */
function inventoryOrphanCandidates(crawlInventory = {}, graph = {}) {
  if (!["ready", "empty"].includes(String(crawlInventory.status))) return [];
  const linkedTargets = graph.linkedTargets || new Set((graph.edges || []).map((edge) => canonicalKey(edge.to)));
  const crawlNodes = new Set([...(graph.inboundCount?.keys?.() || [])]);
  return (crawlInventory.sampleUrls || [])
    .map((item) => ({ url: item.url || "", label: pathLabel(item.url || ""), lastmod: item.lastmod || "" }))
    .filter((item) => item.url && !linkedTargets.has(canonicalKey(item.url)) && !crawlNodes.has(canonicalKey(item.url)))
    .slice(0, 20);
}

/** @param {Partial<CrawlChecks>} [checks] @param {CrawlInventorySample} [crawlInventory] */
function crawlIntelligenceRepairs(checks = {}, crawlInventory = {}) {
  /** @type {(CrawlRepairInput & { priority: number, confidence: string, estimatedEffort: string, workType: string, acceptance: string })[]} */
  const items = [];
  /** @param {CrawlRepairInput} item */
  const add = (item) => {
    items.push({
      priority: items.length + 1,
      confidence: item.confidence || "needs-review",
      estimatedEffort: item.estimatedEffort || "30-90 min",
      workType: item.workType || "technical",
      acceptance: item.acceptance || "Rerun the audit. This problem no longer shows.",
      ...item
    });
  };

  if (checks.orphanInventoryCandidates?.length) {
    add({
      severity: "warning",
      title: "Sitemap URLs are not linked in the rendered crawl sample",
      proof: `${checks.orphanInventoryCandidates.length} sitemap URL${checks.orphanInventoryCandidates.length === 1 ? "" : "s"} from the inventory sample did not appear in rendered internal links, including ${checks.orphanInventoryCandidates[0].url}.`,
      fix: "Link to important sitemap pages from your other pages with normal internal links, or remove unimportant orphan pages from the sitemap.",
      estimatedEffort: "30-90 min",
      acceptance: "Important sitemap pages are linked from related pages."
    });
  } else if ((crawlInventory.summary?.uncrawledInventoryUrls || 0) > 0) {
    add({
      severity: "notice",
      title: "Sitemap inventory exceeds rendered proof depth",
      proof: `${crawlInventory.summary?.uncrawledInventoryUrls} sitemap URL${crawlInventory.summary?.uncrawledInventoryUrls === 1 ? "" : "s"} ${forCount(crawlInventory.summary?.uncrawledInventoryUrls, "was", "were")} discovered beyond the selected rendered crawl depth.`,
      fix: "Raise the page limit for this site, or audit your most important sitemap sections first.",
      confidence: "needs-review",
      estimatedEffort: "5-15 min"
    });
  }

  if (checks.deepPages?.length) {
    add({
      severity: "notice",
      title: "Important pages are too deep in the rendered link graph",
      proof: `${checks.deepPages.length} crawled page${checks.deepPages.length === 1 ? "" : "s"} appeared deeper than ${DEEP_PAGE_THRESHOLD} clicks, including ${checks.deepPages[0].label} at depth ${checks.deepPages[0].depth}.`,
      fix: "Link to these pages from hub, category, footer or menu pages so each is within three clicks of the home page."
    });
  }

  if (checks.duplicateTitles?.length) {
    add({
      severity: "warning",
      title: "Duplicate title tags across crawled pages",
      proof: `${checks.duplicateTitles.length} duplicate title group${checks.duplicateTitles.length === 1 ? "" : "s"} found, including "${checks.duplicateTitles[0].value}" on ${checks.duplicateTitles[0].pages.length} ${forCount(checks.duplicateTitles[0].pages.length, "page", "pages")}.`,
      fix: "Give each page its own title that says what that page is about.",
      workType: "content",
      acceptance: "Every page you want in search has its own title."
    });
  }

  if (checks.duplicateDescriptions?.length) {
    add({
      severity: "notice",
      title: "Duplicate meta descriptions across crawled pages",
      proof: `${checks.duplicateDescriptions.length} duplicate description group${checks.duplicateDescriptions.length === 1 ? "" : "s"} found.`,
      fix: "Write a different description for each page you want in search. Noindex or merge pages that are duplicates.",
      workType: "content"
    });
  }

  if (checks.duplicateContentPairs?.length) {
    add({
      severity: "warning",
      title: "Near-duplicate rendered content",
      proof: `${checks.duplicateContentPairs.length} near-duplicate page pair${checks.duplicateContentPairs.length === 1 ? "" : "s"} found, led by ${checks.duplicateContentPairs[0].left.label} and ${checks.duplicateContentPairs[0].right.label} at ${checks.duplicateContentPairs[0].similarityPercent}% similarity.`,
      fix: "Merge duplicates with a canonical tag or a redirect, or rewrite the pages so each covers its own topic with useful content.",
      workType: "content",
      estimatedEffort: "1-3 hours"
    });
  }

  if (checks.semanticDuplicatePairs?.length) {
    const top = checks.semanticDuplicatePairs[0];
    add({
      severity: "warning",
      title: "Pages cover the same topic in different words",
      proof: `${checks.semanticDuplicatePairs.length} page pair${checks.semanticDuplicatePairs.length === 1 ? "" : "s"} ${forCount(checks.semanticDuplicatePairs.length, "uses", "use")} the same distinctive vocabulary though the wording differs, led by ${top.left.label} and ${top.right.label} at ${top.similarityPercent}% topical overlap.`,
      fix: "Decide which page should rank for the topic. Merge the other into it with a 301 redirect, or rewrite it so it answers a clearly different question.",
      workType: "content",
      estimatedEffort: "1-3 hours",
      acceptance: "Each crawled page covers a topic no other page covers."
    });
  }

  if (checks.offTopicPages?.length) {
    add({
      severity: "notice",
      title: "Pages are off-topic for the rest of the site",
      proof: `${checks.offTopicPages.length} crawled page${checks.offTopicPages.length === 1 ? "" : "s"} ${forCount(checks.offTopicPages.length, "shares", "share")} almost no distinctive vocabulary with the rest of the site, including ${listedLabels(checks.offTopicPages)}.`,
      fix: "Check whether each page serves your visitors. Link it into a relevant section and tie it to your main topics, move it to a site where it fits, or noindex or remove it if it doesn't belong.",
      workType: "content",
      estimatedEffort: "30-90 min",
      acceptance: "Every indexable page belongs to one of the site's main topics."
    });
  }

  if (checks.cannibalizationGroups?.length) {
    add({
      severity: "notice",
      title: "Keyword cannibalization candidates",
      proof: `${checks.cannibalizationGroups.length} query-intent group${checks.cannibalizationGroups.length === 1 ? "" : "s"} had multiple crawled pages, including "${checks.cannibalizationGroups[0].keyword}" across ${checks.cannibalizationGroups[0].pages.length} ${forCount(checks.cannibalizationGroups[0].pages.length, "page", "pages")}.`,
      fix: "Pick one main page per search topic, merge overlapping pages, and add internal links from the others to the main page.",
      confidence: "needs-review",
      workType: "content"
    });
  }

  if (checks.parameterizedLinks?.length) {
    add({
      severity: "notice",
      title: "Parameterized internal URLs may waste crawl budget",
      proof: `${checks.parameterizedLinks.length} rendered internal URL${checks.parameterizedLinks.length === 1 ? "" : "s"} used filter, sort, search, pagination, or variant parameters, including ${checks.parameterizedLinks[0].href}.`,
      fix: "Set a canonical tag on duplicate URLs with ?parameters, noindex low-value variants, and link to the plain canonical URL where you can."
    });
  }

  if (checks.lowInboundPages?.length) {
    add({
      severity: "notice",
      title: "Low-inbound pages need stronger internal links",
      proof: `${checks.lowInboundPages.length} crawled page${checks.lowInboundPages.length === 1 ? "" : "s"} had ${LOW_INBOUND_THRESHOLD} or fewer rendered inbound links.`,
      fix: "Add internal links to these pages from hub pages, the menu, related-content blocks or checkout and contact paths.",
      confidence: "needs-review"
    });
  }

  return items;
}

/** @param {{ label: string }[]} [items] */
function listedLabels(items = []) {
  const shown = items.slice(0, 4).map((item) => item.label);
  return items.length > 4 ? `${shown.join(", ")} and ${items.length - 4} more` : shown.join(", ");
}

/** @param {string} [text] */
function contentFingerprint(text = "") {
  const tokens = normalizeText(text)
    .split(" ")
    .filter((token) => token.length > 2 && !STOP_WORDS.has(token))
    .slice(0, 600);
  return { tokens, tokenSet: new Set(tokens) };
}

/** @param {string} [value] */
function primaryKeyword(value = "") {
  const tokens = normalizeText(value)
    .split(" ")
    .filter((token) => token.length > 2 && !STOP_WORDS.has(token))
    .slice(0, 4);
  if (tokens.length < 2) return "";
  return tokens.slice(0, Math.min(tokens.length, 3)).join(" ");
}

/** @param {string} [value] */
function parameterRisk(value = "") {
  try {
    const url = new URL(value);
    for (const key of url.searchParams.keys()) {
      const normalized = key.toLowerCase();
      if (PARAMETER_RISK_NAMES.has(normalized)) return true;
      if (/^(filter|utm_|ref|session|sid|attribute|pa_)/i.test(normalized)) return true;
    }
    return false;
  } catch {
    return false;
  }
}

/** @param {{ url?: string, label?: string, title?: string, h1?: string, wordCount?: number }} [page] */
const pageSummary = (page = {}) => ({
  url: page.url || "",
  label: page.label || pathLabel(page.url || ""),
  title: page.title || "",
  h1: page.h1 || "",
  wordCount: page.wordCount || 0
});

/** @param {string} [value] @param {string} [base] */
function normalizeUrl(value = "", base = "") {
  try {
    const url = new URL(value, base || undefined);
    if (!["http:", "https:"].includes(url.protocol)) return "";
    url.hash = "";
    return url.href;
  } catch {
    return "";
  }
}

/** @param {string} [value] */
function canonicalKey(value = "") {
  try {
    const url = new URL(value);
    url.hash = "";
    if (url.pathname !== "/") url.pathname = url.pathname.replace(/\/+$/, "");
    url.hostname = url.hostname.toLowerCase().replace(/^www\./, "");
    return url.href;
  } catch {
    return String(value || "")
      .replace(/#.*$/, "")
      .replace(/\/+$/, "");
  }
}

/** @param {unknown} [value] */
const normalizeText = (value = "") =>
  String(value || "")
    .toLowerCase()
    .replace(/&[a-z0-9#]+;/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** @param {Set<string>} [left] @param {Set<string>} [right] */
function jaccard(left = new Set(), right = new Set()) {
  if (!left.size || !right.size) return 0;
  let overlap = 0;
  for (const token of left) {
    if (right.has(token)) overlap += 1;
  }
  return overlap / (left.size + right.size - overlap);
}

/** @template T @param {T[]} items @param {(item: T) => unknown} keyFn */
function dedupeBy(items = [], keyFn) {
  const seen = new Set();
  return items.filter((item) => {
    const key = keyFn(item);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** @param {number[]} [values] */
const maxNumber = (values = []) => values.reduce((max, value) => Math.max(max, Number(value) || 0), 0);

/** @param {unknown[]} [values] */
function average(values = []) {
  const numbers = values.map(Number).filter((value) => Number.isFinite(value));
  if (!numbers.length) return 0;
  return Math.round((numbers.reduce((total, value) => total + value, 0) / numbers.length) * 10) / 10;
}
