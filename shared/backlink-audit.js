import { isAssetUrl } from "./backlinks.js";
import { fetchPublicUrl, isPrivateHost, normalizeHttpUrl } from "./url-safety.js";
import { cleanText, splitDelimitedLine } from "./text.js";
import { absoluteUrl, bareHost, safeOrigin, stripHash, bareHost as comparableHost } from "./url.js";
import { forCount } from "./for-count.js";

const MAX_BACKLINK_ROWS = 100;
const FETCH_TIMEOUT_MS = 7000;
const MAX_SOURCE_HTML_BYTES = 350_000;

const RISKY_SOURCE_PATTERNS = [
  "casino",
  "betting",
  "gambling",
  "poker",
  "payday",
  "loan",
  "viagra",
  "pharma",
  "adult",
  "porn",
  "xxx",
  "togel",
  "torrent",
  "nulled",
  "warez",
  "essay",
  "cbd"
];

/** @typedef {{ id: string, sourceUrl: string, targetUrl: string, anyPage?: boolean, anchorText: string, statusHint: string, firstSeen: string, lastSeen: string }} BacklinkRow */
/** @typedef {{ ok: boolean, status: number, evidence: string }} TargetStatus */
/** @typedef {keyof typeof BACKLINK_SOURCES} BacklinkSourceId */
/** @typedef {import("./audit/types").AuditFetcher} AuditFetcher */
/** @typedef {import("./audit/types").PrivateDnsGuard} PrivateDnsGuard */
/** @typedef {{ fetcher?: AuditFetcher, privateAddressResolver?: PrivateDnsGuard | null, targetOrigin: string, targetHost: string, targetPageMap: Map<string, TargetStatus> }} InspectContext */

/** @param {{ backlinks?: unknown, backlinkRows?: unknown, backlink_rows?: unknown, backlinkCsv?: unknown, backlink_csv?: unknown }} [input] rows as an array of objects, or CSV or tab-separated text
 * @param {string} [targetUrl] the page a row points at when it names none
 * @param {{ limit?: number, allowPrivate?: boolean }} [options]
 * @returns {{ ok: false, error: string, assetLinks?: undefined } | { ok: true, rows: BacklinkRow[], assetLinks: number }} */
export function parseBacklinkRows(input = {}, targetUrl = "", options = {}) {
  const raw =
    input.backlinks ?? input.backlinkRows ?? input.backlink_rows ?? input.backlinkCsv ?? input.backlink_csv ?? "";
  /** @type {Record<string, unknown>[]} */
  const rows = Array.isArray(raw) ? raw : parseBacklinkText(raw);
  /** @type {BacklinkRow[]} */
  const normalized = [];
  const seen = new Set();
  let assetLinks = 0;
  const limit = Math.min(Math.max(Number(options.limit || MAX_BACKLINK_ROWS), 1), MAX_BACKLINK_ROWS);

  for (const row of rows) {
    if (normalized.length >= limit) break;
    const sourceUrl = normalizeHttpUrl(
      row.sourceUrl || row.source_url || row.source || row.url || row.referringPage || row.referring_page || ""
    );
    if (!sourceUrl) continue;
    const givenTarget = row.targetUrl || row.target_url || row.target || row.linkTarget || row.link_target;
    const linkTarget = normalizeHttpUrl(givenTarget || targetUrl);
    if (!linkTarget) {
      return {
        ok: false,
        error: "A backlink row has no valid target URL. Add the page on your site that the link points to."
      };
    }
    if (!options.allowPrivate && (isPrivateHost(sourceUrl) || isPrivateHost(linkTarget))) {
      return { ok: false, error: "Backlink URLs must be public. Remove private or local URLs and try again." };
    }
    if (isAssetUrl(linkTarget)) {
      assetLinks += 1;
      continue;
    }
    const key = `${sourceUrl}|${linkTarget}`;
    if (seen.has(key)) continue;
    seen.add(key);
    normalized.push({
      id: `backlink-${normalized.length + 1}`,
      sourceUrl,
      targetUrl: linkTarget,
      ...(givenTarget ? {} : { anyPage: true }),
      anchorText: cleanText(row.anchorText || row.anchor_text || row.anchor || row.text || "", 160),
      statusHint: cleanText(row.status || row.linkStatus || row.link_status || "", 60),
      firstSeen: cleanText(row.firstSeen || row.first_seen || "", 60),
      lastSeen: cleanText(row.lastSeen || row.last_seen || "", 60)
    });
  }

  return { ok: true, rows: normalized, assetLinks };
}

