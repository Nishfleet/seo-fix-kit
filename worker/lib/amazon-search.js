import {
  AMAZON_SEARCH_COST_USD,
  AMAZON_SEARCH_KEYWORD_LIMITS,
  AMAZON_SEARCH_MARKETS,
  AMAZON_SEARCH_WEEK_MS,
  amazonMarket,
  amazonRankChange,
  amazonSearchSummary,
  cleanBrands,
  matchAmazonSearch
} from "../../shared/amazon-search.js";
import { storeProducts } from "../../shared/store-markup.js";
import { amazonSearchResults, researchOn } from "./paid-research.js";
import { readReport } from "./report-store.js";
import { paidPlanKey } from "./spend-budget.js";
import { parseJson } from "./text.js";

const SITES_PER_TICK = 3;
const HISTORY_POINTS = 12;

/** @typedef {import("./paid-research.js").ResearchWho} ResearchWho */
/** @typedef {import("./paid-research.js").ResearchOptions} ResearchOptions */
/** @typedef {Parameters<typeof storeProducts>[0] | null} AmazonReport */
/** @typedef {{ owner_email: string, site: string, report_id: string | null, marketplace: string, keywords_json: string, asins_json: string, brands_json: string, weekly: number, due_at: string | null, checked_at: string | null, updated_at: string }} TrackingRow */
/** @typedef {{ keyword: string, checked_at: string, organic_rank: number | null, sponsored_rank: number | null, result_json: string }} CheckRow */
/** @typedef {{ marketplace: string, keywords: string[], asins: string[], brands: string[], weekly: boolean }} TrackingSettings */

/** @param {string} tier */
export const amazonKeywordLimit = (tier) =>
  /** @type {Record<string, number | undefined>} */ (AMAZON_SEARCH_KEYWORD_LIMITS)[tier] || 0;

/** @param {AmazonReport} report @param {TrackingRow | null | undefined} tracking */
export function storeTargets(report, tracking) {
  const products = report ? storeProducts(report) : [];
  return {
    asins: parseJson(tracking?.asins_json, []),
    brands: parseJson(tracking?.brands_json, []),
    titles: products.map((product) => product.name).filter(Boolean)
  };
}

/** @param {AmazonReport} report */
export function suggestedBrands(report) {
  const products = report ? storeProducts(report) : [];
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const product of products) {
    const brand = String(product.brand || "").trim();
    if (brand) counts.set(brand, (counts.get(brand) || 0) + 1);
  }
  return cleanBrands([...counts].sort((a, b) => b[1] - a[1]).map(([brand]) => brand));
}

/** @param {Env} env @param {string} ownerEmail @param {string} site @returns {Promise<TrackingRow | null>} */
export async function readTracking(env, ownerEmail, site) {
  return /** @type {Promise<TrackingRow | null>} */ (
    env.WAITLIST_DB.prepare(`SELECT * FROM amazon_search_tracking WHERE owner_email = ? AND site = ? LIMIT 1`)
      .bind(ownerEmail, site)
      .first()
  );
}

