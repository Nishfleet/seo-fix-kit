import { csvCell } from "./table-csv.js";
import { brandToken, isBrandQuery } from "./search-opportunities.js";
import { forCount } from "./for-count.js";

/** @typedef {{ id?: string, name?: string, channel?: string, bidding?: string, budget?: number, budgetId?: string, sharedBudget?: boolean, cost?: number, conversions?: number, value?: number, budgetLost?: number, rankLost?: number }} AdsCampaign */
/** @typedef {{ term?: string, status?: string, campaign?: string, campaignId?: string, adGroup?: string, cost?: number, clicks?: number, impressions?: number, conversions?: number, value?: number }} AdsSearchTerm */
/** @typedef {{ text?: string, adGroupId?: string, criterionId?: string, campaignId?: string, finalUrl?: string, matchType?: string, qualityScore?: number, creative?: string, landingPage?: string, expectedCtr?: string, campaign?: string, adGroup?: string, bidding?: string, cost?: number, clicks?: number, conversions?: number }} AdsKeyword */
/** @typedef {{ id?: string, type?: string, finalUrls?: string[], strength?: string, approval?: string, adGroup?: string, adGroupId?: string, campaign?: string }} AdsAd */
/** @typedef {{ name?: string, status?: string, category?: string, primary?: boolean, conversions?: number | null }} AdsConversionAction */
/** @typedef {{ account?: { currency?: string, [field: string]: unknown } | null, campaigns?: AdsCampaign[], searchTerms?: AdsSearchTerm[], keywords?: AdsKeyword[], ads?: AdsAd[], conversionActions?: AdsConversionAction[] }} AdsAccountData */
/** @typedef {ReturnType<typeof wastedSearchTerms>[number]} WastedTerm */
/** @typedef {ReturnType<typeof negativeSuggestions>[number]} NegativeKeyword */
/** @typedef {ReturnType<typeof accountTotals>} AdsTotals */
/** @typedef {ReturnType<typeof proposedChanges>[number] | ReturnType<typeof pauseKeywordChanges>[number] | ReturnType<typeof budgetMoveChanges>[number]} AdsChange */
/** @typedef {ReturnType<typeof auditGoogleAdsAccount>} AdsAccountAudit */

const STOP_WORDS = new Set(
  "a an and are as at be by for from how i in is it my near of on or the to what with you your me us vs".split(" ")
);
/** @type {Set<string | undefined>} */
const MANUAL_BIDDING = new Set(["MANUAL_CPC", "MANUAL_CPM", "MANUAL_CPV", "ENHANCED_CPC"]);
/** @type {Set<string | undefined>} */
const WEAK_STRENGTH = new Set(["POOR", "AVERAGE"]);
/** @type {Set<string | undefined>} */
const LIMITED_APPROVAL = new Set(["DISAPPROVED", "APPROVED_LIMITED", "AREA_OF_INTEREST_ONLY"]);
const COMPONENT_LABELS = {
  expectedCtr: "expected click-through rate",
  creative: "ad relevance",
  landingPage: "landing page experience"
};
const TOP = 50;

export const ADS_ACCOUNT_TITLES = Object.freeze({
  noConversions: "Google Ads has no conversion tracking",
  silentConversions: "A Google Ads conversion action recorded nothing in 30 days",
  wasted: "Ad spend on searches that never convert",
  overlap: "You pay for searches you already rank top 3 for",
  lowQuality: "Keywords with a low Quality Score",
  budgetLimited: "Converting campaigns are limited by budget",
  rankLimited: "Campaigns lose most impressions to ad rank",
  broadManual: "Broad match keywords on manual bidding",
  weakAds: "Responsive search ads with poor or average ad strength",
  disapproved: "Ads disapproved or limited by policy"
});

/** @param {unknown} value */
const money = (value) => Math.round((Number(value) || 0) * 100) / 100;
/** @param {unknown} value */
const num = (value) => Number(value) || 0;
/** @param {unknown} value */
const words = (value) =>
  String(value || "")
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) || [];
/** @param {string[]} items @param {number} [count] */
const listed = (items, count = 3) =>
  items.slice(0, count).join(", ") + (items.length > count ? ` and ${items.length - count} more` : "");

/** @param {unknown} micros */
export function microsToMoney(micros) {
  return money(num(micros) / 1e6);
}

