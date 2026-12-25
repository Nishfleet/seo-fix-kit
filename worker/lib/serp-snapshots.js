import { registrableDomain } from "../../shared/link-graph.js";
import { serpPageTypes } from "../../shared/serp-page-types.js";
import { unpackFeatures } from "../../shared/serp-features.js";
import { TAG_RULES_MAX, cleanTagRule, tagRuleRows } from "../../shared/rank-tag-rules.js";
import {
  DEFAULT_DROP_THRESHOLD,
  DEFAULT_RANK_BANDS,
  MAX_TAGS_PER_KEYWORD,
  cleanTags,
  dailyTurbulence,
  discoveredCompetitors,
  featureSummary,
  keywordGroups,
  tagHistory,
  latestByKeyword,
  pageSwitches,
  positionChecks,
  rankBands,
  shareOfVoice,
  shareTrend,
  topicClusters
} from "../../shared/serp-insights.js";
import { cleanText } from "../../shared/text.js";
import { parseJson } from "./text.js";

const DAY_MS = 86_400_000;
const HISTORY_DAYS = 180;
const LATEST_DAYS = 90;
const TURBULENCE_DAYS = 30;
const TURBULENCE_KEYWORDS = 600;
const TURBULENCE_MIN_KEYWORDS = 5;

const INSERT_SNAPSHOT = `INSERT OR IGNORE INTO serp_snapshots (owner_email, site_domain, keyword, market, checked_at,
  position, url, results_json, ai_sources_json, features_json, depth) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

export async function recordSerpSnapshots(env, ownerEmail, siteDomain, market, snapshots) {
  if (!env?.WAITLIST_DB || !ownerEmail || !siteDomain || !snapshots?.length) return;
  try {
    await env.WAITLIST_DB.batch(
      snapshots.map((row) =>
        env.WAITLIST_DB.prepare(INSERT_SNAPSHOT).bind(
          ownerEmail,
          siteDomain,
          cleanText(row.keyword, 200),
          market,
          row.checkedAt,
          Number(row.position) || 0,
          String(row.url || "").slice(0, 500),
          JSON.stringify((row.organic || []).slice(0, 20).map((hit) => [hit.position, String(hit.url).slice(0, 500)])),
          Array.isArray(row.aiSources) ? JSON.stringify(row.aiSources.slice(0, 20)) : null,
          row.features ? JSON.stringify(row.features) : null,
          Number(row.depth) || 10
        )
      )
    );
  } catch (error) {
    console.error("SERP snapshots could not be saved", error);
  }
}

export function snapshotRow(row) {
  return {
    keyword: String(row.keyword),
    market: String(row.market || ""),
    checkedAt: String(row.checked_at),
    position: Number(row.position) || 0,
    depth: Number(row.depth) || 10,
    url: String(row.url || ""),
    results: parseJson(row.results_json, []).map(([position, url]) => ({
      position: Number(position),
      url: String(url),
      domain: registrableDomain(url)
    })),
    aiSources:
      row.ai_sources_json === null || row.ai_sources_json === undefined ? null : parseJson(row.ai_sources_json, []),
    features: unpackFeatures(row.features_json)
  };
}

export async function readSerpSnapshots(
  env,
  ownerEmail,
  siteDomain,
  { days = HISTORY_DAYS, now = Date.now(), market = "" } = {}
) {
  if (!env?.WAITLIST_DB || !ownerEmail || !siteDomain) return [];
  const since = new Date(now - days * DAY_MS).toISOString();
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT keyword, market, checked_at, position, depth, url, results_json, ai_sources_json, features_json FROM serp_snapshots
      WHERE owner_email = ? AND site_domain = ? AND checked_at >= ? AND (? = '' OR market = ?)
      ORDER BY checked_at DESC LIMIT 5000`
  )
    .bind(ownerEmail, siteDomain, since, market, market)
    .all();
  return (rows.results || []).map(snapshotRow);
}