/** @param {{ sourceUrl?: string, targetUrl?: string, anchorText?: string }[] | null} [rows] */
export function backlinkRowsKey(rows = []) {
  return (rows || [])
    .map((row) => `${row.sourceUrl || ""}|${row.targetUrl || ""}|${row.anchorText || ""}`)
    .sort()
    .join("\n");
}

export const BACKLINK_SOURCES = {
  "self-serve-import": {
    label: "Imported",
    note: "The backlink audit checks the backlinks you import by loading each linking page. It is not a proprietary backlink index."
  },
  "bing-webmaster": {
    label: "From Bing Webmaster",
    note: "Backlinks come from your own Bing Webmaster Tools account. Each linking page is loaded to check the link is still live."
  }
};

/** @param {unknown} value
 * @returns {value is BacklinkSourceId} */
const isBacklinkSource = (value) => Object.hasOwn(BACKLINK_SOURCES, String(value));

/** @param {unknown} value
 * @returns {BacklinkSourceId} */
export function backlinkSource(value) {
  return isBacklinkSource(value) ? value : "self-serve-import";
}

/** @param {{ url?: string, origin?: string, pages?: { ok?: boolean, status?: number | null, url?: string, finalUrl?: string }[] }} [report] the audit report so far
 * @param {unknown} [input] the backlink rows to check, as an array or CSV text
 * @param {{ source?: string, allowPrivate?: boolean, limit?: number, fetcher?: AuditFetcher, privateAddressResolver?: PrivateDnsGuard | null, keywords?: string[], spamUpdate?: { name?: string } | null }} [options] */
export async function buildBacklinkAudit(report = {}, input = [], options = {}) {
  const source = backlinkSource(options.source);
  const parsed = parseBacklinkRows({ backlinks: input }, report.url || "", {
    allowPrivate: options.allowPrivate,
    limit: options.limit || MAX_BACKLINK_ROWS
  });
  if (!parsed.ok || !parsed.rows.length) {
    return {
      status: "skipped",
      source,
      summary: { imported: 0, assetLinksFiltered: parsed.assetLinks || 0 },
      rows: [],
      repairOpportunities: []
    };
  }

  const targetOrigin = safeOrigin(report.url || report.origin || "");
  const targetHost = bareHost(report.url || report.origin || "");
  const targetPageMap = pageStatusMap(report.pages || []);
  const rows = [];

  for (const row of parsed.rows) {
    rows.push(
      await inspectBacklinkRow(row, {
        fetcher: options.fetcher,
        privateAddressResolver: options.privateAddressResolver,
        targetOrigin,
        targetHost,
        targetPageMap
      })
    );
  }

  const anchorRisks = anchorTextRisks(rows, targetHost);
  const mix = anchorMix(rows, targetHost, options.keywords || []);
  const spamUpdate = options.spamUpdate?.name ? options.spamUpdate : null;
  const repairOpportunities = backlinkRepairOpportunities(rows, anchorRisks, spamUpdate, mix);
  const summary = {
    imported: rows.length,
    assetLinksFiltered: parsed.assetLinks,
    live: rows.filter((row) => row.live).length,
    lost: rows.filter((row) => row.lost).length,
    toxicRisk: rows.filter((row) => row.riskySignals?.length).length,
    sellsPosts: rows.filter((row) => row.sellsPosts?.length).length,
    brokenTargets: rows.filter((row) => !row.targetOk).length,
    nofollow: rows.filter((row) => row.nofollow).length,
    sponsored: rows.filter((row) => row.sponsored).length,
    ugc: rows.filter((row) => row.ugc).length,
    anchorRiskCount: anchorRisks.length,
    repairOpportunityCount: repairOpportunities.length
  };

  return {
    status: "ready",
    source,
    note: BACKLINK_SOURCES[source].note,
    summary,
    rows,
    anchorRisks,
    anchorMix: mix,
    repairOpportunities,
    ...(spamUpdate ? { spamUpdate } : {})
  };
}

