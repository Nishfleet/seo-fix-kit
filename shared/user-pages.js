export const USER_PAGE_DOC = "https://developers.google.com/search/docs/crawling-indexing/block-indexing";
export const NOINDEX_SNIPPET = '<meta name="robots" content="noindex, follow">';
export const THIN_USER_PAGE_WORDS = 250;
const ROW_LIMIT = 500;

/** @type {Record<string, string>} */
const KIND_LABELS = {
  search: "internal search results",
  share: "share pages",
  print: "print versions",
  profile: "user profiles",
  ugc: "user-created pages"
};

const SEARCH_PATH = /^\/(?:search|search-results|searchresults|catalogsearch|site-search)(?:\/|$)/i;
const SEARCH_PARAMS = new Set(["s", "q", "query", "search", "searchterm", "search_query", "keyword", "keywords"]);
const PRINT_PATH = /(?:^|\/)(?:print|printable|print-version|printer-friendly)(?:\/|$)/i;
const PRINT_PARAMS = new Map([
  ["print", /^(?:1|true|yes|y|)$/i],
  ["format", /^print$/i],
  ["view", /^print$/i],
  ["output", /^print$/i]
]);
const SHARE_PATH =
  /(?:^|\/)(?:share|shared|sharer|email-a-friend|send-to-friend|tell-a-friend|send-to-a-friend)(?:\/|$)/i;
const SHARE_PARAMS = /^(?:share|share_token|sharetoken|share_id|shareid|shared)$/i;
const PROFILE_PATH = /^\/(?:users?|profiles?|members?|u|people\/profile|community\/profile)\/[^/]+/i;
const UGC_PATH =
  /(?:^|\/)(?:comment-page-\d+|comments?|reply|replies|guestbook|wishlists?|wish-list|registry|user-lists?|my-list)(?:\/|$)/i;
const UGC_PARAMS = /^(?:replytocom|reply_to|comment_id|commentid)$/i;