export function previousFor(history, current) {
  const out = [];
  const byKeyword = new Map();
  for (const row of history) {
    if (!byKeyword.has(row.keyword)) byKeyword.set(row.keyword, []);
    byKeyword.get(row.keyword).push(row);
  }
  for (const row of current) {
    const older = (byKeyword.get(row.keyword) || [])
      .filter((item) => item.checkedAt < row.checkedAt)
      .sort((a, b) => b.checkedAt.localeCompare(a.checkedAt))[0];
    if (older) out.push(older);
  }
  return out;
}

export async function alertRules(env, ownerEmail, siteDomain) {
  const row = await env?.WAITLIST_DB?.prepare(
    `SELECT drop_by, notify_gains, bands, notify_pages FROM rank_alert_rules WHERE owner_email = ? AND site_domain = ? LIMIT 1`
  )
    .bind(ownerEmail, siteDomain)
    .first()
    .catch(() => null);
  const dropBy = Number(row?.drop_by) || DEFAULT_DROP_THRESHOLD;
  return {
    dropBy,
    gainBy: dropBy,
    gains: row ? Number(row.notify_gains ?? 1) !== 0 : true,
    bands: row ? rankBands(row.bands ?? DEFAULT_RANK_BANDS) : [...DEFAULT_RANK_BANDS],
    pages: row ? Number(row.notify_pages ?? 1) !== 0 : true
  };
}

export async function dropThreshold(env, ownerEmail, siteDomain) {
  return (await alertRules(env, ownerEmail, siteDomain)).dropBy;
}

export async function saveAlertRules(env, ownerEmail, siteDomain, input, now = new Date().toISOString()) {
  const current = await alertRules(env, ownerEmail, siteDomain);
  const next = { ...current };
  if (input.dropBy !== undefined) {
    const dropBy = Math.round(Number(input.dropBy));
    if (!Number.isFinite(dropBy) || dropBy < 1 || dropBy > 50) {
      return { ok: false, error: "Choose a drop between 1 and 50 positions." };
    }
    next.dropBy = dropBy;
  }
  if (input.notifyGains !== undefined) next.gains = Boolean(input.notifyGains);
  if (input.notifyPageChanges !== undefined) next.pages = Boolean(input.notifyPageChanges);
  if (input.bands !== undefined) {
    const raw = Array.isArray(input.bands)
      ? input.bands
      : String(input.bands)
          .split(/[\s,;]+/)
          .filter(Boolean);
    const bands = rankBands(raw);
    if (bands.length !== raw.length)
      return { ok: false, error: "Use up to 4 positions between 1 and 100, like 3 and 10." };
    next.bands = bands;
  }
  await env.WAITLIST_DB.prepare(
    `INSERT INTO rank_alert_rules (owner_email, site_domain, drop_by, notify_gains, bands, notify_pages, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (owner_email, site_domain) DO UPDATE SET drop_by = excluded.drop_by, notify_gains = excluded.notify_gains,
        bands = excluded.bands, notify_pages = excluded.notify_pages, updated_at = excluded.updated_at`
  )
    .bind(ownerEmail, siteDomain, next.dropBy, next.gains ? 1 : 0, next.bands.join(","), next.pages ? 1 : 0, now)
    .run();
  return { ok: true, dropBy: next.dropBy, rules: { ...next, gainBy: next.dropBy } };
}

export async function saveDropThreshold(env, ownerEmail, siteDomain, value, now = new Date().toISOString()) {
  return saveAlertRules(env, ownerEmail, siteDomain, { dropBy: value }, now);
}

const TAG_PAGE = 2000;
const TAG_PAGES_MAX = 25;

export async function readTags(env, ownerEmail, siteDomain) {
  const out = [];
  let after = { tag: "", keyword: "" };
  for (let page = 0; page < TAG_PAGES_MAX; page += 1) {
    const rows = await env.WAITLIST_DB.prepare(
      `SELECT keyword, tag FROM serp_keyword_tags WHERE owner_email = ? AND site_domain = ?
        AND (tag > ? OR (tag = ? AND keyword > ?)) ORDER BY tag, keyword LIMIT ${TAG_PAGE}`
    )
      .bind(ownerEmail, siteDomain, after.tag, after.tag, after.keyword)
      .all();
    const found = rows.results || [];
    out.push(...found);
    if (found.length < TAG_PAGE) break;
    after = found.at(-1);
  }
  return out;
}