/** @param {{ status?: string, source?: string, summary?: { imported?: number, live?: number, lost?: number, toxicRisk?: number, brokenTargets?: number }, rows?: unknown[], repairOpportunities?: { priority?: number, severity?: string, title?: string, proof?: string, fix?: string, acceptance?: string }[] }} [audit] */
export function backlinkAuditBriefLines(audit = {}) {
  if (audit.status !== "ready" || !audit.rows?.length) return [];
  const lines = [
    "## Backlink audit",
    "",
    `${audit.source === "bing-webmaster" ? "Backlinks from Bing Webmaster" : "Imported backlink rows"}: ${audit.summary?.imported || audit.rows.length}`,
    `Live backlinks: ${audit.summary?.live || 0}`,
    `Lost backlinks: ${audit.summary?.lost || 0}`,
    `Risky source signals: ${audit.summary?.toxicRisk || 0}`,
    `Broken backlink targets: ${audit.summary?.brokenTargets || 0}`,
    ""
  ];

  if (audit.repairOpportunities?.length) {
    lines.push("### Link-audit repair actions", "");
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
    lines.push("No problems found in these backlinks.", "");
  }

  return lines;
}

/** @param {unknown} [input] */
function parseBacklinkText(input = "") {
  const text = String(input || "").trim();
  if (!text) return [];
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (!lines.length) return [];
  const first = splitDelimitedLine(lines[0]);
  const hasHeader = first.some((cell) =>
    /^(source|source_url|referring_page|url|target|target_url|anchor|anchor_text|status)$/i.test(cell)
  );
  const headers = hasHeader ? first.map(normalizeHeader) : ["sourceUrl", "targetUrl", "anchorText", "statusHint"];
  const dataLines = hasHeader ? lines.slice(1) : lines;
  return dataLines.map((line) => {
    const cells = splitDelimitedLine(line);
    return headers.reduce((row, header, index) => {
      row[header] = cells[index] || "";
      return row;
    }, /** @type {Record<string, string>} */ ({}));
  });
}

function normalizeHeader(value = "") {
  const key = String(value)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
  /** @type {Record<string, string>} */
  const aliases = {
    source: "sourceUrl",
    source_url: "sourceUrl",
    referring_page: "sourceUrl",
    referring_url: "sourceUrl",
    url: "sourceUrl",
    target: "targetUrl",
    target_url: "targetUrl",
    link_target: "targetUrl",
    anchor: "anchorText",
    anchor_text: "anchorText",
    text: "anchorText",
    status: "statusHint",
    link_status: "statusHint",
    first_seen: "firstSeen",
    last_seen: "lastSeen"
  };
  return aliases[key] || key;
}

/** @param {BacklinkRow} row
 * @param {InspectContext} context */
async function inspectBacklinkRow(row, context) {
  const source = await fetchSource(row.sourceUrl, context.fetcher, context.privateAddressResolver);
  const links = source.html ? extractLinks(source.html, row.sourceUrl) : [];
  const matchingLinks = links.filter((link) => linkMatchesTarget(link.href, row));
  const targetStatus = await targetStatusFor(row.targetUrl, context);
  const riskySignals = riskySourceSignals(row.sourceUrl);
  const sellsPosts = sellsPostsSignals(links, row.sourceUrl);
  const live = source.ok && matchingLinks.length > 0;
  const lost = !live;
  const lostReason = !lost
    ? ""
    : source.status === 404 || source.status === 410
      ? "page-gone"
      : !source.ok
        ? "unreachable"
        : source.finalUrl && samePagePath(source.finalUrl) !== samePagePath(row.sourceUrl)
          ? "redirected"
          : /<meta\b[^>]*name\s*=\s*["']?(?:robots|googlebot)["']?[^>]*content\s*=\s*["'][^"']*\b(?:noindex|none)\b/i.test(
                source.html
              )
            ? "noindex"
            : "link-removed";
  const rel = matchingLinks
    .map((link) => link.rel)
    .join(" ")
    .trim();
  const anchorText = row.anchorText || matchingLinks[0]?.anchorText || "";

  return {
    ...row,
    sourceHost: bareHost(row.sourceUrl),
    targetHost: bareHost(row.targetUrl),
    sourceStatus: source.status || 0,
    sourceOk: source.ok,
    sourceError: source.error || "",
    targetStatus: targetStatus.status,
    targetOk: targetStatus.ok,
    targetEvidence: targetStatus.evidence,
    live,
    lost,
    lostReason,
    foundTargetUrl: matchingLinks[0]?.href || "",
    discoveredAnchorText: anchorText,
    rel,
    nofollow: /\bnofollow\b/i.test(rel),
    sponsored: /\bsponsored\b/i.test(rel),
    ugc: /\bugc\b/i.test(rel),
    riskySignals,
    sellsPosts,
    proof: backlinkProof({ row, source, matchingLinks, targetStatus, riskySignals })
  };
}

