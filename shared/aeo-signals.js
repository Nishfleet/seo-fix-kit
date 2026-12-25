/** @typedef {{ types: string[], node: Record<string, unknown>, listed?: boolean, top?: boolean, aside?: string }} SchemaNode */
/** @typedef {{ entityNames?: string[], entityAliases?: string[], nodes?: SchemaNode[], title?: string, isHome?: boolean }} BrandPage */

const STOP_WORDS = new Set(
  (
    "a an the and or but for nor with without your you our we us are was were be been is it its it's this that these those " +
    "from into onto over under than then there here what why when who whom which how can could should would will shall may " +
    "might must do does did done get got has have had not no yes all any each some more most best top new one use using " +
    "about via per vs versus near me my i to of in on at by as if so up out off"
  ).split(" ")
);

const SUPERLATIVE =
  /\b(best(?![- ]practices?)|#1|no\.\s?1\b|number one|leading(?! to| up)|top[- ]rated|industry[- ]leading|market[- ]leading|trusted by (?:thousands|millions|hundreds|many|leading|top)|award[- ]winning|unmatched|unparalleled|unrivall?ed|premier|ultimate|world[- ]class|state[- ]of[- ]the[- ]art|best[- ]in[- ]class|most (?:powerful|advanced|trusted|reliable|popular|innovative)|second to none|like no other)\b/i;

const CLAIM =
  /(\d+(?:\.\d+)?\s?%|\b(?:study|studies|survey|research|according to|data shows?|report(?:ed|s)? that|statistics?)\b)/i;

const SOCIAL_HOSTS =
  /(^|\.)(twitter\.com|x\.com|facebook\.com|linkedin\.com|instagram\.com|youtube\.com|tiktok\.com|pinterest\.com|threads\.net|reddit\.com\/(?:r|u)\/[^/]+\/?$)/i;

const MONTH_DATE =
  /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+\d{1,2},?\s+(19|20)\d{2}\b|\b\d{1,2}\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(19|20)\d{2}\b|\b(19|20)\d{2}-\d{2}-\d{2}\b|\b(updated|published|posted|last (?:updated|reviewed))\b[^.]{0,24}\b(19|20)\d{2}\b/i;

const BYLINE = /\b(?:Written by|Reviewed by|Author:?|By)\s+[A-Z][\p{L}'-]+(?:\s+[A-Z]\.?)?\s+[A-Z][\p{L}'-]+/u;

const PLAN_PRICE = /([$€£])\s?(\d[\d,]*(?:\.\d{1,2})?)\s*(?:\/\s*|per\s+)(mo|month|yr|year|user|seat)\b/gi;

const ASIDE_KEYS = new Set([
  "department",
  "subOrganization",
  "member",
  "members",
  "itemListElement",
  "makesOffer",
  "itemReviewed"
]);
const LIST_TYPES = new Set(["collectionpage", "itemlist", "listitem", "searchresultspage", "breadcrumblist"]);
const ARTICLE_TYPES = new Set(["article", "blogposting", "newsarticle", "techarticle", "report", "scholarlyarticle"]);
const ARTICLE_PATH = /^\/(blog|news|guides?|articles?|posts?|insights|resources|learn|journal|stories)\/[^/]+/i;
const ENTITY_TYPES = new Set([
  "organization",
  "corporation",
  "localbusiness",
  "onlinestore",
  "brand",
  "website",
  "professionalservice",
  "store"
]);
const LEGAL_SUFFIX =
  /\b(inc|llc|ltd|limited|gmbh|co|corp|corporation|company|plc|sa|ag|bv|pty|official site|\.com|\.io|\.ai|\.co)\b\.?/g;
const TITLE_SPLIT = /\s+[|\-–—·•»:]\s+/;

/** @param {string} word */
function stem(word) {
  const value = String(word);
  if (value.length > 4 && value.endsWith("ies")) return `${value.slice(0, -3)}y`;
  if (value.length > 3 && value.endsWith("s") && !value.endsWith("ss")) return value.slice(0, -1);
  return value;
}

/** @param {unknown} value */
export function contentTokens(value) {
  return [
    ...new Set(
      String(value ?? "")
        .toLowerCase()
        .normalize("NFKD")
        .replace(/[̀-ͯ]/g, "")
        .split(/[^\p{L}\p{N}]+/u)
        .filter((word) => word.length >= 3 && !STOP_WORDS.has(word))
        .map(stem)
    )
  ];
}

/** @param {unknown} text */
export function sentences(text) {
  return String(text ?? "")
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"“(])/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.split(/\s+/).length >= 4);
}

/** @param {unknown} text */
export function unsupportedSuperlatives(text) {
  return sentences(text).filter((sentence) => SUPERLATIVE.test(sentence) && !/\d/.test(sentence));
}

/** @param {unknown} text */
export function factCount(text) {
  return (String(text ?? "").match(/\d[\d,.]*\s?(%|[a-z]{1,8}\b)?/gi) || []).length;
}

/** @param {unknown} text */
export function claimSentences(text) {
  return sentences(text).filter((sentence) => CLAIM.test(sentence));
}

/** @template {{ href?: string } | null | undefined} L
 * @param {L[]} [links] */
export function sourceLinks(links = []) {
  return links.filter((link) => {
    try {
      const url = new URL(String(link?.href || ""));
      return /^https?:$/.test(url.protocol) && !SOCIAL_HOSTS.test(`${url.hostname}${url.pathname}`);
    } catch {
      return false;
    }
  });
}

/** @param {unknown} text */
export function hasVisibleDate(text) {
  return MONTH_DATE.test(String(text ?? ""));
}

/** @param {unknown} text */
export function hasByline(text) {
  return BYLINE.test(String(text ?? ""));
}

/** @param {unknown} text */
export function planPrices(text) {
  const out = new Set();
  for (const match of String(text ?? "").matchAll(PLAN_PRICE)) {
    const amount = Number(match[2].replace(/,/g, ""));
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const unit = /^(mo|month)$/i.test(match[3]) ? "mo" : /^(yr|year)$/i.test(match[3]) ? "yr" : "user";
    out.add(`${match[1]}${amount}/${unit}`);
  }
  return [...out];
}

/** @param {unknown[] | null} [jsonTexts] the page's JSON-LD script bodies */
export function schemaNodes(jsonTexts = []) {
  /** @type {SchemaNode[]} */
  const nodes = [];
  /** @param {unknown} input parsed JSON-LD
   * @param {number} depth
   * @param {boolean} [listed]
   * @param {boolean} [top]
   * @param {string | false} [aside] */
  const visit = (input, depth, listed = false, top = false, aside = false) => {
    const value = /** @type {Record<string, unknown>} */ (input);
    if (!value || typeof value !== "object" || depth > 6 || nodes.length > 200) return;
    if (Array.isArray(value)) {
      for (const item of value) visit(item, depth + 1, listed, top, aside);
      return;
    }
    const raw = value["@type"];
    const types = (Array.isArray(raw) ? raw : raw ? [raw] : []).map((type) => String(type).toLowerCase());
    if (types.length)
      nodes.push({
        types,
        node: value,
        ...(listed ? { listed } : {}),
        ...(top ? { top } : {}),
        ...(aside ? { aside } : {})
      });
    const lists = listed || types.some((type) => LIST_TYPES.has(type));
    for (const [key, child] of Object.entries(value)) {
      if (child && typeof child === "object")
        visit(child, depth + 1, lists, top && key === "@graph", aside || (ASIDE_KEYS.has(key) ? key : false));
    }
  };
  for (const text of jsonTexts || []) {
    visit(parseJson(text), 0, false, true);
  }
  return nodes;
}

/** @param {unknown} text */
function parseJson(text) {
  try {
    return JSON.parse(String(text || ""));
  } catch {
    return null;
  }
}

/** @param {SchemaNode[]} [nodes] */
export function articleMeta(nodes = []) {
  const articles = nodes.filter((item) => !item.listed && item.types.some((type) => ARTICLE_TYPES.has(type)));
  const raw = articles
    .flatMap((item) => [item.node.dateModified, item.node.datePublished])
    .filter((value) => String(value || "").trim());
  const dates = raw.map((value) => Date.parse(String(value))).filter(Number.isFinite);
  const author = articles.some((item) => {
    const value = item.node.author;
    const list = Array.isArray(value) ? value : value ? [value] : [];
    return list.some((entry) =>
      typeof entry === "string"
        ? entry.trim()
        : String(/** @type {{ name?: unknown } | null} */ (entry)?.name || "").trim()
    );
  });
  return {
    isArticle: articles.length > 0,
    author,
    newestDate: dates.length ? Math.max(...dates) : null,
    ...(raw.length && !dates.length ? { unreadableDate: true } : {})
  };
}

/** @param {unknown} path
 * @param {unknown[]} [types] */
export function looksLikeArticle(path, types = []) {
  const lower = types.map((type) => String(type).toLowerCase());
  if (lower.some((type) => type === "collectionpage" || type === "searchresultspage")) return false;
  return lower.some((type) => ARTICLE_TYPES.has(type)) || ARTICLE_PATH.test(String(path || ""));
}

const SECTION_WORDS = new Set(
  "blog news docs documentation help support guide guides resources home pricing plans features products services careers about contact learn academy".split(
    " "
  )
);

/** @param {SchemaNode[] | null} [nodes] */
export function entityNames(nodes = []) {
  const names = [];
  for (const item of nodes || []) {
    if (!item.top || item.listed || !item.types.some((type) => ENTITY_TYPES.has(type))) continue;
    const name = typeof item.node.name === "string" ? item.node.name.trim() : "";
    if (name && name.length <= 80) names.push(name);
  }
  return [...new Set(names)];
}

/** @param {SchemaNode[] | null} [nodes] */
export function entityAliases(nodes = []) {
  const aliases = [];
  for (const item of nodes || []) {
    if (!item.top || item.listed || !item.types.some((type) => ENTITY_TYPES.has(type))) continue;
    const raw = item.node.alternateName;
    for (const value of Array.isArray(raw) ? raw : [raw]) {
      const alias = typeof value === "string" ? value.trim() : "";
      if (alias && alias.length <= 80) aliases.push(alias);
    }
  }
  return [...new Set(aliases)];
}

/** @param {BrandPage} [page] */
export function brandNames(page = {}) {
  const schema = Array.isArray(page.entityNames) ? page.entityNames : entityNames(page.nodes);
  const aliases = Array.isArray(page.entityAliases) ? page.entityAliases : entityAliases(page.nodes);
  const parts = String(page.title || "")
    .split(TITLE_SPLIT)
    .map((part) => part.trim())
    .filter(Boolean);
  let suffix = "";
  if (!page.isHome && parts.length >= 2) {
    const last = parts[parts.length - 1];
    if (
      last.length >= 2 &&
      last.length <= 40 &&
      last.split(/\s+/).length <= 4 &&
      !SECTION_WORDS.has(last.toLowerCase())
    )
      suffix = last;
  }
  return { schema: [...new Set(schema)], aliases, suffix };
}

/** @param {unknown} name */
export function brandKey(name) {
  return String(name ?? "")
    .toLowerCase()
    .replace(/\s*&\s*|\s*\+\s*/g, " and ")
    .replace(LEGAL_SUFFIX, " ")
    .replace(/[^\p{L}\p{N}]+/gu, "")
    .trim();
}

/** @param {string} a
 * @param {string} b */
export function sameBrand(a, b) {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 3) return false;
  return a.includes(b) || b.includes(a);
}