async function tagsForKeywords(env, ownerEmail, siteDomain, keywords) {
  const existing = new Map();
  for (let start = 0; start < keywords.length; start += 40) {
    const chunk = keywords.slice(start, start + 40);
    const marks = chunk.map(() => "?").join(", ");
    const rows = await env.WAITLIST_DB.prepare(
      `SELECT keyword, tag FROM serp_keyword_tags WHERE owner_email = ? AND site_domain = ? AND keyword IN (${marks})`
    )
      .bind(ownerEmail, siteDomain, ...chunk)
      .all();
    for (const row of rows.results || []) {
      if (!existing.has(row.keyword)) existing.set(row.keyword, new Set());
      existing.get(row.keyword).add(row.tag);
    }
  }
  return existing;
}

const MAX_BULK_KEYWORDS = 1000;

async function knownKeywords(env, ownerEmail, siteDomain, keywords) {
  const known = new Set();
  for (let start = 0; start < keywords.length; start += 40) {
    const chunk = keywords.slice(start, start + 40);
    const marks = chunk.map(() => "?").join(", ");
    const rows = await env.WAITLIST_DB.prepare(
      `SELECT keyword FROM rank_keywords WHERE owner_email = ? AND site_domain = ? AND keyword IN (${marks})
        UNION SELECT DISTINCT keyword FROM serp_snapshots WHERE owner_email = ? AND site_domain = ? AND keyword IN (${marks})`
    )
      .bind(ownerEmail, siteDomain, ...chunk, ownerEmail, siteDomain, ...chunk)
      .all();
    for (const row of rows.results || []) known.add(row.keyword);
  }
  return known;
}

export async function addKeywordTags(env, ownerEmail, siteDomain, pairs, now = new Date().toISOString()) {
  if (!env?.WAITLIST_DB || !ownerEmail || !siteDomain) return 0;
  const wanted = new Map();
  for (const pair of pairs || []) {
    const keyword = cleanText(pair?.keyword, 200);
    const tags = cleanTags(pair?.tags);
    if (!keyword || !tags.length) continue;
    wanted.set(keyword, cleanTags([...(wanted.get(keyword) || []), ...tags]));
  }
  if (!wanted.size) return 0;
  const existing = await tagsForKeywords(env, ownerEmail, siteDomain, [...wanted.keys()]);
  const inserts = [];
  for (const [keyword, tags] of wanted) {
    const have = existing.get(keyword) || new Set();
    let room = MAX_TAGS_PER_KEYWORD - have.size;
    for (const tag of tags) {
      if (have.has(tag) || room <= 0) continue;
      room -= 1;
      inserts.push([keyword, tag]);
    }
  }
  for (let start = 0; start < inserts.length; start += 400) {
    await env.WAITLIST_DB.batch(
      inserts
        .slice(start, start + 400)
        .map(([keyword, tag]) =>
          env.WAITLIST_DB.prepare(
            `INSERT OR IGNORE INTO serp_keyword_tags (owner_email, site_domain, keyword, tag, created_at) VALUES (?, ?, ?, ?, ?)`
          ).bind(ownerEmail, siteDomain, keyword, tag, now)
        )
    );
  }
  return inserts.length;
}