/** @param {AdsCampaign[]} [campaigns] */
export function accountTotals(campaigns = []) {
  const cost = money(campaigns.reduce((sum, row) => sum + num(row.cost), 0));
  const conversions = Math.round(campaigns.reduce((sum, row) => sum + num(row.conversions), 0) * 100) / 100;
  const value = money(campaigns.reduce((sum, row) => sum + num(row.value), 0));
  return { cost, conversions, value, cpa: conversions > 0 ? money(cost / conversions) : null };
}

/** @param {AdsSearchTerm[]} [searchTerms] @param {{ cpa?: number | null }} [options] */
export function wastedSearchTerms(searchTerms = [], { cpa = null } = {}) {
  const floor = cpa ? cpa : 0;
  /** @type {Map<string, { term: string, cost: number, clicks: number, conversions: number, excluded: boolean, campaigns: Set<string> }>} */
  const byTerm = new Map();
  for (const row of searchTerms) {
    const key = String(row.term || "")
      .trim()
      .toLowerCase();
    if (!key) continue;
    const entry = byTerm.get(key) || {
      term: key,
      cost: 0,
      clicks: 0,
      conversions: 0,
      excluded: false,
      campaigns: new Set()
    };
    entry.cost += num(row.cost);
    entry.clicks += num(row.clicks);
    entry.conversions += num(row.conversions);
    if (/EXCLUDED/.test(String(row.status || ""))) entry.excluded = true;
    if (row.campaign) entry.campaigns.add(row.campaign);
    byTerm.set(key, entry);
  }
  return [...byTerm.values()]
    .filter((row) => money(row.cost) > 0 && row.conversions === 0 && !row.excluded)
    .filter((row) => row.clicks >= 3 || (floor > 0 && row.cost >= floor))
    .map(({ campaigns, ...row }) => ({
      ...row,
      cost: money(row.cost),
      campaign: [...campaigns].sort()[0] || "",
      campaigns: [...campaigns].sort()
    }))
    .sort((a, b) => b.cost - a.cost || a.term.localeCompare(b.term));
}

/** @param {{ searchTerms?: AdsSearchTerm[], keywords?: AdsKeyword[], wasted?: WastedTerm[], brand?: string }} [input] */
export function negativeSuggestions({ searchTerms = [], keywords = [], wasted = [], brand = "" } = {}) {
  /** @type {Set<string>} */
  const protectedWords = new Set();
  for (const row of searchTerms)
    if (num(row.conversions) > 0) for (const word of words(row.term)) protectedWords.add(word);
  for (const row of keywords) for (const word of words(row.text)) protectedWords.add(word);
  /** @type {Map<string, { keyword: string, cost: number, terms: number, campaigns: Set<string> }>} */
  const byWord = new Map();
  for (const row of wasted) {
    for (const word of new Set(words(row.term))) {
      if (STOP_WORDS.has(word) || protectedWords.has(word) || word.length < 3 || (brand && word.includes(brand)))
        continue;
      const entry = byWord.get(word) || { keyword: word, cost: 0, terms: 0, campaigns: new Set() };
      entry.cost += num(row.cost);
      entry.terms += 1;
      for (const campaign of row.campaigns || [row.campaign].filter(Boolean)) entry.campaigns.add(campaign);
      byWord.set(word, entry);
    }
  }
  const phrase = [...byWord.values()]
    .filter((entry) => entry.terms >= 2)
    .sort((a, b) => b.cost - a.cost || a.keyword.localeCompare(b.keyword))
    .slice(0, TOP)
    .map((entry) => ({
      keyword: entry.keyword,
      matchType: "PHRASE",
      cost: money(entry.cost),
      terms: entry.terms,
      campaigns: [...entry.campaigns].sort()
    }));
  /** @param {string} term */
  const covered = (term) => words(term).some((word) => phrase.some((item) => item.keyword === word));
  const exact = wasted
    .filter((row) => !covered(row.term) && !isBrandQuery(row.term, brand))
    .slice(0, TOP)
    .map((row) => ({
      keyword: String(row.term).toLowerCase(),
      matchType: "EXACT",
      cost: money(row.cost),
      terms: 1,
      campaigns: row.campaigns || (row.campaign ? [row.campaign] : [])
    }));
  return [...phrase, ...exact];
}