/** @param {{ url: string, names?: string[] }[]} [pages]
 * @param {number} [minPages] */
export function brandGroups(pages = [], minPages = 2) {
  /** @type {{ key: string, label: string, pages: Set<string>, counts: Map<string, number> }[]} */
  const groups = [];
  for (const page of pages) {
    for (const name of page.names || []) {
      const key = brandKey(name);
      if (key.length < 2) continue;
      let group = groups.find((item) => sameBrand(item.key, key));
      if (!group) {
        group = { key, label: name, pages: new Set(), counts: new Map() };
        groups.push(group);
      }
      if (key.length < group.key.length) group.key = key;
      group.pages.add(page.url);
      group.counts.set(name, (group.counts.get(name) || 0) + 1);
    }
  }
  return groups
    .filter((group) => group.pages.size >= minPages)
    .map((group) => ({
      key: group.key,
      label: [...group.counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0],
      pages: [...group.pages]
    }))
    .sort((a, b) => b.pages.length - a.pages.length || a.key.localeCompare(b.key));
}

/** @param {unknown} query
 * @param {Set<string>} pageTokens
 * @param {Set<string>} [ignore] */
export function queryCoverage(query, pageTokens, ignore = new Set()) {
  const words = contentTokens(query).filter((word) => !ignore.has(word));
  if (!words.length) return 1;
  return words.filter((word) => pageTokens.has(word)).length / words.length;
}

