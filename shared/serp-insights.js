import { normalizeKeyword } from "./keyword-volume.js";
import { registrableDomain } from "./link-graph.js";
import { FEATURE_LABELS, featureCodes, serpFeatureRow } from "./serp-features.js";
import { tagRuleRows } from "./rank-tag-rules.js";

export const CTR_BY_POSITION = Object.freeze([0.28, 0.15, 0.1, 0.07, 0.05, 0.04, 0.03, 0.025, 0.02, 0.018]);
const TOTAL_CTR = CTR_BY_POSITION.reduce((sum, value) => sum + value, 0);
export const DEFAULT_DROP_THRESHOLD = 3;
export const MAX_TAGS_PER_KEYWORD = 5;

const PLATFORMS = new Set([
  "wikipedia.org",
  "youtube.com",
  "reddit.com",
  "amazon.com",
  "facebook.com",
  "linkedin.com",
  "quora.com",
  "pinterest.com",
  "instagram.com",
  "x.com",
  "twitter.com",
  "tiktok.com",
  "medium.com",
  "google.com"
]);

const STOPWORDS = new Set(
  (
    "a an and are as at be by can do does for from how i in is it its me my of on or our should the their them " +
    "there these this to was what when where which who why will with you your vs versus best top"
  ).split(" ")
);

export function clickShare(position) {
  return position >= 1 && position <= 10 ? CTR_BY_POSITION[position - 1] : 0;
}

export function tokens(value) {
  return [
    ...new Set(
      String(value || "")
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .filter((word) => word.length > 1 && !STOPWORDS.has(word))
        .map((word) => (word.length > 4 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word))
    )
  ];
}

function coverage(wanted, have) {
  if (!wanted.length) return 0;
  const set = have instanceof Set ? have : new Set(have);
  return wanted.filter((word) => set.has(word)).length / wanted.length;
}

export function urlKey(value) {
  try {
    const url = new URL(String(value));
    const host = url.hostname.replace(/^www\./, "").toLowerCase();
    const path = url.pathname.replace(/\/+$/, "") || "/";
    return `${host}${path}${url.search}`;
  } catch {
    return "";
  }
}

export function latestByKeyword(rows) {
  const latest = new Map();
  for (const row of [...rows].sort((a, b) => String(b.checkedAt).localeCompare(String(a.checkedAt)))) {
    if (!latest.has(row.keyword)) latest.set(row.keyword, row);
  }
  return [...latest.values()];
}

function volumeIndex(volumes, keywords) {
  const known = new Map();
  for (const row of volumes || []) {
    const monthly = Number(row?.monthly);
    if (row?.keyword && monthly > 0) known.set(String(row.keyword), monthly);
  }
  const values = [...known.values()].sort((a, b) => a - b);
  const fallback = values.length ? values[Math.floor(values.length / 2)] : 1;
  return new Map(keywords.map((keyword) => [keyword, known.get(keyword) ?? fallback]));
}

function visibilityByDomain(latest, weights) {
  const visibility = new Map();
  const keywordsByDomain = new Map();
  let available = 0;
  for (const row of latest) {
    const weight = weights.get(row.keyword) ?? 1;
    available += weight * TOTAL_CTR;
    const seen = new Set();
    for (const hit of row.results || []) {
      const domain = hit.domain || registrableDomain(hit.url);
      if (!domain || seen.has(domain)) continue;
      seen.add(domain);
      visibility.set(domain, (visibility.get(domain) || 0) + weight * clickShare(hit.position));
      keywordsByDomain.set(domain, (keywordsByDomain.get(domain) || 0) + 1);
    }
  }
  return { visibility, keywordsByDomain, available };
}

const percent = (value) => Math.round(value * 1000) / 10;

export function shareOfVoice(latest, { domain, competitors = [], volumes = [] }) {
  const weights = volumeIndex(
    volumes,
    latest.map((row) => row.keyword)
  );
  const { visibility, keywordsByDomain, available } = visibilityByDomain(latest, weights);
  const share = (name) => (available ? percent((visibility.get(name) || 0) / available) : 0);
  const named = [domain, ...competitors.filter((name) => name && name !== domain)];
  return {
    weighted: Boolean((volumes || []).length),
    rows: named.map((name) => ({
      domain: name,
      own: name === domain,
      share: share(name),
      keywords: keywordsByDomain.get(name) || 0
    }))
  };
}