/** @param {NegativeKeyword[]} [negatives] */
export function negativesCsv(negatives = []) {
  const rows = [["Campaign", "Keyword", "Criterion Type"]];
  for (const item of negatives) {
    const type = item.matchType === "EXACT" ? "Negative Exact" : "Negative Phrase";
    for (const campaign of item.campaigns.length ? item.campaigns : [""]) rows.push([campaign, item.keyword, type]);
  }
  return `${rows.map((row) => row.map(csvCell).join(",")).join("\n")}\n`;
}

/** @param {{ searchTerms?: AdsSearchTerm[], keywordRows?: { query?: string, position?: unknown, clicks?: unknown }[] | null, brand?: string }} [input] */
export function seoOverlap({ searchTerms = [], keywordRows = [], brand = "" } = {}) {
  /** @type {Map<string, { position: number, clicks: number }>} */
  const organic = new Map();
  for (const row of keywordRows || []) {
    const query = String(row?.query || "")
      .trim()
      .toLowerCase();
    const position = num(row.position);
    if (!query || !position) continue;
    const best = organic.get(query);
    if (!best || position < best.position) organic.set(query, { position, clicks: num(row.clicks) });
  }
  /** @type {Map<string, { term: string, cost: number, clicks: number, conversions: number }>} */
  const paid = new Map();
  for (const row of searchTerms) {
    const term = String(row.term || "")
      .trim()
      .toLowerCase();
    if (!term || isBrandQuery(term, brand)) continue;
    const entry = paid.get(term) || { term, cost: 0, clicks: 0, conversions: 0 };
    entry.cost += num(row.cost);
    entry.clicks += num(row.clicks);
    entry.conversions += num(row.conversions);
    paid.set(term, entry);
  }
  return [...paid.values()]
    .filter((entry) => entry.cost > 0 && Number(organic.get(entry.term)?.position) <= 3)
    .map((entry) => ({
      ...entry,
      cost: money(entry.cost),
      organicPosition: organic.get(entry.term)?.position,
      organicClicks: organic.get(entry.term)?.clicks
    }))
    .sort((a, b) => b.cost - a.cost || a.term.localeCompare(b.term));
}

/** @param {keyof typeof ADS_ACCOUNT_TITLES} key @param {string} severity @param {string} evidence @param {string} fix @param {Record<string, unknown>} [extra] */
function problem(key, severity, evidence, fix, extra = {}) {
  return { key, title: ADS_ACCOUNT_TITLES[key], severity, evidence, fix, ...extra };
}