export const FAN_OUT_LIMITS = Object.freeze({ pages: 5, questionsPerPage: 8, questionLength: 160, minCoverage: 0.5 });

/** @param {unknown} seed */
export function fanOutPrompt(seed) {
  const question = String(seed ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, FAN_OUT_LIMITS.questionLength);
  return [
    `An AI search engine answering "${question}" splits it into narrower web searches before it answers (query fan-out).`,
    `List the ${FAN_OUT_LIMITS.questionsPerPage} searches it would most likely run, one per line, written the way a buyer types them.`,
    "Plain text only: no numbering, no bullets, no commentary, no sources."
  ].join("\n");
}

/** @param {unknown} text */
export function parseFanOut(text) {
  const seen = new Set();
  /** @type {string[]} */
  const out = [];
  for (const raw of String(text ?? "").split(/\r?\n/)) {
    const line = raw
      .replace(/\[\d+\]/g, "")
      .replace(/\*\*|__|`/g, "")
      .replace(/^\s*(?:[-*•–]|\d+[.)]|\(\d+\))\s*/, "")
      .replace(/^["'“”]+|["'“”]+$/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!line || line.length > FAN_OUT_LIMITS.questionLength || /:$/.test(line)) continue;
    if (contentTokens(line).length < 2) continue;
    const key = contentTokens(line).sort().join(" ");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(line);
    if (out.length >= FAN_OUT_LIMITS.questionsPerPage) break;
  }
  return out;
}

/** @param {string[]} questions
 * @param {Set<string>} pageTokens
 * @param {Set<string>} [ignore] */
export function fanOutCoverage(questions, pageTokens, ignore = new Set()) {
  return questions.map((query) => {
    const coverage = Math.round(queryCoverage(query, pageTokens, ignore) * 100) / 100;
    return { query, coverage, covered: coverage >= FAN_OUT_LIMITS.minCoverage };
  });
}