export function discoveredCompetitors(latest, { domain, competitors = [], volumes = [], limit = 8 }) {
  const weights = volumeIndex(
    volumes,
    latest.map((row) => row.keyword)
  );
  const { visibility, keywordsByDomain, available } = visibilityByDomain(latest, weights);
  const named = new Set(competitors);
  return [...visibility.entries()]
    .filter(([name]) => name !== domain && !PLATFORMS.has(name) && (keywordsByDomain.get(name) || 0) >= 2)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([name, value]) => ({
      domain: name,
      share: available ? percent(value / available) : 0,
      keywords: keywordsByDomain.get(name) || 0,
      named: named.has(name)
    }));
}

export function shareTrend(history, { domain, volumes = [] }) {
  const weeks = new Map();
  for (const row of history) {
    const week = weekOf(row.checkedAt);
    if (!week) continue;
    if (!weeks.has(week)) weeks.set(week, []);
    weeks.get(week).push(row);
  }
  return [...weeks.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-12)
    .map(([week, rows]) => {
      const latest = latestByKeyword(rows);
      return { week, share: shareOfVoice(latest, { domain, volumes }).rows[0].share, keywords: latest.length };
    });
}

function weekOf(value) {
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return "";
  const date = new Date(time);
  const offset = (date.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - offset))
    .toISOString()
    .slice(0, 10);
}

export const CLUSTER_LIMITS = Object.freeze({ minShared: 3, maxShared: 7, maxSize: 50 });

export function topicClusters(
  latest,
  { minShared = CLUSTER_LIMITS.minShared, volumes = [], maxSize = CLUSTER_LIMITS.maxSize } = {}
) {
  const needed = Math.min(CLUSTER_LIMITS.maxShared, Math.max(1, Math.round(Number(minShared)) || 1));
  const rows = latest.filter((row) => (row.results || []).length);
  const weights = volumeIndex(
    volumes,
    rows.map((row) => row.keyword)
  );
  const urlSets = new Map(rows.map((row) => [row, new Set(row.results.map((hit) => urlKey(hit.url)).filter(Boolean))]));
  const words = (row) => row.keyword.trim().split(/\s+/).length;
  const byPull = (a, b) =>
    (weights.get(b.keyword) || 0) - (weights.get(a.keyword) || 0) ||
    words(a) - words(b) ||
    a.keyword.length - b.keyword.length ||
    a.keyword.localeCompare(b.keyword);
  const order = [...rows].sort(byPull);
  const taken = new Set();
  const groups = new Map();
  for (const hub of order) {
    if (taken.has(hub)) continue;
    taken.add(hub);
    const hubUrls = urlSets.get(hub);
    const group = [hub];
    for (const row of order) {
      if (group.length >= maxSize) break;
      if (taken.has(row)) continue;
      let shared = 0;
      for (const url of urlSets.get(row)) if (hubUrls.has(url)) shared += 1;
      if (shared < needed) continue;
      taken.add(row);
      group.push(row);
    }
    groups.set(hub, group);
  }
  return [...groups.values()]
    .filter((group) => group.length >= 2)
    .map((group) => {
      const sorted = [...group].sort(byPull);
      const ranked = group.filter((row) => row.position > 0).map((row) => row.position);
      const pages = new Set(group.filter((row) => row.url).map((row) => urlKey(row.url)));
      return {
        name: sorted[0].keyword,
        keywords: sorted.map((row) => row.keyword),
        bestPosition: ranked.length ? Math.min(...ranked) : 0,
        ownPages: pages.size
      };
    })
    .sort((a, b) => b.keywords.length - a.keywords.length || a.name.localeCompare(b.name));
}

export function cleanTags(input) {
  const values = Array.isArray(input) ? input : String(input || "").split(",");
  return [
    ...new Set(
      values
        .map((value) =>
          String(value || "")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 40)
        )
        .filter(Boolean)
    )
  ].slice(0, MAX_TAGS_PER_KEYWORD);
}