/** @param {string} url
 * @param {AuditFetcher | undefined} fetcher
 * @param {PrivateDnsGuard | null | undefined} privateAddressResolver */
async function fetchSource(url, fetcher, privateAddressResolver) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const { response, finalUrl } = await fetchPublicUrl(
      fetcher,
      url,
      {
        headers: {
          accept: "text/html,application/xhtml+xml",
          "user-agent": "SEOFixKit/0.9 (+https://seofixkit.com/bot; backlink-proof-audit)"
        },
        signal: controller.signal
      },
      { privateAddressResolver }
    );
    const contentType = response.headers?.get?.("content-type") || "";
    const body =
      contentType.includes("text/html") || contentType.includes("application/xhtml")
        ? (await response.text()).slice(0, MAX_SOURCE_HTML_BYTES)
        : "";
    return { ok: response.ok, status: response.status, contentType, html: body, finalUrl };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      contentType: "",
      html: "",
      error: /** @type {{ message?: string } | null | undefined} */ (error)?.message || "Could not fetch source page."
    };
  } finally {
    clearTimeout(timeout);
  }
}

/** @param {string} targetUrl
 * @param {InspectContext} context
 * @returns {Promise<TargetStatus>} */
async function targetStatusFor(targetUrl, context) {
  const normalized = stripHash(targetUrl);
  const known = context.targetPageMap.get(normalized);
  if (known) return known;
  if (bareHost(targetUrl) !== context.targetHost) {
    return { ok: true, status: 0, evidence: "Target is on another site, so it was not checked." };
  }
  try {
    let method = "HEAD";
    let { response, finalUrl } = await fetchPublicUrl(
      context.fetcher,
      targetUrl,
      { method: "HEAD", signal: AbortSignal.timeout ? AbortSignal.timeout(FETCH_TIMEOUT_MS) : undefined },
      { privateAddressResolver: context.privateAddressResolver }
    );
    if (response.status === 403 || response.status === 405) {
      method = "GET";
      ({ response, finalUrl } = await fetchPublicUrl(
        context.fetcher,
        targetUrl,
        { method: "GET", signal: AbortSignal.timeout ? AbortSignal.timeout(FETCH_TIMEOUT_MS) : undefined },
        { privateAddressResolver: context.privateAddressResolver }
      ));
    }
    return { ok: response.ok, status: response.status, evidence: `${method} ${finalUrl} returned ${response.status}.` };
  } catch {
    return { ok: false, status: 0, evidence: `Could not verify backlink target ${targetUrl}.` };
  }
}

export function extractLinks(html = "", baseUrl = "") {
  /** @type {{ href: string, rel: string, anchorText: string }[]} */
  const links = [];
  for (const match of html.matchAll(/<a\b([^>]*?)>([\s\S]*?)<\/a>/gi)) {
    const href = attr(match[1], "href");
    if (!href) continue;
    const absolute = absoluteUrl(href, baseUrl);
    if (!absolute) continue;
    links.push({ href: absolute, rel: attr(match[1], "rel") || "", anchorText: cleanText(stripTags(match[2]), 160) });
    if (links.length >= 500) break;
  }
  return links;
}