/** @param {Env} env @param {string} ownerEmail @param {string} site @param {string} reportId @param {TrackingSettings} settings @param {number} [now] */
export async function saveTracking(env, ownerEmail, site, reportId, settings, now = Date.now()) {
  const stamp = new Date(now).toISOString();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO amazon_search_tracking (owner_email, site, report_id, marketplace, keywords_json, asins_json,
      brands_json, weekly, due_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(owner_email, site) DO UPDATE SET report_id = excluded.report_id, marketplace = excluded.marketplace,
      keywords_json = excluded.keywords_json, asins_json = excluded.asins_json, brands_json = excluded.brands_json,
      weekly = excluded.weekly, due_at = COALESCE(amazon_search_tracking.due_at, excluded.due_at),
      updated_at = excluded.updated_at`
  )
    .bind(
      ownerEmail,
      site,
      reportId,
      settings.marketplace,
      JSON.stringify(settings.keywords),
      JSON.stringify(settings.asins),
      JSON.stringify(settings.brands),
      settings.weekly ? 1 : 0,
      new Date(now + AMAZON_SEARCH_WEEK_MS).toISOString(),
      stamp
    )
    .run();
  return readTracking(env, ownerEmail, site);
}

/** @param {Env} env @param {string} ownerEmail @param {string} site @param {string} marketplace @param {string} keyword @param {string} checkedAt
 * @param {{ organicRank: unknown, sponsoredRank: unknown, [key: string]: unknown }} result */
async function storeCheck(env, ownerEmail, site, marketplace, keyword, checkedAt, result) {
  const seen = /** @type {{ id: string } | null} */ (
    await env.WAITLIST_DB.prepare(
      `SELECT id FROM amazon_search_checks WHERE owner_email = ? AND site = ? AND keyword = ? AND marketplace = ? AND
      checked_at = ? LIMIT 1`
    )
      .bind(ownerEmail, site, keyword.toLowerCase(), marketplace, checkedAt)
      .first()
  );
  const values = [result.organicRank, result.sponsoredRank, JSON.stringify(result)];
  if (seen) {
    await env.WAITLIST_DB.prepare(
      `UPDATE amazon_search_checks SET organic_rank = ?, sponsored_rank = ?, result_json = ? WHERE id = ?`
    )
      .bind(...values, seen.id)
      .run();
    return;
  }
  await env.WAITLIST_DB.prepare(
    `INSERT INTO amazon_search_checks (id, owner_email, site, keyword, marketplace, checked_at, organic_rank,
      sponsored_rank, result_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(crypto.randomUUID(), ownerEmail, site, keyword.toLowerCase(), marketplace, checkedAt, ...values)
    .run();
}

/** @param {Env} env @param {ResearchWho} who @param {TrackingRow} tracking @param {AmazonReport} report @param {string[]} keywords @param {ResearchOptions} [options] */
export async function runAmazonChecks(env, who, tracking, report, keywords, options = {}) {
  const now = options.now ?? Date.now();
  const marketplace = amazonMarket(tracking.marketplace);
  const targets = storeTargets(report, tracking);
  const answers = await amazonSearchResults(env, who, { keywords, marketplace }, options);
  const errors = [];
  for (const answer of answers) {
    if (!answer.search) {
      errors.push({ keyword: answer.keyword, error: answer.error });
      continue;
    }
    const match = matchAmazonSearch(answer.search, targets);
    await storeCheck(env, tracking.owner_email, tracking.site, marketplace, answer.keyword, answer.search.checkedAt, {
      ...match,
      checkUrl: answer.search.checkUrl,
      domain:
        answer.search.domain ||
        /** @type {Record<string, { domain: string }>} amazonMarket only returns a listed market */ (
          AMAZON_SEARCH_MARKETS
        )[marketplace].domain
    });
  }
  await env.WAITLIST_DB.prepare(
    `UPDATE amazon_search_tracking SET checked_at = ?, due_at = ? WHERE owner_email = ? AND site = ?`
  )
    .bind(
      new Date(now).toISOString(),
      new Date(now + AMAZON_SEARCH_WEEK_MS).toISOString(),
      tracking.owner_email,
      tracking.site
    )
    .run();
  return errors;
}

/** @param {Env} env @param {{ ownerEmail: string, site: string, report: AmazonReport, tier: string, tracking: TrackingRow | null }} input */
export async function amazonSearchView(env, { ownerEmail, site, report, tier, tracking }) {
  const keywords = parseJson(tracking?.keywords_json, []);
  const marketplace = amazonMarket(tracking?.marketplace);
  const checks = keywords.length
    ? await env.WAITLIST_DB.prepare(
        `SELECT keyword, checked_at, organic_rank, sponsored_rank, result_json FROM amazon_search_checks WHERE
          owner_email = ? AND site = ? AND marketplace = ? ORDER BY checked_at DESC LIMIT 2000`
      )
        .bind(ownerEmail, site, marketplace)
        .all()
    : { results: [] };
  /** @type {Map<string, CheckRow[]>} */
  const byKeyword = new Map();
  for (const row of /** @type {CheckRow[]} */ (checks.results || [])) {
    const list = byKeyword.get(row.keyword) || [];
    if (list.length < HISTORY_POINTS) list.push(row);
    byKeyword.set(row.keyword, list);
  }
  const results = keywords.map((/** @type {string} */ keyword) => {
    const rows = byKeyword.get(keyword.toLowerCase()) || [];
    const latest = rows[0] ? { checkedAt: rows[0].checked_at, ...parseJson(rows[0].result_json, {}) } : null;
    const previous = rows[1] ? parseJson(rows[1].result_json, null) : null;
    return {
      keyword,
      latest,
      change: latest ? amazonRankChange(latest, previous) : null,
      history: rows
        .map((row) => ({ checkedAt: row.checked_at, organicRank: row.organic_rank, sponsoredRank: row.sponsored_rank }))
        .reverse()
    };
  });
  return {
    ok: true,
    site,
    available: researchOn(env),
    plan: tier || null,
    limits: { keywords: amazonKeywordLimit(tier), costPerKeywordUsd: AMAZON_SEARCH_COST_USD },
    marketplace,
    marketplaces: Object.keys(AMAZON_SEARCH_MARKETS),
    keywords,
    asins: parseJson(tracking?.asins_json, []),
    brands: parseJson(tracking?.brands_json, []),
    weekly: tracking ? Boolean(tracking.weekly) : true,
    checkedAt: tracking?.checked_at || null,
    dueAt: tracking?.weekly ? tracking.due_at || null : null,
    suggested: { brands: suggestedBrands(report), products: report ? storeProducts(report).length : 0 },
    summary: amazonSearchSummary(results),
    results
  };
}

/** @param {Env} env @param {ResearchOptions} [options] */
export async function runAmazonSearchTracking(env, { now = Date.now(), fetcher } = {}) {
  if (!env?.WAITLIST_DB || !researchOn(env)) return { checked: 0 };
  const stamp = new Date(now).toISOString();
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM amazon_search_tracking WHERE weekly = 1 AND keywords_json != '[]' AND due_at <= ? ORDER BY due_at
      ASC LIMIT ?`
  )
    .bind(stamp, SITES_PER_TICK)
    .all();
  let checked = 0;
  for (const tracking of /** @type {TrackingRow[]} */ (rows.results || [])) {
    const who = { ownerEmail: tracking.owner_email, accessMode: "", scope: { host: tracking.site } };
    const tier = await paidPlanKey(env, who.ownerEmail, "", who.scope).catch(() => "");
    if (!tier) {
      await env.WAITLIST_DB.prepare(`UPDATE amazon_search_tracking SET due_at = ? WHERE owner_email = ? AND site = ?`)
        .bind(new Date(now + 86_400_000).toISOString(), tracking.owner_email, tracking.site)
        .run();
      continue;
    }
    const report = await readReport(env, tracking.report_id, { ownerEmail: tracking.owner_email }).catch(() => null);
    const keywords = parseJson(tracking.keywords_json, []).slice(0, amazonKeywordLimit(tier));
    try {
      await runAmazonChecks(env, who, tracking, report, keywords, { now, fetcher });
      checked += 1;
    } catch (error) {
      console.error(
        "Amazon search check failed",
        tracking.site,
        /** @type {Error | null | undefined} */ (error)?.message || error
      );
      await env.WAITLIST_DB.prepare(`UPDATE amazon_search_tracking SET due_at = ? WHERE owner_email = ? AND site = ?`)
        .bind(new Date(now + 86_400_000).toISOString(), tracking.owner_email, tracking.site)
        .run();
    }
  }
  return { checked };
}