export function keywordGroups(latest, tagRows, { domain, volumes = [], rules = [] }) {
  const weights = volumeIndex(
    volumes,
    latest.map((row) => row.keyword)
  );
  const byTag = new Map();
  const byKeyword = new Map(latest.map((row) => [row.keyword, row]));
  const ruleRows = tagRuleRows(latest, rules, volumes);
  const automatic = new Set(ruleRows.map((row) => row.tag));
  for (const { keyword, tag } of [...(tagRows || []), ...ruleRows]) {
    if (!byKeyword.has(keyword)) continue;
    if (!byTag.has(tag)) byTag.set(tag, new Set());
    byTag.get(tag).add(byKeyword.get(keyword));
  }
  return [...byTag.entries()]
    .map(([tag, set]) => {
      const rows = [...set];
      const ranked = rows.filter((row) => row.position > 0);
      const share = shareOfVoice(rows, { domain, volumes }).rows[0].share;
      return {
        tag,
        keywords: rows.length,
        top3: ranked.filter((row) => row.position <= 3).length,
        top10: ranked.length,
        averagePosition: ranked.length
          ? Math.round((ranked.reduce((sum, row) => sum + row.position, 0) / ranked.length) * 10) / 10
          : null,
        monthly: rows.reduce((sum, row) => sum + (weights.get(row.keyword) || 0), 0),
        share,
        automatic: automatic.has(tag)
      };
    })
    .sort((a, b) => b.keywords - a.keywords || a.tag.localeCompare(b.tag));
}

export const TAG_HISTORY_LIMITS = Object.freeze({ weeks: 12, tags: 12 });

/** @param {any[]} history stored rank snapshots, any order
 * @param {any[]} tagRows the site's keyword tags
 * @param {{ domain: string, volumes?: any[], rules?: any[] }} options the site, keyword volumes and tag rules
 * @returns {{ tag: string, points: { week: string, keywords: number, top3: number, top10: number, averagePosition: number | null, share: number }[] }[]} each group's weekly results, oldest week first */
export function tagHistory(history, tagRows, { domain, volumes = [], rules = [] }) {
  const weeks = new Map();
  for (const row of history || []) {
    const week = weekOf(row.checkedAt);
    if (!week) continue;
    if (!weeks.has(week)) weeks.set(week, []);
    weeks.get(week).push(row);
  }
  const byTag = new Map();
  for (const [week, rows] of [...weeks.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-TAG_HISTORY_LIMITS.weeks)) {
    for (const group of keywordGroups(latestByKeyword(rows), tagRows, { domain, volumes, rules })) {
      if (!byTag.has(group.tag)) byTag.set(group.tag, []);
      byTag.get(group.tag).push({
        week,
        keywords: group.keywords,
        top3: group.top3,
        top10: group.top10,
        averagePosition: group.averagePosition,
        share: group.share
      });
    }
  }
  return [...byTag.entries()]
    .map(([tag, points]) => ({ tag, points }))
    .sort((a, b) => (b.points.at(-1)?.keywords || 0) - (a.points.at(-1)?.keywords || 0) || a.tag.localeCompare(b.tag))
    .slice(0, TAG_HISTORY_LIMITS.tags);
}

export function rankDrops(previous, current, threshold = DEFAULT_DROP_THRESHOLD) {
  const limit = Math.max(1, Math.min(50, Math.round(Number(threshold) || DEFAULT_DROP_THRESHOLD)));
  const before = new Map(previous.map((row) => [row.keyword, row]));
  return current
    .map((row) => {
      const old = before.get(row.keyword);
      if (!old || !(old.position > 0)) return null;
      const lost = !(row.position > 0);
      if (lost && old.position > (Number(row.depth) || 10)) return null;
      if (!lost && row.position - old.position < limit) return null;
      return {
        keyword: row.keyword,
        from: old.position,
        to: row.position || 0,
        depth: Number(row.depth) || 10,
        url: row.url || old.url || "",
        since: old.checkedAt || ""
      };
    })
    .filter(Boolean)
    .sort((a, b) => (b.to || 11) - b.from - ((a.to || 11) - a.from) || a.keyword.localeCompare(b.keyword));
}