/** @param {string} value */
function parse(value) {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

export function classifyUserPage(value = "") {
  const url = parse(value);
  if (!url) return "";
  const path = url.pathname;
  const params = [...url.searchParams.entries()].map(([key, val]) => [key.toLowerCase(), val]);
  if (SEARCH_PATH.test(path) || params.some(([key, val]) => SEARCH_PARAMS.has(key) && val.trim() !== ""))
    return "search";
  if (PRINT_PATH.test(path) || params.some(([key, val]) => PRINT_PARAMS.get(key)?.test(val))) return "print";
  if (SHARE_PATH.test(path) || params.some(([key]) => SHARE_PARAMS.test(key))) return "share";
  if (UGC_PATH.test(path) || params.some(([key]) => UGC_PARAMS.test(key))) return "ugc";
  if (PROFILE_PATH.test(path)) return "profile";
  return "";
}

export function originalOf(value = "") {
  const start = parse(value);
  if (!start) return "";
  let current = start;
  for (let pass = 0; pass < 4; pass += 1) {
    const kind = classifyUserPage(current.href);
    if (kind === "") return current.href === start.href ? "" : current.href;
    if (kind !== "print" && kind !== "share") return "";
    const next = stripMarker(current, kind);
    if (!next || next.href === current.href) return "";
    current = next;
  }
  return "";
}

/** @param {URL} source
 * @param {string} kind */
function stripMarker(source, kind) {
  const url = new URL(source.href);
  const pattern = kind === "print" ? PRINT_PATH : SHARE_PATH;
  const segments = url.pathname.split("/");
  const index = segments.findIndex((segment) => pattern.test(`/${segment}/`));

  if (kind === "share" && index >= 0 && index < segments.length - 1 && segments[index + 1] !== "") return null;
  url.pathname =
    segments
      .filter((segment) => !pattern.test(`/${segment}/`))
      .join("/")
      .replace(/\/{2,}/g, "/") || "/";
  for (const key of [...url.searchParams.keys()]) {
    const lower = key.toLowerCase();
    if (kind === "print" && PRINT_PARAMS.get(lower)?.test(url.searchParams.get(key) || ""))
      url.searchParams.delete(key);
    if (kind === "share" && SHARE_PARAMS.test(key)) url.searchParams.delete(key);
  }
  url.hash = "";
  return url;
}

/** @param {import("./audit/types").AuditPage} page */
const wordsOf = (page = {}) => Number(page.rendered?.wordCount ?? page.wordCount ?? page.static?.wordCount ?? NaN);

/** @typedef {(page: import("./audit/types").AuditPage) => { indexable?: boolean }} IndexVerdict */

/** @param {import("./audit/types").AuditPage[]} pages
 * @param {IndexVerdict} verdictOf */
export function indexableUserPages(pages = [], verdictOf = () => ({ indexable: true })) {
  const rows = [];
  const seen = new Set();
  for (const page of pages) {
    const url = page.rendered?.finalUrl || page.finalUrl || page.url || "";
    const kind = classifyUserPage(url);
    if (!kind || seen.has(url)) continue;
    seen.add(url);
    if (!verdictOf(page).indexable) continue;
    const words = wordsOf(page);
    if ((kind === "profile" || kind === "ugc") && !(words < THIN_USER_PAGE_WORDS)) continue;
    const original = originalOf(url);
    rows.push({
      url,
      kind,
      words: Number.isFinite(words) ? words : null,
      action: original ? "canonical" : "noindex",
      canonical: original,
      snippet: original ? `<link rel="canonical" href="${original}">` : NOINDEX_SNIPPET
    });
    if (rows.length >= ROW_LIMIT) break;
  }
  return rows;
}

/** @param {import("./audit/types").AuditPage[]} pages
 * @param {IndexVerdict} [verdictOf] */
export function userPageFindings(pages = [], verdictOf) {
  const rows = indexableUserPages(pages, verdictOf);
  if (!rows.length) return [];
  const counts = new Map();
  for (const row of rows) counts.set(row.kind, (counts.get(row.kind) || 0) + 1);
  const parts = [...counts.entries()].map(([kind, count]) => `${count} ${KIND_LABELS[kind]}`);
  const shown = rows
    .slice(0, 4)
    .map((row) => row.url)
    .join(", ");
  const severe = counts.has("search") || counts.has("share") || rows.length >= 10;
  /** @type {import("./audit/types").AuditFinding} */
  const finding = {
    type: "issue",
    severity: "warning",
    title: "Share, print, search or user pages can be indexed",
    why: "Search results pages, share links, print copies and thin user profiles or comment pages add nothing new to Google's index. Google asks sites to keep them out: they compete with your real pages, can be filled with spam by anyone, and use up crawl budget.",
    evidence: `${rows.length} indexable page${rows.length === 1 ? "" : "s"} (${parts.join(", ")}): ${shown}${rows.length > 4 ? ", …" : ""}.`,
    fix: "Add a noindex robots tag to search results, share links, thin profiles and user-created pages. Point print and share copies of a page at the original with a canonical tag. Don't block them in robots.txt, or Google can't see the noindex. user-pages.csv in the fix files lists each URL and the exact tag.",
    acceptance:
      "Every listed URL has a noindex robots tag (or X-Robots-Tag header) or a canonical tag pointing at the original page, and robots.txt still lets Google crawl it.",
    snippet: NOINDEX_SNIPPET,
    source: USER_PAGE_DOC,
    effort: "15-45 min",
    workType: "technical",
    userPages: rows
  };
  if (!severe) finding.severity = "notice";
  return [finding];
}

export const OWN_PRIVATE_PATH_PREFIXES = [
  "/beta",
  "/r/",
  "/p/",
  "/report/",
  "/score/",
  "/embed/",
  "/intake/",
  "/rv/",
  "/feedback/",
  "/cancel-feedback/",
  "/support/csat/",
  "/email/",
  "/badge/"
];

export const isOwnPrivatePath = (pathname = "") =>
  OWN_PRIVATE_PATH_PREFIXES.some((prefix) =>
    prefix.endsWith("/") ? pathname.startsWith(prefix) : pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