async function saveBulkTags(env, ownerEmail, siteDomain, input, now) {
  const keywords = [...new Set(input.keywords.map((value) => cleanText(value, 200)).filter(Boolean))];
  if (!keywords.length) return { ok: false, error: "Pick at least one keyword." };
  if (keywords.length > MAX_BULK_KEYWORDS) {
    return { ok: false, error: `Change up to ${MAX_BULK_KEYWORDS} keywords at a time.` };
  }
  const add = cleanTags(input.add ?? []);
  const remove = cleanTags(input.remove ?? []);
  if (!add.length && !remove.length) return { ok: false, error: "Name a group to add or remove." };
  const known = await knownKeywords(env, ownerEmail, siteDomain, keywords);
  const picked = keywords.filter((keyword) => known.has(keyword));
  if (!picked.length) return { ok: false, error: "None of those keywords are tracked for this site." };
  const deletes = picked.flatMap((keyword) =>
    remove.map((tag) =>
      env.WAITLIST_DB.prepare(
        `DELETE FROM serp_keyword_tags WHERE owner_email = ? AND site_domain = ? AND keyword = ? AND tag = ?`
      ).bind(ownerEmail, siteDomain, keyword, tag)
    )
  );
  for (let start = 0; start < deletes.length; start += 400) {
    await env.WAITLIST_DB.batch(deletes.slice(start, start + 400));
  }
  const added = await addKeywordTags(
    env,
    ownerEmail,
    siteDomain,
    picked.map((keyword) => ({ keyword, tags: add })),
    now
  );
  return { ok: true, keywords: picked.length, skipped: keywords.length - picked.length, added, removed: remove };
}

export async function saveTags(env, ownerEmail, siteDomain, input, now = new Date().toISOString()) {
  if (Array.isArray(input?.keywords)) return saveBulkTags(env, ownerEmail, siteDomain, input, now);
  const keyword = cleanText(input?.keyword, 200);
  if (!keyword) return { ok: false, error: "Name the keyword to group." };
  const tags = cleanTags(input?.tags);
  const known = await env.WAITLIST_DB.prepare(
    `SELECT 1 AS hit FROM serp_snapshots WHERE owner_email = ? AND site_domain = ? AND keyword = ? LIMIT 1`
  )
    .bind(ownerEmail, siteDomain, keyword)
    .first();
  if (!known) return { ok: false, error: "That keyword is not tracked for this site." };
  await env.WAITLIST_DB.batch([
    env.WAITLIST_DB.prepare(
      `DELETE FROM serp_keyword_tags WHERE owner_email = ? AND site_domain = ? AND keyword = ?`
    ).bind(ownerEmail, siteDomain, keyword),
    ...tags.map((tag) =>
      env.WAITLIST_DB.prepare(
        `INSERT OR IGNORE INTO serp_keyword_tags (owner_email, site_domain, keyword, tag, created_at) VALUES (?, ?, ?, ?, ?)`
      ).bind(ownerEmail, siteDomain, keyword, tag, now)
    )
  ]);
  return { ok: true, keyword, tags };
}