export const DEFAULT_RANK_BANDS = Object.freeze([3, 10]);

export function rankBands(value) {
  const list = Array.isArray(value) ? value : String(value ?? "").split(/[\s,;]+/);
  return [...new Set(list.map((item) => Math.round(Number(item))).filter((n) => n >= 1 && n <= 100))]
    .sort((a, b) => a - b)
    .slice(0, 4);
}

export function rankMoves(previous, current, rules = {}) {
  const limit = Math.max(1, Math.min(50, Math.round(Number(rules.gainBy) || DEFAULT_DROP_THRESHOLD)));
  const bands = rankBands(rules.bands ?? DEFAULT_RANK_BANDS);
  const before = new Map(previous.map((row) => [row.keyword, row]));
  const moves = { gained: [], entered: [], left: [], pageChanged: [] };
  for (const row of current) {
    const old = before.get(row.keyword);
    if (!old) continue;
    const from = old.position > 0 ? old.position : 0;
    const to = row.position > 0 ? row.position : 0;
    const oldDepth = Number(old.depth) || 10;
    const depth = Number(row.depth) || 10;
    const base = { keyword: row.keyword, from, to, depth, url: row.url || old.url || "" };
    if (rules.gains !== false && to && (from ? from - to >= limit : true)) moves.gained.push(base);
    const entered = bands.find((band) => to && to <= band && (from ? from > band : oldDepth >= band));
    if (entered) moves.entered.push({ ...base, band: entered });
    const left = [...bands].reverse().find((band) => from && from <= band && (to ? to > band : depth >= band));
    if (left) moves.left.push({ ...base, band: left });
    if (rules.pages !== false && from && to && old.url && row.url && urlKey(old.url) !== urlKey(row.url)) {
      moves.pageChanged.push({ ...base, from_url: old.url, url: row.url });
    }
  }
  const gain = (row) => (row.from || 101) - row.to;
  moves.gained.sort((a, b) => gain(b) - gain(a) || a.keyword.localeCompare(b.keyword));
  moves.entered.sort((a, b) => a.band - b.band || a.to - b.to || a.keyword.localeCompare(b.keyword));
  moves.left.sort((a, b) => a.band - b.band || a.from - b.from || a.keyword.localeCompare(b.keyword));
  moves.pageChanged.sort((a, b) => a.to - b.to || a.keyword.localeCompare(b.keyword));
  return moves;
}

export function hasRankMoves(moves) {
  return Boolean(
    moves && (moves.gained?.length || moves.entered?.length || moves.left?.length || moves.pageChanged?.length)
  );
}

export function pageSwitches(history) {
  const pages = new Map();
  for (const row of history) {
    if (!(row.position > 0) || !row.url) continue;
    if (!pages.has(row.keyword)) pages.set(row.keyword, new Map());
    const key = urlKey(row.url);
    const seen = pages.get(row.keyword);
    if (!seen.has(key)) seen.set(key, row.url);
  }
  return [...pages.entries()]
    .filter(([, seen]) => seen.size >= 2)
    .map(([keyword, seen]) => ({ keyword, urls: [...seen.values()].slice(0, 4) }))
    .sort((a, b) => b.urls.length - a.urls.length || a.keyword.localeCompare(b.keyword));
}

export function turbulence(before, after) {
  const positions = (rows) => {
    const map = new Map();
    for (const hit of rows || []) {
      const key = urlKey(hit.url);
      const position = Number(hit.position);
      if (key && position >= 1 && position <= 10 && !map.has(key)) map.set(key, position);
    }
    return map;
  };
  const a = positions(before);
  const b = positions(after);
  if (!a.size || !b.size) return null;
  let moved = 0;
  for (const url of new Set([...a.keys(), ...b.keys()])) moved += Math.abs((a.get(url) || 11) - (b.get(url) || 11));
  return Math.min(10, Math.round((moved / 110) * 100) / 10);
}

