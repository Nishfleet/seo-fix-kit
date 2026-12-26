import { cosine, tfidfVectors } from "./crawl-intelligence.js";

export { redirectExport } from "./redirect-export.js";

/** @typedef {{ url?: string, finalUrl?: string, title?: string, h1?: string, description?: string, status?: number, indexable?: boolean, indexabilityReasons?: string[], images?: unknown[], wordCount?: number, internalLinks?: number, schemaTypes?: string[], score?: number | null }} MigrationPage */
/** @typedef {{ url?: string, pageSummaries?: MigrationPage[] | null, searchPerformance?: { pages?: { url?: string, clicks?: number }[] | null } | null, backlinkAudit?: { rows?: { targetUrl?: string, target?: string }[] | null } | null, crawlInventory?: { sampleUrls?: (string | { url?: string } | null)[] | null } | null }} MigrationReport */
/** @typedef {{ title?: string, h1?: string, description?: string, status?: unknown, clicks?: unknown, backlinks?: unknown }} SourceExtra */
/** @typedef {{ url: string, path: string, file?: boolean, sources: string[], clicks: number, backlinks: number, title: string, h1: string, description: string, status?: unknown }} LegacyUrl */
/** @typedef {MigrationPage & { url: string, path: string }} LiveTarget */
/** @typedef {{ url: string, path: string }} FileTarget */
/** @typedef {{ byPath: Map<string, FileTarget>, byName: Map<string, FileTarget[]> }} FileTargets */
/** @typedef {"keep" | "high" | "medium" | "low" | "none"} RedirectConfidence */
/** @typedef {{ from: string, fromUrl: string, clicks: number, backlinks: number, sources: string[], file?: boolean }} RedirectBase */
/** @typedef {RedirectBase & { to: string, toUrl: string, confidence: RedirectConfidence, reason: string, similarity?: number }} RedirectRow */
/** @typedef {"critical" | "warning" | "notice"} ChangeSeverity */
/** @typedef {{ field: string, severity: ChangeSeverity, label: string, before: unknown, after: unknown }} PageChange */
/** @typedef {{ from?: string, to?: string, confidence?: string }} RedirectRowInput */