export async function readTagRules(env, ownerEmail, siteDomain) {
  if (!env?.WAITLIST_DB || !ownerEmail || !siteDomain) return [];
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT id, tag, match_type, value, created_at FROM rank_tag_rules WHERE owner_email = ? AND site_domain = ?
      ORDER BY tag, id LIMIT ${TAG_RULES_MAX}`
  )
    .bind(ownerEmail, siteDomain)
    .all()
    .catch((error) => {
      console.error("Keyword group rules could not be read", error);
      return { results: [] };
    });
  return (rows.results || []).map((row) => ({
    id: Number(row.id),
    tag: row.tag,
    match: row.match_type,
    value: row.value,
    createdAt: row.created_at
  }));
}

export async function saveTagRule(env, ownerEmail, siteDomain, input, now = new Date().toISOString()) {
  if (input?.deleteRule !== undefined) {
    const id = Math.round(Number(input.deleteRule));
    if (!Number.isFinite(id) || id < 1) return { ok: false, error: "Name the rule to delete by its id." };
    await env.WAITLIST_DB.prepare(`DELETE FROM rank_tag_rules WHERE id = ? AND owner_email = ? AND site_domain = ?`)
      .bind(id, ownerEmail, siteDomain)
      .run();
    return { ok: true, deleted: id };
  }
  const checked = cleanTagRule(input?.addRule);
  if (!checked.ok) return checked;
  const rules = await readTagRules(env, ownerEmail, siteDomain);
  const { tag, match, value } = checked.rule;
  if (rules.some((rule) => rule.tag === tag && rule.match === match && rule.value === value)) {
    return { ok: true, rule: checked.rule };
  }
  if (rules.length >= TAG_RULES_MAX) return { ok: false, error: `A site can have up to ${TAG_RULES_MAX} rules.` };
  await env.WAITLIST_DB.prepare(
    `INSERT INTO rank_tag_rules (owner_email, site_domain, tag, match_type, value, created_at) VALUES (?, ?, ?, ?, ?, ?)`
  )
    .bind(ownerEmail, siteDomain, tag, match, value, now)
    .run();
  return { ok: true, rule: checked.rule };
}

export function tagRulesWithCounts(rules, latest, volumes) {
  return rules.map((rule) => ({ ...rule, keywords: tagRuleRows(latest, [rule], volumes).length }));
}

async function turbulenceDays(env, market, now) {
  const since = new Date(now - TURBULENCE_DAYS * DAY_MS).toISOString().slice(0, 10);
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT day, score, keywords FROM serp_turbulence WHERE market = ? AND day >= ? AND keywords >= ? ORDER BY day`
  )
    .bind(market, since, TURBULENCE_MIN_KEYWORDS)
    .all()
    .catch(() => ({ results: [] }));
  return (rows.results || []).map((row) => ({
    day: row.day,
    score: Number(row.score),
    keywords: Number(row.keywords)
  }));
}

function siteTurbulence(history) {
  const byKeyword = new Map();
  for (const row of history) {
    if (!byKeyword.has(row.keyword)) byKeyword.set(row.keyword, []);
    const list = byKeyword.get(row.keyword);
    if (list.length < 2 && !list.some((item) => item.checkedAt === row.checkedAt)) list.push(row);
  }
  const pairs = [...byKeyword.values()]
    .filter((list) => list.length === 2)
    .map(([after, before]) => [before.results, after.results]);
  return dailyTurbulence(pairs);
}

export async function serpInsightsFor(env, ownerEmail, report, now = Date.now()) {
  const tracking = report?.rankTracking?.status === "ready" ? report.rankTracking : null;
  const site = registrableDomain(report?.url || tracking?.domain || "");
  if (!site || !tracking) return { site: "" };
  const market = tracking.market || "";
  const [history, tagRows, alertSettings, marketDays, tagRuleList] = await Promise.all([
    readSerpSnapshots(env, ownerEmail, site, { now, market }),
    readTags(env, ownerEmail, site),
    alertRules(env, ownerEmail, site),
    turbulenceDays(env, market, now),
    readTagRules(env, ownerEmail, site)
  ]);
  const since = new Date(now - LATEST_DAYS * DAY_MS).toISOString();
  const latest = latestByKeyword(history.filter((row) => row.checkedAt >= since));
  const volumes = report.keywordVolumes?.keywords || [];
  const competitors = tracking.competitors || [];
  const tags = new Map();
  for (const row of tagRows) {
    if (!tags.has(row.keyword)) tags.set(row.keyword, []);
    tags.get(row.keyword).push(row.tag);
  }
  const autoTags = new Map();
  for (const row of tagRuleRows(latest, tagRuleList, volumes)) {
    if (!autoTags.has(row.keyword)) autoTags.set(row.keyword, []);
    if (!autoTags.get(row.keyword).includes(row.tag)) autoTags.get(row.keyword).push(row.tag);
  }
  const page = report.serpInsights || {};
  return {
    site,
    market,
    keywords: latest.length,
    checks: new Set(history.map((row) => row.checkedAt.slice(0, 10))).size,
    features: featureSummary(latest, site),
    shareOfVoice: {
      ...shareOfVoice(latest, { domain: site, competitors, volumes }),
      trend: shareTrend(history, { domain: site, volumes })
    },
    competitors: discoveredCompetitors(latest, { domain: site, competitors, volumes }),
    groups: keywordGroups(latest, tagRows, { domain: site, volumes, rules: tagRuleList }),
    tagHistory: tagHistory(history, tagRows, { domain: site, volumes, rules: tagRuleList }),
    tags: latest.map((row) => ({
      keyword: row.keyword,
      position: row.position,
      tags: tags.get(row.keyword) || [],
      autoTags: autoTags.get(row.keyword) || []
    })),
    tagRules: tagRulesWithCounts(tagRuleList, latest, volumes),
    clusters: topicClusters(latest, { volumes }),
    drops: {
      threshold: alertSettings.dropBy,
      rows: tracking.drops?.rows || [],
      moves: tracking.drops?.moves || null,
      checkedAt: tracking.checkedAt
    },
    alerts: {
      dropBy: alertSettings.dropBy,
      notifyGains: alertSettings.gains,
      bands: alertSettings.bands,
      notifyPageChanges: alertSettings.pages
    },
    switches: pageSwitches(history),
    positionCheck: positionChecks(tracking.keywords),
    pageTypes: serpPageTypes(tracking.keywords || []),
    questions: page.questions || [],
    wrongPages: page.wrongPages || [],
    turbulence: { market: marketDays, site: siteTurbulence(history) }
  };
}