/** @param {unknown} value */
const digitsOnly = (value) => /^\d+$/.test(String(value || ""));
/** @template T @param {T[]} rows @param {(row: T) => string} key @returns {T[]} */
const firstBy = (rows, key) => {
  /** @type {Set<string>} */
  const seen = new Set();
  return rows.filter((row) => {
    const id = key(row);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
};

/** @param {NegativeKeyword[]} [negatives] @param {AdsSearchTerm[]} [searchTerms] */
export function proposedChanges(negatives = [], searchTerms = []) {
  /** @type {Map<string, string>} */
  const ids = new Map();
  for (const row of searchTerms) if (row.campaign && row.campaignId) ids.set(row.campaign, String(row.campaignId));
  return negatives
    .map((item) => ({
      id: `negative:${item.matchType.toLowerCase()}:${item.keyword}`,
      type: /** @type {const} */ ("add_negative_keyword"),
      keyword: item.keyword,
      matchType: item.matchType,
      cost: item.cost,
      campaigns: item.campaigns
        .filter((name) => /^\d+$/.test(ids.get(name) || ""))
        .map((name) => ({ id: ids.get(name), name }))
    }))
    .filter((change) => change.campaigns.length);
}

/** @param {AdsKeyword[]} [keywords] @param {AdsTotals} [totals] */
export function pauseKeywordChanges(keywords = [], totals = accountTotals()) {
  if (!(totals.conversions > 0)) return [];
  const floor = Math.max(totals.cpa || 0, 0);
  return firstBy(keywords, (row) => `${row.adGroupId}:${row.criterionId}`)
    .filter(
      (row) =>
        num(row.conversions) === 0 &&
        num(row.clicks) >= 10 &&
        money(row.cost) >= floor &&
        digitsOnly(row.adGroupId) &&
        digitsOnly(row.criterionId)
    )
    .sort((a, b) => num(b.cost) - num(a.cost) || String(a.text).localeCompare(String(b.text)))
    .slice(0, TOP)
    .map((row) => ({
      id: `pause:${row.adGroupId}:${row.criterionId}`,
      type: /** @type {const} */ ("pause_keyword"),
      keyword: row.text,
      matchType: row.matchType,
      cost: money(row.cost),
      clicks: num(row.clicks),
      adGroup: { id: String(row.adGroupId), name: row.adGroup || "" },
      criterionId: String(row.criterionId),
      campaigns: [{ id: String(row.campaignId || ""), name: row.campaign || "" }]
    }));
}

/** @param {AdsCampaign[]} [campaigns] @param {{ wastedCost?: number, totals?: AdsTotals, days?: number }} [options] */
export function budgetMoveChanges(campaigns = [], { wastedCost = 0, totals = accountTotals(), days = 30 } = {}) {
  const freedPerDay = money(wastedCost / days);
  if (!(freedPerDay > 0) || !(totals.conversions > 0)) return [];
  const candidates = firstBy(campaigns, (row) => String(row.id))
    .filter(
      (row) =>
        num(row.budgetLost) >= 0.1 &&
        num(row.conversions) > 0 &&
        num(row.budget) > 0 &&
        !row.sharedBudget &&
        digitsOnly(row.id) &&
        (!totals.cpa || num(row.cost) / num(row.conversions) <= totals.cpa * 1.2)
    )
    .sort((a, b) => num(a.cost) / num(a.conversions) - num(b.cost) / num(b.conversions));
  /** @type {{ id: string, type: "raise_budget", campaignId: string, budgetId: string, from: number, to: number, budgetLost: number, cpa: number, campaigns: { id: string, name: string | undefined }[] }[]} */
  const changes = [];
  let left = freedPerDay;
  for (const row of candidates) {
    const lostShare = Math.min(num(row.budgetLost), 0.9);
    const wanted = money(num(row.budget) * Math.min(lostShare / (1 - lostShare), 0.5));
    const add = money(Math.min(wanted, left));
    if (add < 1) continue;
    const to = money(num(row.budget) + add);
    changes.push({
      id: `budget:${row.id}:${to.toFixed(2)}`,
      type: "raise_budget",
      campaignId: String(row.id),
      budgetId: String(row.budgetId || ""),
      from: money(row.budget),
      to,
      budgetLost: num(row.budgetLost),
      cpa: money(num(row.cost) / num(row.conversions)),
      campaigns: [{ id: String(row.id), name: row.name }]
    });
    left = money(left - add);
    if (left < 1) break;
  }
  return changes;
}

/** @param {AdsChange} change @param {string} [currency] */
export function changeLabel(change, currency = "USD") {
  /** @param {number} value */
  const amount = (value) => `${money(value).toFixed(2)} ${currency}`;
  const names = (change.campaigns || []).map((campaign) => campaign.name).join(", ");
  if (change.type === "pause_keyword")
    return `Pause keyword ${change.matchType === "EXACT" ? `[${change.keyword}]` : `"${change.keyword}"`} in ${change.adGroup?.name || names}: ${amount(change.cost)} and ${change.clicks} ${forCount(change.clicks, "click", "clicks")} with no conversions.`;
  if (change.type === "raise_budget")
    return `Raise ${names}'s daily budget from ${amount(change.from)} to ${amount(change.to)}: it converts at ${amount(change.cpa)} and loses ${Math.round(change.budgetLost * 100)}% of impressions to budget. Paid for by the wasted spend the negatives stop.`;
  return `Add negative ${change.matchType === "EXACT" ? `[${change.keyword}]` : `"${change.keyword}"`} to ${names}${change.cost > 0 ? ` (${amount(change.cost)} spent, no conversions)` : ""}.`;
}

/** @param {AdsKeyword[]} [keywords] @param {AdsAd[]} [ads] */
export function adGroupsOf(keywords = [], ads = []) {
  /** @type {Map<string, { id: string, name: string, campaign: string, campaignId: string, cost: number, keywords: string[], finalUrls: Set<string> }>} */
  const groups = new Map();
  for (const row of keywords) {
    if (!digitsOnly(row.adGroupId)) continue;
    const group = groups.get(String(row.adGroupId)) || {
      id: String(row.adGroupId),
      name: row.adGroup || "",
      campaign: row.campaign || "",
      campaignId: String(row.campaignId || ""),
      cost: 0,
      keywords: [],
      finalUrls: new Set()
    };
    group.cost += num(row.cost);
    if (row.text && group.keywords.length < 10) group.keywords.push(String(row.text).toLowerCase());
    if (row.finalUrl) group.finalUrls.add(row.finalUrl);
    groups.set(group.id, group);
  }
  for (const ad of ads) {
    const group = groups.get(String(ad.adGroupId || ""));
    if (group) for (const url of ad.finalUrls || []) group.finalUrls.add(url);
  }
  return [...groups.values()]
    .sort((a, b) => b.cost - a.cost || a.name.localeCompare(b.name))
    .slice(0, TOP)
    .map(({ finalUrls, cost, ...group }) => ({ ...group, cost: money(cost), finalUrls: [...finalUrls].slice(0, 3) }));
}

/** @type {[RegExp, string][]} */
const MICROSOFT_WORDING = [
  [/Google Tag Assistant/g, "UET Tag Helper"],
  [/import GA4 key events/g, "import Google Analytics goals"],
  [/Policy manager in Google Ads/g, "the Microsoft Advertising Editorial tab"],
  [/Google Ads/g, "Microsoft Advertising"]
];

/** @param {ReturnType<typeof problem>} item @param {string} platform */
function forPlatform(item, platform) {
  if (platform !== "microsoft") return item;
  /** @param {unknown} text */
  const swap = (text) => MICROSOFT_WORDING.reduce((out, [from, to]) => out.replace(from, to), String(text));
  return { ...item, title: swap(item.title), evidence: swap(item.evidence), fix: swap(item.fix) };
}

/** @param {AdsAccountData} [data] @param {{ host?: string, keywordRows?: { query?: string, position?: unknown, clicks?: unknown }[] | null, platform?: string }} [options] */
export function auditGoogleAdsAccount(data = {}, { host = "", keywordRows = [], platform = "google" } = {}) {
  const campaigns = data.campaigns || [];
  const searchTerms = data.searchTerms || [];
  const keywords = data.keywords || [];
  const ads = data.ads || [];
  const actions = data.conversionActions || [];
  const currency = data.account?.currency || "USD";
  const brand = brandToken(host);
  const totals = accountTotals(campaigns);
  const wasted = wastedSearchTerms(searchTerms, { cpa: totals.cpa });
  const wastedCost = money(wasted.reduce((sum, row) => sum + num(row.cost), 0));
  const negatives = negativeSuggestions({ searchTerms, keywords, wasted, brand });
  const overlap = seoOverlap({ searchTerms, keywordRows, brand });
  /** @param {number} value */
  const fmt = (value) => `${money(value).toFixed(2)} ${currency}`;
  const problems = [];

  const enabledActions = actions.filter((action) => action.status === "ENABLED");
  if (!Array.isArray(data.conversionActions)) {
    if (totals.cost > 0 && totals.conversions === 0)
      problems.push(
        problem(
          "noConversions",
          "critical",
          `The account spent ${fmt(totals.cost)} in 30 days and recorded no conversions.`,
          "Create a conversion goal for each sale, lead or sign-up on the UET tag (or import Google Analytics goals), check it with UET Tag Helper, so bidding can learn what works."
        )
      );
  } else if (totals.cost > 0 && !enabledActions.length) {
    problems.push(
      problem(
        "noConversions",
        "critical",
        `The account spent ${fmt(totals.cost)} in 30 days and has no enabled conversion action.`,
        "Create a conversion action for each sale, lead or sign-up and install it on the thank-you page (or import GA4 key events), so bidding can learn what works."
      )
    );
  } else if (totals.cost > 0) {
    const silent = enabledActions.filter((action) => action.primary && action.conversions === 0);
    if (silent.length)
      problems.push(
        problem(
          "silentConversions",
          "warning",
          `${listed(silent.map((action) => `"${action.name}"`))} ${silent.length === 1 ? "is" : "are"} primary and recorded no conversions in 30 days while the account spent ${fmt(totals.cost)}.`,
          "Test each conversion with Google Tag Assistant; fix or demote actions that no longer fire, so bidding doesn't optimize toward nothing.",
          { items: silent.map((action) => action.name) }
        )
      );
  }

  if (wasted.length)
    problems.push(
      problem(
        "wasted",
        wastedCost >= totals.cost * 0.1 ? "critical" : "warning",
        `${wasted.length} search ${forCount(wasted.length, "term", "terms")} cost ${fmt(wastedCost)} with no conversions (${totals.cost ? Math.round((wastedCost / totals.cost) * 100) : 0}% of spend). Biggest: "${wasted[0].term}" at ${fmt(wasted[0].cost)}.`,
        `Add the ${negatives.length} negative ${forCount(negatives.length, "keyword", "keywords")} below (phrase match for words that keep wasting money, exact match for single searches).`,
        { cost: wastedCost, items: wasted.slice(0, TOP).map((row) => row.term) }
      )
    );

  if (overlap.length) {
    const cost = money(overlap.reduce((sum, row) => sum + row.cost, 0));
    problems.push(
      problem(
        "overlap",
        "notice",
        `${overlap.length} non-brand ${forCount(overlap.length, "search", "searches")} you rank top 3 for organically cost ${fmt(cost)} in ads, led by "${overlap[0].term}" (organic position ${overlap[0].organicPosition}, ${fmt(overlap[0].cost)}).`,
        "Pause or lower bids on these for two weeks and compare total clicks and conversions; keep the ad only where it adds sales.",
        { cost, items: overlap.slice(0, TOP).map((row) => row.term) }
      )
    );
  }

  const lowQuality = keywords
    .filter((row) => num(row.qualityScore) > 0 && num(row.qualityScore) <= 4 && num(row.cost) > 0)
    .sort((a, b) => num(b.cost) - num(a.cost));
  if (lowQuality.length) {
    const weakest = Object.entries(COMPONENT_LABELS)
      .map(
        ([key, label]) =>
          /** @type {[string, number]} */ ([
            label,
            lowQuality.filter(
              (row) =>
                row[
                  /** @type {keyof typeof COMPONENT_LABELS} Object.entries lists the keys of COMPONENT_LABELS */ (key)
                ] === "BELOW_AVERAGE"
            ).length
          ])
      )
      .sort((a, b) => b[1] - a[1]);
    const cost = money(lowQuality.reduce((sum, row) => sum + num(row.cost), 0));
    problems.push(
      problem(
        "lowQuality",
        "warning",
        `${lowQuality.length} ${forCount(lowQuality.length, "keyword", "keywords")} with a Quality Score of 4 or less cost ${fmt(cost)}. Most often below average: ${weakest[0][0]} (${weakest[0][1]} ${forCount(weakest[0][1], "keyword", "keywords")}). Lowest: "${lowQuality[0].text}" scores ${lowQuality[0].qualityScore}.`,
        weakest[0][0] === "landing page experience"
          ? "Send these keywords to a page that answers the search, loads fast on mobile and has one clear call to action; the site checks above list what to fix."
          : "Split these keywords into tighter ad groups and write ads that repeat the search in the headline.",
        { cost, items: lowQuality.slice(0, TOP).map((row) => `${row.text} (${row.qualityScore})`) }
      )
    );
  }

  const budgetLimited = campaigns.filter((row) => num(row.budgetLost) >= 0.1 && num(row.conversions) > 0);
  if (budgetLimited.length)
    problems.push(
      problem(
        "budgetLimited",
        "warning",
        `${listed(budgetLimited.map((row) => `"${row.name}" (${Math.round(num(row.budgetLost) * 100)}% of impressions lost to budget)`))}.`,
        "Move budget from the wasted searches above into these campaigns, or raise their daily budget while cost per conversion holds.",
        { items: budgetLimited.map((row) => row.name) }
      )
    );

  const rankLimited = campaigns.filter((row) => num(row.rankLost) >= 0.4 && num(row.cost) > 0);
  if (rankLimited.length)
    problems.push(
      problem(
        "rankLimited",
        "notice",
        `${listed(rankLimited.map((row) => `"${row.name}" (${Math.round(num(row.rankLost) * 100)}% lost to rank)`))}.`,
        "Raise Quality Score first (tighter ad groups, matching landing pages), then bids, before adding budget.",
        { items: rankLimited.map((row) => row.name) }
      )
    );

  const broadManual = keywords.filter((row) => row.matchType === "BROAD" && MANUAL_BIDDING.has(row.bidding));
  if (broadManual.length) {
    const cost = money(broadManual.reduce((sum, row) => sum + num(row.cost), 0));
    problems.push(
      problem(
        "broadManual",
        "warning",
        `${broadManual.length} broad match ${forCount(broadManual.length, "keyword runs", "keywords run")} on manual bidding and cost ${fmt(cost)}, led by "${broadManual[0].text}".`,
        "Use phrase or exact match with manual bids, or move broad match to Maximize conversions or Target CPA once conversion tracking works.",
        { cost, items: broadManual.slice(0, TOP).map((row) => row.text) }
      )
    );
  }

  const responsive = ads.filter((ad) => ad.type === "RESPONSIVE_SEARCH_AD");
  const weakAds = responsive.filter((ad) => WEAK_STRENGTH.has(ad.strength));
  if (weakAds.length)
    problems.push(
      problem(
        "weakAds",
        "notice",
        `${weakAds.length} of ${responsive.length} responsive search ${forCount(responsive.length, "ad", "ads")} ${forCount(weakAds.length, "is", "are")} rated poor or average, in ${listed([...new Set(weakAds.map((ad) => `"${ad.adGroup}"`))])}.`,
        "Fill all 15 headlines and 4 descriptions with distinct messages that include your keywords; the ad draft below is a start.",
        { items: weakAds.map((ad) => ad.adGroup) }
      )
    );
  const disapproved = ads.filter((ad) => LIMITED_APPROVAL.has(ad.approval));
  if (disapproved.length)
    problems.push(
      problem(
        "disapproved",
        disapproved.some((ad) => ad.approval === "DISAPPROVED") ? "critical" : "warning",
        `${disapproved.length} ${forCount(disapproved.length, "ad is", "ads are")} disapproved or limited, in ${listed([...new Set(disapproved.map((ad) => `"${ad.adGroup}"`))])}.`,
        "Open Policy manager in Google Ads, fix each policy reason (often the landing page: broken, blocked to AdsBot or missing a privacy policy), and appeal.",
        { items: disapproved.map((ad) => ad.adGroup) }
      )
    );

  const finalHosts = [
    ...new Set(
      ads.flatMap((ad) =>
        (ad.finalUrls || []).map((url) => {
          try {
            return new URL(url).hostname.replace(/^www\./, "");
          } catch {
            return "";
          }
        })
      )
    )
  ]
    .filter(Boolean)
    .sort();

  return {
    status: "ready",
    account: data.account || null,
    currency,
    totals,
    wasted: { cost: wastedCost, terms: wasted.slice(0, TOP) },
    negatives: {
      keywords: negatives,
      csv: negativesCsv(negatives),
      text: negatives.map((item) => (item.matchType === "EXACT" ? `[${item.keyword}]` : `"${item.keyword}"`)).join("\n")
    },
    changes: [
      ...proposedChanges(negatives, searchTerms),
      ...pauseKeywordChanges(keywords, totals),
      ...budgetMoveChanges(campaigns, { wastedCost, totals })
    ].map((change) => ({ ...change, label: changeLabel(change, currency) })),
    adGroups: adGroupsOf(keywords, ads),
    overlap: overlap.slice(0, TOP),
    converting: searchTerms
      .filter((row) => num(row.conversions) > 0)
      .sort((a, b) => num(b.conversions) - num(a.conversions) || num(a.cost) - num(b.cost))
      .slice(0, TOP)
      .map((row) => ({ term: row.term, conversions: num(row.conversions), cost: money(row.cost) })),
    lowQuality: lowQuality.slice(0, TOP),
    campaigns: campaigns.map(({ name, cost, conversions, budgetLost, rankLost, bidding }) => ({
      name,
      cost: money(cost),
      conversions: num(conversions),
      budgetLost: num(budgetLost),
      rankLost: num(rankLost),
      bidding
    })),
    finalHosts,
    platform,
    problems: problems.map((item) => forPlatform(item, platform))
  };
}

/** @param {{ status?: string } | null | undefined} account */
export function adsAccountTeaser(account) {
  if (account?.status !== "ready") return null;
  const ready = /** @type {AdsAccountAudit} only auditGoogleAdsAccount builds an account with status ready */ (account);
  return {
    status: "locked",
    problems: ready.problems.length,
    wastedCost: ready.wasted.cost,
    currency: ready.currency,
    negatives: ready.negatives.keywords.length
  };
}