/** @param {unknown} payload @param {number} [limit] */
export function parseWaybackUrls(payload, limit = MIGRATION_URL_LIMIT) {
  if (!Array.isArray(payload) || payload.length < 2) return [];
  const column = Array.isArray(payload[0]) ? payload[0].indexOf("original") : -1;
  if (column < 0) return [];
  const seen = new Set();
  /** @type {string[]} */
  const urls = [];
  for (const row of payload.slice(1)) {
    const value = String(Array.isArray(row) ? row[column] || "" : "").replace(/:80(?=\/)/, "");
    if (!/^https?:\/\//i.test(value) || seen.has(value)) continue;
    seen.add(value);
    urls.push(value);
    if (urls.length >= limit) break;
  }
  return urls;
}

/** @param {string} host @param {number} [limit] */
export const waybackListUrl = (host, limit = MIGRATION_URL_LIMIT) =>
  `https://web.archive.org/cdx/search/cdx?${new URLSearchParams({
    url: `${host}/*`,
    output: "json",
    fl: "original",
    collapse: "urlkey",
    filter: "statuscode:200",
    limit: String(limit)
  })}`;

export const MIGRATION_URL_LIMIT = 5000;

const STOP_WORDS = new Set(
  "a an and are as at be by for from how in is it of on or our the to we what with you your www html htm php aspx index page home".split(
    " "
  )
);
const ASSET = /\.(?:css|js|mjs|map|json|xml|txt|ico|woff2?|ttf|otf|eot|gz)$/i;
const FILE = /\.(?:png|jpe?g|gif|webp|avif|svg|pdf|docx?|xlsx?|pptx?|csv|zip|mp4|webm|mov|mp3)$/i;
/** @param {unknown} [path] */
const fileName = (path = "") => {
  const name = String(path).split(/[?#]/)[0].split("/").pop() || "";
  try {
    return decodeURIComponent(name).toLowerCase();
  } catch {
    return name.toLowerCase();
  }
};

/** @param {unknown} value */
function parse(value) {
  try {
    const url = new URL(String(value || "").trim());
    return /^https?:$/.test(url.protocol) ? url : null;
  } catch {
    return null;
  }
}

/** @param {unknown} [host] */
const bareHost = (host = "") =>
  String(host)
    .toLowerCase()
    .replace(/^www\./, "");

/** @param {unknown} value */
export function addressOf(value) {
  const url = parse(value);
  if (!url) return "";
  return `${url.pathname || "/"}${url.search}`;
}

/** @param {unknown} [path] */
export function loosePath(path = "") {
  let value = String(path).split(/[?#]/)[0].toLowerCase();
  try {
    value = decodeURIComponent(value);
  } catch {
    value = String(value);
  }
  value = value
    .replace(/\/index\.(?:html?|php|aspx?)$/, "/")
    .replace(/\.(?:html?|php|aspx?)$/, "")
    .replace(/\/+/g, "/")
    .replace(/\/$/, "");
  return value || "/";
}

/** @param {unknown} [path] */
const slugOf = (path = "") => loosePath(path).split("/").filter(Boolean).at(-1) || "";

/** @param {unknown} [text] */
function words(text = "") {
  return String(text)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 1 && !STOP_WORDS.has(word) && !/^\d+$/.test(word));
}

/** @param {{ title?: unknown, h1?: unknown, description?: unknown, path?: unknown }} page */
const pageTokens = (page) => [
  ...words(page.title),
  ...words(page.title),
  ...words(page.h1),
  ...words(page.description),
  ...words(loosePath(page.path).replace(/[/_-]+/g, " "))
];

/** @param {Map<string, LegacyUrl>} map @param {unknown} url @param {string} host @param {string} source @param {SourceExtra} [extra] */
function addSource(map, url, host, source, extra = {}) {
  const parsed = parse(url);
  if (!parsed || bareHost(parsed.hostname) !== bareHost(host) || ASSET.test(parsed.pathname)) return;
  const path = addressOf(parsed.href);
  const key = loosePath(path) + (parsed.search ? parsed.search : "");
  let entry = map.get(key);
  if (!entry) {
    if (map.size >= MIGRATION_URL_LIMIT) return;
    entry = {
      url: parsed.href,
      path,
      ...(FILE.test(parsed.pathname) ? { file: true } : {}),
      sources: [],
      clicks: 0,
      backlinks: 0,
      title: "",
      h1: "",
      description: ""
    };
    map.set(key, entry);
  }
  if (!entry.sources.includes(source)) entry.sources.push(source);
  entry.clicks += Number(extra.clicks) || 0;
  entry.backlinks += Number(extra.backlinks) || 0;
  for (const field of /** @type {const} */ (["title", "h1", "description"]))
    if (!entry[field] && extra[field]) entry[field] = extra[field];
  if (extra.status) entry.status = extra.status;
}

/** @param {MigrationReport} [report] @param {{ sitemapUrls?: unknown[], extraUrls?: unknown[], archiveUrls?: unknown[] }} [options] */
export function legacyUrls(report = {}, { sitemapUrls = [], extraUrls = [], archiveUrls = [] } = {}) {
  const host = parse(report.url)?.hostname || "";
  /** @type {Map<string, LegacyUrl>} */
  const map = new Map();
  for (const page of report.pageSummaries || []) {
    addSource(map, page.url, host, "crawl", {
      title: page.title,
      h1: page.h1,
      description: page.description,
      status: page.status
    });
  }
  for (const page of report.pageSummaries || [])
    for (const image of page.images || []) addSource(map, image, host, "crawl");
  for (const page of report.searchPerformance?.pages || [])
    addSource(map, page.url, host, "search", { clicks: page.clicks });
  /** @type {Map<string, number>} */
  const linked = new Map();
  for (const row of report.backlinkAudit?.rows || []) {
    const target = row.targetUrl || row.target;
    if (target) linked.set(target, (linked.get(target) || 0) + 1);
  }
  for (const [url, count] of linked) addSource(map, url, host, "links", { backlinks: count });
  for (const item of [...(report.crawlInventory?.sampleUrls || []), ...sitemapUrls])
    addSource(
      map,
      typeof item === "string" ? item : /** @type {{ url?: unknown } | null | undefined} */ (item)?.url,
      host,
      "sitemap"
    );
  for (const url of archiveUrls) addSource(map, url, host, "archive");
  for (const raw of extraUrls) {
    const value = String(raw || "").trim();
    const absolute = value.startsWith("/") && host ? `https://${host}${value}` : value;
    addSource(map, absolute, host, "list");
  }
  return [...map.values()].sort(byValue);
}

/** @param {LegacyUrl} a @param {LegacyUrl} b */
const byValue = (a, b) => b.clicks - a.clicks || b.backlinks - a.backlinks || a.path.localeCompare(b.path);

/** @param {MigrationReport} [report] @returns {LiveTarget[]} */
function liveTargets(report = {}) {
  return (report.pageSummaries || [])
    .filter((page) => (!page.status || (page.status >= 200 && page.status < 300)) && page.indexable !== false)
    .map((page) => {
      const finalUrl = parse(page.finalUrl) ? page.finalUrl : page.url;
      return { ...page, url: String(finalUrl), path: addressOf(finalUrl) };
    })
    .filter((page) => page.path);
}

/** @param {string} path @param {Map<string, LiveTarget>} byLoose */
function parentTarget(path, byLoose) {
  const parts = loosePath(path).split("/").filter(Boolean);
  for (let size = parts.length - 1; size >= 1; size -= 1) {
    const hit = byLoose.get(`/${parts.slice(0, size).join("/")}`);
    if (hit) return hit;
  }
  return null;
}

/** @param {MigrationReport} [report] @returns {FileTargets} */
function fileTargets(report = {}) {
  /** @type {Map<string, FileTarget>} */
  const byPath = new Map();
  /** @type {Map<string, FileTarget[]>} */
  const byName = new Map();
  for (const page of report.pageSummaries || [])
    for (const image of page.images || []) {
      const url = parse(image);
      if (!url) continue;
      const entry = { url: url.href, path: addressOf(url.href) };
      byPath.set(entry.path, entry);
      const name = fileName(entry.path);
      if (name) byName.set(name, [...(byName.get(name) || []), entry]);
    }
  return { byPath, byName };
}

/** @param {RedirectBase} base @param {LegacyUrl} page @param {FileTargets} files @param {{ sameSite: boolean, newOrigin: string }} options @returns {RedirectRow} */
function fileRow(base, page, files, { sameSite, newOrigin }) {
  const exact = files.byPath.get(page.path);
  if (exact)
    return sameSite
      ? { ...base, to: exact.path, toUrl: exact.url, confidence: "keep", reason: "Still at the same address" }
      : { ...base, to: exact.path, toUrl: exact.url, confidence: "high", reason: "Same file on the new site" };
  const named = files.byName.get(fileName(page.path)) || [];
  if (named.length === 1)
    return {
      ...base,
      to: named[0].path,
      toUrl: named[0].url,
      confidence: "high",
      reason: "Same file name in a new folder"
    };
  if (!sameSite && newOrigin)
    return {
      ...base,
      to: page.path,
      toUrl: `${newOrigin}${page.path}`,
      confidence: "low",
      reason: "Same file path on the new site; check the file was moved"
    };
  return {
    ...base,
    to: "",
    toUrl: "",
    confidence: "none",
    reason: "File not found on the new site. Move it and redirect it"
  };
}

/** @param {LegacyUrl[]} [allOldPages] @param {MigrationReport} [newReport] @param {{ sameSite?: boolean }} [options] */
export function buildRedirectMap(allOldPages = [], newReport = {}, { sameSite = false } = {}) {
  const targets = liveTargets(newReport);
  const files = fileTargets(newReport);
  const oldPages = allOldPages.filter((page) => !page.file);
  const oldFiles = allOldPages.filter((page) => page.file);
  const newOrigin = parse(newReport.url)?.origin || "";
  const byExact = new Map(targets.map((page) => [page.path, page]));
  /** @type {Map<string, LiveTarget>} */
  const byLoose = new Map();
  /** @type {Map<string, LiveTarget[]>} */
  const bySlug = new Map();
  for (const page of targets) {
    if (!byLoose.has(loosePath(page.path))) byLoose.set(loosePath(page.path), page);
    const slug = slugOf(page.path);
    if (slug) bySlug.set(slug, [...(bySlug.get(slug) || []), page]);
  }
  const vectors = tfidfVectors([...targets.map(pageTokens), ...oldPages.map(pageTokens)]);
  const targetVectors = vectors.slice(0, targets.length);
  /** @type {RedirectRow[]} */
  const rows = oldPages.map((page, index) => {
    /** @type {RedirectBase} */
    const base = {
      from: page.path,
      fromUrl: page.url,
      clicks: page.clicks,
      backlinks: page.backlinks,
      sources: page.sources
    };
    const exact = byExact.get(page.path);
    if (exact) {
      return sameSite
        ? { ...base, to: exact.path, toUrl: exact.url, confidence: "keep", reason: "Still at the same address" }
        : { ...base, to: exact.path, toUrl: exact.url, confidence: "high", reason: "Same address on the new site" };
    }
    const loose = byLoose.get(loosePath(page.path));
    if (loose)
      return {
        ...base,
        to: loose.path,
        toUrl: loose.url,
        confidence: "high",
        reason: "Same address apart from case, slash or extension"
      };
    const slug = slugOf(page.path);
    const slugHits = slug.length > 2 ? bySlug.get(slug) || [] : [];
    if (slugHits.length === 1) {
      return {
        ...base,
        to: slugHits[0].path,
        toUrl: slugHits[0].url,
        confidence: "high",
        reason: "Same page name in a new folder"
      };
    }
    const vector = vectors[targets.length + index];
    /** @type {LiveTarget | null} */
    let best = null;
    let bestScore = 0;
    const pool = slugHits.length > 1 ? slugHits.map((hit) => targets.indexOf(hit)) : targets.map((_, i) => i);
    for (const i of pool) {
      const score = cosine(vector, targetVectors[i]);
      if (score > bestScore) [best, bestScore] = [targets[i], score];
    }
    const thin = !page.title && !page.h1;
    if (best && bestScore >= 0.45 && !thin) {
      return {
        ...base,
        to: best.path,
        toUrl: best.url,
        confidence: "medium",
        reason: "Similar title and topic",
        similarity: round(bestScore)
      };
    }
    const parent = parentTarget(page.path, byLoose);
    if (best && bestScore >= 0.25 && (!parent || bestScore >= 0.35)) {
      return {
        ...base,
        to: best.path,
        toUrl: best.url,
        confidence: "low",
        reason: "Loosely related page; check it",
        similarity: round(bestScore)
      };
    }
    if (parent)
      return {
        ...base,
        to: parent.path,
        toUrl: parent.url,
        confidence: "low",
        reason: "Closest parent section; check it"
      };
    return {
      ...base,
      to: "",
      toUrl: "",
      confidence: "none",
      reason: "No matching page. Rebuild it or let it return 410"
    };
  });
  const fileRows = oldFiles.map((page) =>
    fileRow(
      {
        from: page.path,
        fromUrl: page.url,
        clicks: page.clicks,
        backlinks: page.backlinks,
        sources: page.sources,
        file: true
      },
      page,
      files,
      { sameSite, newOrigin }
    )
  );
  rows.push(...fileRows);
  rows.sort((a, b) => (b.clicks || 0) - (a.clicks || 0) || (b.backlinks || 0) - (a.backlinks || 0));
  const redirects = rows.filter((row) => row.confidence !== "keep");
  /** @type {Record<RedirectConfidence, number>} */
  const counts = { high: 0, medium: 0, low: 0, none: 0, keep: 0 };
  for (const row of rows) counts[row.confidence] += 1;
  return {
    newOrigin,
    sameSite,
    counts,
    total: rows.length,
    atRisk: redirects.filter((row) => row.confidence === "none" && (row.clicks || row.backlinks)).length,
    files: fileRows.length,
    rows: redirects
  };
}

/** @param {number} value */
const round = (value) => Math.round(value * 100) / 100;

/** @param {unknown} [before] @param {unknown} [after] */
const changed = (before = "", after = "") => String(before).trim() !== String(after).trim();

/** @param {MigrationReport} [liveReport] @param {MigrationReport} [stagingReport] @param {RedirectRowInput[]} [redirectRows] */
export function stagingDiff(liveReport = {}, stagingReport = {}, redirectRows = []) {
  const live = (liveReport.pageSummaries || []).filter((page) => page.indexable !== false);
  const staging = stagingReport.pageSummaries || [];
  const byPath = new Map(staging.map((page) => [loosePath(addressOf(page.url)), page]));
  const blocked = staging.filter((page) => page.indexable === false).length;
  const stagingBlocked = staging.length > 0 && blocked / staging.length >= 0.8;
  const moves = new Map(
    redirectRows
      .filter((row) => row.to && (row.confidence === "high" || row.confidence === "medium"))
      .map((row) => [loosePath(row.from), loosePath(row.to)])
  );
  const used = new Set();
  /** @type {{ path: string, title: string }[]} */
  const missing = [];
  /** @type {{ path: string, from?: string, changes: PageChange[] }[]} */
  const pages = [];
  let matched = 0;
  let moved = 0;
  for (const before of live) {
    const own = loosePath(addressOf(before.url));
    const key = byPath.has(own) ? own : moves.get(own);
    const after = key ? byPath.get(key) : null;
    if (!after) {
      missing.push({ path: addressOf(before.url), title: before.title || "" });
      continue;
    }
    matched += 1;
    if (key !== own) moved += 1;
    used.add(key);
    /** @type {PageChange[]} */
    const changes = [];
    if (after.status && after.status >= 400)
      changes.push({
        field: "status",
        severity: "critical",
        label: `Returns ${after.status}`,
        before: before.status || 200,
        after: after.status
      });
    if (!stagingBlocked && before.indexable !== false && after.indexable === false)
      changes.push({
        field: "indexable",
        severity: "critical",
        label: "Blocked from search",
        before: "Indexable",
        after: (after.indexabilityReasons || []).join(", ") || "Blocked"
      });
    if (changed(before.title, after.title))
      changes.push({
        field: "title",
        severity: after.title ? "notice" : "warning",
        label: after.title ? "Title changed" : "Title missing",
        before: before.title,
        after: after.title
      });
    if (changed(before.description, after.description))
      changes.push({
        field: "description",
        severity: after.description ? "notice" : "warning",
        label: after.description ? "Description changed" : "Description missing",
        before: before.description,
        after: after.description
      });
    if (changed(before.h1, after.h1))
      changes.push({
        field: "h1",
        severity: after.h1 ? "notice" : "warning",
        label: after.h1 ? "Main heading changed" : "Main heading missing",
        before: before.h1,
        after: after.h1
      });
    if (Number(before.wordCount) >= 150 && Number(after.wordCount) < Number(before.wordCount) * 0.7)
      changes.push({
        field: "wordCount",
        severity: "warning",
        label: "Less text",
        before: before.wordCount,
        after: after.wordCount
      });
    if (Number(before.internalLinks) >= 5 && Number(after.internalLinks) < Number(before.internalLinks) * 0.5)
      changes.push({
        field: "internalLinks",
        severity: "warning",
        label: "Fewer internal links",
        before: before.internalLinks,
        after: after.internalLinks
      });
    const lostSchema = (before.schemaTypes || []).filter((type) => !(after.schemaTypes || []).includes(type));
    if (lostSchema.length)
      changes.push({
        field: "schemaTypes",
        severity: "warning",
        label: "Structured data removed",
        before: lostSchema.join(", "),
        after: (after.schemaTypes || []).join(", ") || "None"
      });
    if (before.score != null && after.score != null && after.score <= before.score - 10)
      changes.push({
        field: "score",
        severity: "warning",
        label: "Page score dropped",
        before: before.score,
        after: after.score
      });
    if (changes.length)
      pages.push({ path: addressOf(after.url), ...(key !== own ? { from: addressOf(before.url) } : {}), changes });
  }
  /** @type {Record<ChangeSeverity, number>} */
  const rank = { critical: 0, warning: 1, notice: 2 };
  /** @param {{ changes: PageChange[] }} page */
  const worst = (page) => Math.min(...page.changes.map((change) => rank[change.severity]));
  pages.sort((a, b) => worst(a) - worst(b) || b.changes.length - a.changes.length);
  const severities = pages.flatMap((page) => page.changes.map((change) => change.severity));
  return {
    livePages: live.length,
    stagingPages: staging.length,
    matched,
    moved,
    stagingBlocked,
    blockedPages: blocked,
    critical: severities.filter((value) => value === "critical").length + missing.length,
    warnings: severities.filter((value) => value === "warning").length,
    notices: severities.filter((value) => value === "notice").length,
    missing,
    added: [...byPath].filter(([key]) => !used.has(key)).map(([, page]) => addressOf(page.url)),
    pages
  };
}