export async function recordSerpTurbulence(env, now = Date.now()) {
  if (!env?.WAITLIST_DB) return null;
  const start = new Date(now - DAY_MS).toISOString().slice(0, 10);
  const done = await env.WAITLIST_DB.prepare(`SELECT 1 AS hit FROM serp_turbulence WHERE day = ? LIMIT 1`)
    .bind(start)
    .first();
  if (done) return null;
  const end = new Date(Date.parse(`${start}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT keyword, market, MIN(checked_at) AS checked_at, results_json FROM serp_snapshots
      WHERE checked_at >= ? AND checked_at < ? GROUP BY keyword, market LIMIT ?`
  )
    .bind(start, end, TURBULENCE_KEYWORDS)
    .all();
  const today = rows.results || [];
  const windowStart = new Date(Date.parse(`${start}T00:00:00Z`) - TURBULENCE_DAYS * DAY_MS).toISOString();
  const previous = [];
  for (let index = 0; index < today.length; index += 50) {
    const chunk = today.slice(index, index + 50);
    const answers = await env.WAITLIST_DB.batch(
      chunk.map((row) =>
        env.WAITLIST_DB.prepare(
          `SELECT results_json FROM serp_snapshots WHERE keyword = ? AND market = ? AND checked_at < ? AND checked_at >= ?
            ORDER BY checked_at DESC LIMIT 1`
        ).bind(row.keyword, row.market, start, windowStart)
      )
    );
    answers.forEach((answer) => previous.push(answer?.results?.[0]?.results_json ?? null));
  }
  const byMarket = new Map();
  today.forEach((row, index) => {
    if (!previous[index]) return;
    const pair = [toResults(previous[index]), toResults(row.results_json)];
    for (const market of [row.market, "ALL"]) {
      if (!byMarket.has(market)) byMarket.set(market, []);
      byMarket.get(market).push(pair);
    }
  });
  if (!byMarket.size) byMarket.set("ALL", []);
  const createdAt = new Date(now).toISOString();
  const scores = [...byMarket.entries()].map(([market, pairs]) => ({
    market,
    ...(dailyTurbulence(pairs) || { score: null, keywords: 0 })
  }));
  await env.WAITLIST_DB.batch(
    scores.map((row) =>
      env.WAITLIST_DB.prepare(
        `INSERT OR IGNORE INTO serp_turbulence (day, market, score, keywords, created_at) VALUES (?, ?, ?, ?, ?)`
      ).bind(start, row.market, row.score, row.keywords, createdAt)
    )
  );
  return { day: start, scores };
}

function toResults(json) {
  return parseJson(json, []).map(([position, url]) => ({ position: Number(position), url: String(url) }));
}