function attr(attrs = "", name = "") {
  const wanted = String(name).toLowerCase();
  for (const match of String(attrs).matchAll(/([^\s=]+)\s*=\s*(["'])(.*?)\2/gi)) {
    if (match[1].toLowerCase() === wanted) return match[3] || "";
  }
  for (const match of String(attrs).matchAll(/([^\s=]+)\s*=\s*([^\s"'=<>`]+)/gi)) {
    if (match[1].toLowerCase() === wanted) return match[2] || "";
  }
  return "";
}

export function normalizeUrlForComparison(value = "") {
  try {
    const url = new URL(value);
    url.protocol = "https:";
    url.hostname = url.hostname.toLowerCase().replace(/^www\./, "");
    url.hash = "";
    url.search = "";
    if (url.pathname !== "/" && url.pathname.endsWith("/")) url.pathname = url.pathname.replace(/\/+$/, "");
    return url.href;
  } catch {
    return String(value || "");
  }
}

/** @param {string} href
 * @param {{ targetUrl: string, anyPage?: boolean }} row */
function linkMatchesTarget(href, row) {
  if (normalizeUrlForComparison(href) === normalizeUrlForComparison(row.targetUrl)) return true;
  return Boolean(row.anyPage) && comparableHost(href) !== "" && comparableHost(href) === comparableHost(row.targetUrl);
}

function riskySourceSignals(sourceUrl = "") {
  const parsed = new URL(sourceUrl);
  const text = `${parsed.hostname} ${parsed.pathname}`.toLowerCase();
  const tokenText = ` ${text.replace(/[^a-z0-9]+/g, " ").trim()} `;
  const tokens = new Set(tokenText.split(" ").filter(Boolean));
  const signals = RISKY_SOURCE_PATTERNS.filter((pattern) =>
    /[^a-z0-9]/.test(pattern)
      ? tokenText.includes(` ${pattern.replace(/[^a-z0-9]+/g, " ").trim()} `)
      : tokens.has(pattern)
  );
  const label = parsed.hostname.split(".").pop() || "";
  if (["xyz", "top", "click", "work", "zip"].includes(label)) signals.push(`high-risk tld .${label}`);
  return [...new Set(signals)].slice(0, 5);
}

/** @type {[label: string, pattern: RegExp][]} */
const SALE_PAGE = [
  ["write-for-us page", /\bwrite[\s_-]*for[\s_-]*us\b/i],
  ["guest-post page", /\b(?:submit[\s_-]*(?:a[\s_-]*)?)?guest[\s_-]*posts?(?:ing)?\b/i],
  ["sponsored-post page", /\b(?:sponsored|paid)[\s_-]*(?:posts?|articles?|content)\b/i],
  ["advertise page", /\badvertis(?:e|ing)(?:[\s_-]*with[\s_-]*us)?\b/i]
];
export const SELLS_POSTS_OUTBOUND = 150;

/** @param {string} value */
function urlPath(value) {
  try {
    return decodeURIComponent(new URL(value).pathname);
  } catch {
    return "";
  }
}

/** @param {{ href: string, anchorText: string }[]} links every link on a page
 * @param {string} sourceUrl the page
 * @returns {{ label: string, href: string }[]} the site's own pages that offer posts, guest posts or ads */
export function salePageLinks(links = [], sourceUrl = "") {
  const host = bareHost(sourceUrl);
  const pages = [];
  for (const [label, pattern] of SALE_PAGE) {
    const hit = links.find((link) => {
      if (bareHost(link.href) !== host) return false;
      const path = urlPath(link.href);
      return pattern.test(path) || pattern.test(link.anchorText || "");
    });
    if (hit) pages.push({ label, href: hit.href });
  }
  return pages;
}

/** @param {{ href: string, anchorText: string }[]} links every link on the linking page
 * @param {string} sourceUrl the linking page
 * @returns {string[]} signs that the site openly sells posts or links */
export function sellsPostsSignals(links = [], sourceUrl = "") {
  const host = bareHost(sourceUrl);
  const signals = salePageLinks(links, sourceUrl).map((page) => page.label);
  const outbound = new Set(links.map((link) => bareHost(link.href)).filter((linkHost) => linkHost && linkHost !== host))
    .size;
  const external = links.filter((link) => {
    const linkHost = bareHost(link.href);
    return linkHost && linkHost !== host;
  }).length;
  if (external >= SELLS_POSTS_OUTBOUND)
    signals.push(
      `${external} outbound ${forCount(external, "link", "links")} to ${outbound} ${forCount(outbound, "site", "sites")}`
    );
  return signals;
}

/** @typedef {Awaited<ReturnType<typeof inspectBacklinkRow>>} InspectedBacklinkRow */

/** @param {InspectedBacklinkRow[]} rows
 * @param {string} targetHost */
function anchorTextRisks(rows = [], targetHost = "") {
  const anchors = rows
    .map((row) => cleanText(row.discoveredAnchorText || row.anchorText || "", 120).toLowerCase())
    .filter(Boolean);
  const total = anchors.length;
  if (total < 3) return [];
  const counts = anchors.reduce(
    (map, anchor) => map.set(anchor, (map.get(anchor) || 0) + 1),
    /** @type {Map<string, number>} */ (new Map())
  );
  const brandTokens = new Set(
    String(targetHost || "")
      .replace(/^www\./, "")
      .split(/[.-]/)
      .filter((part) => part.length > 2)
  );
  return [...counts.entries()]
    .map(([anchor, count]) => ({ anchor, count, share: count / total }))
    .filter((item) => item.count >= 3 && item.share >= 0.4 && !brandTokens.has(item.anchor))
    .sort((a, b) => b.share - a.share || b.count - a.count)
    .slice(0, 5);
}

export const EXACT_ANCHOR_SHARE = 0.3;
const ANCHOR_GROUPS = ["brand", "url", "exact", "other"];
/** @param {string} text */
const words = (text) => text.split(/\s+/).filter(Boolean).length;

/** @param {string} anchor a link's anchor text
 * @param {string} targetHost the audited site's host
 * @param {string[]} keywords the keywords the site wants to rank for, lower case
 * @returns {"brand" | "url" | "exact" | "other"} which of the four anchor groups the text falls in */
export function anchorGroup(anchor = "", targetHost = "", keywords = []) {
  const text = cleanText(anchor, 160).toLowerCase();
  const host = String(targetHost || "").replace(/^www\./, "");
  if (!text || /^(https?:\/\/|www\.)/.test(text) || (host && text.includes(host))) return "url";
  const brand = host.split(".")[0] || "";
  const squashed = text.replace(/[^a-z0-9]/g, "");
  if (brand.length > 2 && squashed.includes(brand.replace(/[^a-z0-9]/g, ""))) return "brand";
  const exact = keywords.some((keyword) => keyword && text.includes(keyword) && words(text) <= words(keyword) + 2);
  return exact ? "exact" : "other";
}

/** @param {{ live?: boolean, discoveredAnchorText?: string, anchorText?: string, sourceUrl: string }[]} rows audited backlink rows
 * @param {string} targetHost the audited site's host
 * @param {string[]} keywords the keywords the site tracks
 * @returns {{ total: number, counts: Record<string, number>, shares: Record<string, number>, exactLinks: { sourceUrl: string, anchor: string }[], keywordsKnown: boolean }} the anchor text mix in four groups */
export function anchorMix(rows = [], targetHost = "", keywords = []) {
  const wanted = [
    ...new Set(keywords.map((keyword) => cleanText(String(keyword || ""), 120).toLowerCase()).filter(Boolean))
  ];
  const counts = Object.fromEntries(ANCHOR_GROUPS.map((group) => [group, 0]));
  /** @type {{ sourceUrl: string, anchor: string }[]} */
  const exactLinks = [];
  const live = rows.filter((row) => row.live);
  for (const row of live) {
    const anchor = row.discoveredAnchorText || row.anchorText || "";
    const group = anchorGroup(anchor, targetHost, wanted);
    counts[group] += 1;
    if (group === "exact") exactLinks.push({ sourceUrl: row.sourceUrl, anchor: cleanText(anchor, 120) });
  }
  const total = live.length;
  const shares = Object.fromEntries(
    ANCHOR_GROUPS.map((group) => [group, total ? Math.round((counts[group] / total) * 100) : 0])
  );
  return { total, counts, shares, exactLinks, keywordsKnown: wanted.length > 0 };
}

/** @param {InspectedBacklinkRow[]} rows
 * @param {ReturnType<typeof anchorTextRisks>} anchorRisks
 * @param {{ name?: string } | null} [spamUpdate]
 * @param {ReturnType<typeof anchorMix> | null} [mix] */
function backlinkRepairOpportunities(rows = [], anchorRisks = [], spamUpdate = null, mix = null) {
  const items = [];
  const selling = rows.filter((row) => row.live && row.sellsPosts?.length);
  if (spamUpdate && selling.length) {
    items.push({
      severity: "warning",
      title: `Your drop overlaps the ${spamUpdate.name}, and ${selling.length} of your links come from sites that sell posts`,
      proof: `${selling
        .slice(0, 3)
        .map((row) => `${row.sourceUrl} (${row.sellsPosts.join(", ")})`)
        .join("; ")}${selling.length > 3 ? ` and ${selling.length - 3} more` : ""}.`,
      fix: 'Spam updates teach Google to ignore links it sees as bought, so the ranking those links gave you can disappear. If you paid for any of these, ask the site to add rel="sponsored" or remove the link. Don\'t disavow unless Search Console shows a manual action for unnatural links. Then earn links that would exist without payment: data, tools, quotes and local partners.',
      acceptance:
        'Every paid link you control carries rel="sponsored", and new links come from sites that don\'t sell posts.',
      estimatedEffort: "1-3 hours",
      workType: "outreach"
    });
  }
  const lost = rows.filter((row) => row.lost);
  if (lost.length) {
    const reasons = Object.entries(
      lost.reduce(
        (map, row) => ({ ...map, [row.lostReason]: (map[row.lostReason] || 0) + 1 }),
        /** @type {Record<string, number>} */ ({})
      )
    )
      .map(([reason, count]) => `${count} ${LOST_REASON_TEXT[reason] || reason}`)
      .join(", ");
    items.push({
      severity: lost.length >= 3 ? "warning" : "notice",
      title: "Lost backlinks need reclaim review",
      proof: `${lost.length} imported backlink${lost.length === 1 ? "" : "s"} no longer linked to the target page: ${reasons}. Example: ${lost[0].sourceUrl}`,
      fix: "Linking page deleted: offer your page as the replacement. Redirected: ask for the link on the new page. Link taken out: ask the site to put it back. Noindexed: get a link from an indexed page instead.",
      acceptance: "Rerun the audit. The linking pages point to the right URL again.",
      estimatedEffort: "30-90 min",
      workType: "outreach"
    });
  }

  const brokenTargets = rows.filter((row) => !row.targetOk);
  if (brokenTargets.length) {
    items.push({
      severity: "critical",
      title: "Backlinks point at broken target URLs",
      proof: `${brokenTargets.length} backlink target${brokenTargets.length === 1 ? "" : "s"} failed ${forCount(brokenTargets.length, "a status check", "status checks")}. Example: ${brokenTargets[0].targetEvidence}`,
      fix: "Bring the page back, 301-redirect it to the closest live page, or point your own campaign links at the live canonical URL.",
      acceptance: "On rerun, each target URL loads or redirects on purpose.",
      estimatedEffort: "15-45 min",
      workType: "technical"
    });
  }

  const risky = rows.filter((row) => row.riskySignals?.length);
  if (risky.length) {
    items.push({
      severity: "notice",
      title: "Spammy-looking backlinks: usually nothing to do",
      proof: `${risky.length} source URL${risky.length === 1 ? "" : "s"} look low quality. Example: ${risky[0].sourceUrl} (${risky[0].riskySignals.join(", ")})`,
      fix: "Google says it ignores most spammy links on its own, and no tool's toxic score is used by Google. Don't disavow unless Search Console's Manual actions report shows an action for unnatural links to your site, or you know you bought links. Then remove what you can and disavow only those domains.",
      acceptance:
        "Search Console's Manual actions report shows no issues, or the links it names are removed or disavowed.",
      estimatedEffort: "10 min",
      workType: "review"
    });
  }

  if (mix && mix.counts.exact >= 3 && mix.counts.exact / mix.total >= EXACT_ANCHOR_SHARE) {
    items.push({
      severity: "notice",
      title: `${mix.shares.exact}% of your live backlinks use one of your target keywords as the link text`,
      proof: `Live links by anchor: brand ${mix.shares.brand}%, URL ${mix.shares.url}%, keyword ${mix.shares.exact}%, other ${mix.shares.other}%. Keyword anchors: ${mix.exactLinks
        .slice(0, 5)
        .map((link) => `"${link.anchor}" on ${link.sourceUrl}`)
        .join("; ")}${mix.exactLinks.length > 5 ? ` and ${mix.exactLinks.length - 5} more` : ""}.`,
      fix: "Links people give on their own mostly use your name, your address or their own words. Where you placed or asked for these links, ask the site to change the link text to your brand name or the page's title, and use the same for any link you ask for next.",
      acceptance: `On the next import, fewer than ${Math.round(EXACT_ANCHOR_SHARE * 100)}% of live links use a target keyword as the link text.`,
      estimatedEffort: "30-90 min",
      workType: "outreach"
    });
  }
  for (const risk of anchorRisks) {
    items.push({
      severity: "notice",
      title: `Anchor text over-optimization risk: "${risk.anchor}"`,
      proof: `"${risk.anchor}" appears in ${Math.round(risk.share * 100)}% of imported anchor text (${risk.count} ${forCount(risk.count, "link", "links")}).`,
      fix: "In future outreach, ask for links that use your brand name, your URL or natural wording. Don't add more paid or swapped links with exact-match anchor text.",
      acceptance: "New backlink imports show more brand, URL and natural link text.",
      estimatedEffort: "30-90 min",
      workType: "content"
    });
  }

  return items.map((item, index) => ({
    priority: index + 1,
    confidence: item.title.includes("Spammy") || item.title.includes("Anchor") ? "needs-review" : "verified",
    source: null,
    snippet: null,
    pageUrl: null,
    pageLabel: null,
    ...item
  }));
}

/** @param {{ row: BacklinkRow, source: Awaited<ReturnType<typeof fetchSource>>, matchingLinks: ReturnType<typeof extractLinks>, targetStatus: TargetStatus, riskySignals: string[] }} proof */
function backlinkProof({ row, source, matchingLinks, targetStatus, riskySignals }) {
  if (!source.ok) return `Source ${row.sourceUrl} returned ${source.status || source.error || "no response"}.`;
  if (!matchingLinks.length)
    return `Source ${row.sourceUrl} returned ${source.status}, but no link to ${row.targetUrl} was found in the HTML.`;
  if (!targetStatus.ok) return targetStatus.evidence;
  if (riskySignals.length) return `Source URL matched risky patterns: ${riskySignals.join(", ")}.`;
  return `Source ${row.sourceUrl} links to ${matchingLinks[0].href} with anchor "${matchingLinks[0].anchorText || row.anchorText || "unknown"}".`;
}

/** @param {{ ok?: boolean, status?: number | null, url?: string, finalUrl?: string }[]} pages
 * @returns {Map<string, TargetStatus>} */
function pageStatusMap(pages = []) {
  const map = new Map();
  for (const page of pages) {
    const status = {
      ok: Boolean(page.ok),
      status: Number(page.status || 0),
      evidence: `Crawled target ${page.url} returned ${page.status || "unknown"}.`
    };
    if (page.url) map.set(stripHash(page.url), status);
    if (page.finalUrl) map.set(stripHash(page.finalUrl), status);
  }
  return map;
}

/** @type {Record<string, string>} */
const LOST_REASON_TEXT = {
  "page-gone": "linking page deleted",
  unreachable: "linking page not loading",
  redirected: "linking page redirects elsewhere",
  noindex: "linking page noindexed",
  "link-removed": "link taken out"
};

const samePagePath = (value = "") => {
  try {
    const url = new URL(value);
    return `${url.hostname.replace(/^www\./, "")}${url.pathname.replace(/\/$/, "")}`;
  } catch {
    return "";
  }
};

const stripTags = (value = "") => String(value).replace(/<[^>]*>/g, " ");