export function dailyTurbulence(pairs) {
  const scores = pairs.map(([before, after]) => turbulence(before, after)).filter((score) => score !== null);
  if (!scores.length) return null;
  return {
    score: Math.round((scores.reduce((sum, score) => sum + score, 0) / scores.length) * 10) / 10,
    keywords: scores.length
  };
}

export function featureSummary(latest, domain) {
  const counts = new Map();
  const opportunities = [];
  for (const row of latest) {
    const codes = featureCodes(row.features);
    for (const code of codes) counts.set(code, (counts.get(code) || 0) + 1);
    const detail = serpFeatureRow(row.features, domain, row.position);
    if (detail && detail.snippetOwner && !detail.ownSnippet && row.position > 0 && row.position <= 5) {
      opportunities.push({ keyword: row.keyword, kind: "snippet", position: row.position, owner: detail.snippetOwner });
    }
  }
  const read = latest.filter((row) => row.features).length;
  return {
    read,
    counts: Object.keys(FEATURE_LABELS)
      .filter((code) => counts.has(code))
      .map((code) => ({ code, label: FEATURE_LABELS[code], keywords: counts.get(code) })),
    opportunities: opportunities.sort((a, b) => a.position - b.position || a.keyword.localeCompare(b.keyword)),
    rows: latest
      .filter((row) => row.features)
      .map((row) => ({
        keyword: row.keyword,
        position: row.position,
        ...serpFeatureRow(row.features, domain, row.position)
      }))
  };
}

export function pageText(page) {
  return {
    url: String(page?.url || ""),
    finalUrl: String(page?.finalUrl || page?.url || ""),
    title: String(page?.title || ""),
    h1: String(page?.h1 || ""),
    headings: (page?.headings || []).map((heading) => String(heading?.text ?? heading ?? "")).slice(0, 80),
    text: String(page?.text || "").slice(0, 6000),
    indexable: page?.indexable !== false
  };
}

function pageIndex(pages) {
  const index = new Map();
  for (const page of pages) {
    for (const url of [page.url, page.finalUrl]) {
      const key = urlKey(url);
      if (key && !index.has(key)) index.set(key, page);
    }
  }
  return index;
}

export function questionCovered(question, page) {
  const wanted = tokens(question);
  if (!wanted.length) return true;
  if (page.headings.some((heading) => coverage(wanted, tokens(heading)) >= 0.6)) return true;
  return page.text.split(/[.!?]+\s/).some((sentence) => coverage(wanted, tokens(sentence)) >= 0.85);
}

export function questionGaps(rows, pages, limit = 20) {
  const index = pageIndex(pages.map(pageText));
  const gaps = [];
  for (const row of rows) {
    const questions = row.features?.questions || [];
    if (!(row.position > 0) || !row.url || !questions.length) continue;
    const page = index.get(urlKey(row.url));
    if (!page) continue;
    const missing = questions.map((item) => item.q).filter((question) => !questionCovered(question, page));
    if (missing.length)
      gaps.push({ keyword: row.keyword, url: row.url, missing, answered: questions.length - missing.length });
  }
  return gaps.sort((a, b) => b.missing.length - a.missing.length || a.keyword.localeCompare(b.keyword)).slice(0, limit);
}

function pathWords(url) {
  try {
    return new URL(url).pathname;
  } catch {
    return "";
  }
}

export function pageMatch(keyword, page) {
  const wanted = tokens(keyword);
  if (!wanted.length) return 0;
  return (
    3 * coverage(wanted, tokens(page.title)) +
    2 * coverage(wanted, tokens(page.h1)) +
    2 * coverage(wanted, tokens(pathWords(page.url)))
  );
}

export function wrongPages(rows, pages, limit = 20) {
  const texts = pages.map(pageText).filter((page) => page.indexable);
  const index = pageIndex(texts);
  const out = [];
  for (const row of rows) {
    if (!(row.position > 0) || !row.url) continue;
    const ranking = index.get(urlKey(row.url));
    if (!ranking) continue;
    const rankingScore = pageMatch(row.keyword, ranking);
    let best = null;
    for (const page of texts) {
      if (page === ranking) continue;
      const score = pageMatch(row.keyword, page);
      if (!best || score > best.score) best = { page, score };
    }
    if (best && best.score >= 4 && best.score >= rankingScore + 2) {
      out.push({
        keyword: row.keyword,
        position: row.position,
        rankingUrl: row.url,
        betterUrl: best.page.finalUrl || best.page.url,
        betterTitle: best.page.title
      });
    }
  }
  return out.sort((a, b) => a.position - b.position || a.keyword.localeCompare(b.keyword)).slice(0, limit);
}

export function buildPageSerpInsights(tracking, pages) {
  if (tracking?.status !== "ready" || !Array.isArray(pages) || !pages.length) return null;
  const rows = (tracking.keywords || []).map((row) => ({
    keyword: row.keyword,
    position: row.position,
    url: row.url,
    features: { questions: (row.serp?.questions || []).map((q) => ({ q })) }
  }));
  const questions = questionGaps(rows, pages);
  const wrong = wrongPages(rows, pages);
  if (!questions.length && !wrong.length) return { status: "clear", questions, wrongPages: wrong };
  return { status: "ready", questions, wrongPages: wrong };
}

export function serpInsightsTeaser(insights) {
  if (!insights?.site) return null;
  return {
    status: "locked",
    keywords: insights.keywords,
    features: insights.features?.counts?.length || 0,
    questions: (insights.questions || []).reduce((sum, row) => sum + row.missing.length, 0),
    wrongPages: (insights.wrongPages || []).length,
    drops: (insights.drops?.rows || []).length
  };
}

export const POSITION_GAP = 3;

export function searchConsolePositions(rows) {
  const byKeyword = new Map();
  for (const row of rows || []) {
    const keyword = normalizeKeyword(row?.query ?? row?.keyword);
    const position = Number(row?.position);
    const impressions = Number(row?.impressions) || 0;
    if (!keyword || !(position > 0) || row?.source !== "search-console-api") continue;
    if (!byKeyword.has(keyword))
      byKeyword.set(keyword, { weighted: 0, weights: 0, impressions: 0, clicks: 0, best: null });
    const entry = byKeyword.get(keyword);
    const weight = Math.max(1, impressions);
    entry.weighted += position * weight;
    entry.weights += weight;
    entry.impressions += impressions;
    entry.clicks += Number(row?.clicks) || 0;
    if (!entry.best || impressions > entry.best.impressions)
      entry.best = { url: String(row?.pageUrl || ""), impressions };
  }
  const out = new Map();
  for (const [keyword, entry] of byKeyword) {
    out.set(keyword, {
      position: Math.round((entry.weighted / entry.weights) * 10) / 10,
      impressions: entry.impressions,
      clicks: entry.clicks,
      url: entry.best?.url || ""
    });
  }
  return out;
}

export function positionVerdict(tracked, searchConsole, gap = POSITION_GAP) {
  const seen = tracked > 0 ? tracked : 11;
  if (seen > 10 && searchConsole > 10) return "agree";
  const difference = seen - searchConsole;
  if (difference >= gap) return "lower";
  if (difference <= -gap) return "higher";
  return "agree";
}

export function positionChecks(keywords) {
  const rows = (keywords || []).filter((row) => row?.gsc?.position > 0);
  const out = [];
  for (const row of rows) {
    const verdict = positionVerdict(row.position, row.gsc.position);
    const pageDiffers = Boolean(row.position > 0 && row.url && row.gsc.url && urlKey(row.url) !== urlKey(row.gsc.url));
    if (verdict === "agree" && !pageDiffers) continue;
    out.push({
      keyword: row.keyword,
      tracked: row.position || 0,
      searchConsole: row.gsc.position,
      impressions: row.gsc.impressions,
      verdict,
      trackedUrl: row.url || "",
      searchConsoleUrl: pageDiffers ? row.gsc.url : ""
    });
  }
  return {
    checked: rows.length,
    agree: rows.length - out.length,
    rows: out.sort((a, b) => b.impressions - a.impressions || a.keyword.localeCompare(b.keyword)).slice(0, 25)
  };
}
