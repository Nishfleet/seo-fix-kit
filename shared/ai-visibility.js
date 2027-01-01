import { listOwnerPitchHint } from "./list-page-owner.js";
import { cleanPromptTags, promptSegments } from "./ai-prompt-tags.js";
import { cleanLocal } from "./ai-visibility-local.js";
import { recommendationStrength, recommendationSummary } from "./ai-recommendation.js";
import { withRateRanges } from "./rate-range.js";
import { cleanText } from "./text.js";
import { parseUrl } from "./url.js";
import { HOSTING_SUFFIXES } from "./link-graph.js";
import { decodePunycodeLabel } from "./punycode.js";
import {
  DEPTH_LIMITS,
  FORMAT_LABELS,
  cleanList,
  contentFormats,
  aspectSummary,
  depthSummary,
  inclusionConsistency,
  listPageCandidates,
  platformSources,
  forumThreads,
  servedModels,
  appBrands,
  appSearches,
  chatgptVerdicts,
  retrievedNotCited,
  variantBreakdown
} from "./ai-visibility-depth.js";
import { forCount } from "./for-count.js";

export const AI_VISIBILITY_LIMITS = Object.freeze({
  prompts: 25,
  defaultPrompts: 20,
  promptLength: 200,
  competitors: 5,
  aliases: 5,
  nameLength: 60,
  answerExcerpt: 1500,
  citations: 20
});

export const AI_VISIBILITY_CADENCE_DAYS = 7;

/** @type {Readonly<Record<string, number>>} */
export const PROVIDER_UNIT_COST_USD = Object.freeze({
  openai: 0.02,
  anthropic: 0.05,
  perplexity: 0.008,
  gemini: 0.04,
  xai: 0.03,
  meta: 0.006,
  brave: 0.005,
  google_ai_mode: 0.004
});

/** @type {Readonly<Record<string, string>>} */
export const PROVIDER_LABELS = Object.freeze({
  openai: "ChatGPT",
  anthropic: "Claude",
  perplexity: "Perplexity",
  gemini: "Gemini",
  xai: "Grok",
  meta: "Meta AI",
  brave: "Brave top 10",
  google_ai_mode: "Google AI Mode"
});

const TWO_PART_SUFFIXES = new Set([
  "co.uk",
  "org.uk",
  "ac.uk",
  "com.au",
  "net.au",
  "org.au",
  "co.nz",
  "co.in",
  "co.jp",
  "co.za",
  "com.br",
  "com.mx",
  "com.sg",
  "com.tr",
  "co.kr"
]);

/** @param {unknown} value @returns {string} */
export function normalizeHost(value) {
  const raw = String(value || "")
    .trim()
    .toLowerCase();
  if (!raw) return "";
  const parsed = parseUrl(/^[a-z][a-z0-9+.-]*:\/\//.test(raw) ? raw : `https://${raw}`);
  const host = parsed?.hostname || "";
  return host.replace(/\.$/, "").replace(/^www\./, "");
}

/** @param {unknown} host @param {unknown} domain @returns {boolean} */
export function hostMatches(host, domain) {
  const a = normalizeHost(host);
  const b = normalizeHost(domain);
  return Boolean(a && b) && (a === b || a.endsWith(`.${b}`));
}

/** @param {unknown} value @returns {string} */
export function brandFromHost(value) {
  const labels = normalizeHost(value).split(".").filter(Boolean);
  if (!labels.length) return "";
  const lastTwo = labels.slice(-2).join(".");
  const suffixLength = labels.length > 2 && (TWO_PART_SUFFIXES.has(lastTwo) || HOSTING_SUFFIXES.has(lastTwo)) ? 2 : 1;
  const label = labels.length > suffixLength ? labels[labels.length - suffixLength - 1] : labels[0];
  return decodePunycodeLabel(label)
    .split(/[-_]+/)
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(" ");
}

/** @param {string} text @param {unknown[]} names @returns {number} */
export function firstMention(text, names) {
  let best = -1;
  for (const name of names) {
    const clean = cleanText(name, AI_VISIBILITY_LIMITS.nameLength);
    if (clean.length < 2) continue;
    const pattern = new RegExp(
      `(?<![\\p{L}\\p{N}])${clean.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`,
      "iu"
    );
    const match = pattern.exec(text);
    if (match && (best === -1 || match.index < best)) best = match.index;
  }
  return best;
}

const GROUNDING_REDIRECT_HOST = "vertexaisearch.cloud.google.com";

/** @param {{ url?: string, title?: string } | null | undefined} citation @returns {string} the cited site. Only a
 * Gemini grounding link Google wouldn't resolve names its site in the title; anywhere else the title is the page's */
export function citationHost(citation) {
  const host = normalizeHost(parseUrl(String(citation?.url || ""))?.hostname || "");
  const title = String(citation?.title || "").trim();
  if ((!host || host === GROUNDING_REDIRECT_HOST) && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(title))
    return normalizeHost(title);
  return host;
}

/** @param {any} entity @returns {string[]} */
function entityNames(entity) {
  const names = [entity.name, ...(entity.aliases || [])].filter(Boolean);
  if (entity.host) names.push(entity.host);
  return names;
}

/** @param {any} answer @param {any} site */
export function analyzeAnswer(answer, site) {
  const text = String(answer?.text || "");
  const citations = (Array.isArray(answer?.citations) ? answer.citations : []).slice(0, AI_VISIBILITY_LIMITS.citations);
  const citedHosts = [...new Set(citations.map(citationHost).filter(Boolean))];
  const entities = [
    { key: "brand", ...site.brand },
    ...(site.competitors || []).map((/** @type {any} */ entity, /** @type {number} */ index) => ({
      key: `c${index}`,
      ...entity
    }))
  ];
  const seen = entities.map((entity) => ({
    entity,
    at: firstMention(text, entityNames(entity)),
    cited: Boolean(entity.host) && citedHosts.some((host) => hostMatches(host, entity.host))
  }));
  const order = seen
    .filter((row) => row.at >= 0)
    .sort((a, b) => a.at - b.at)
    .map((row) => row.entity.key);
  const brand = seen[0];
  const strength = (/** @type {any} */ row) => recommendationStrength(text, row.at, order.indexOf(row.entity.key) + 1);
  const sourceRank = (/** @type {any} */ entity) => {
    if (!entity.host) return null;
    const index = citedHosts.findIndex((host) => hostMatches(host, entity.host));
    return index >= 0 ? index + 1 : null;
  };
  return {
    mentioned: brand.at >= 0,
    cited: brand.cited,
    position: brand.at >= 0 ? order.indexOf("brand") + 1 : null,
    strength: strength(brand),
    sourceRank: sourceRank(brand.entity),
    sources: citedHosts.length,
    competitors: seen.slice(1).map((row) => ({
      name: row.entity.name,
      host: row.entity.host || "",
      mentioned: row.at >= 0,
      cited: row.cited,
      strength: strength(row),
      sourceRank: sourceRank(row.entity)
    })),
    citedHosts
  };
}

/** @param {any[]} [answered] @param {any} [site] */
export function sourcePositionSummary(answered = [], site = {}) {
  const ranked = answered.filter((sample) => sample.sources !== undefined && sample.sources !== null);
  if (!ranked.length) return [];
  const entities = [
    { name: site.brand?.name || "", isBrand: true, rank: (/** @type {any} */ sample) => sample.sourceRank },
    ...(site.competitors || [])
      .filter((/** @type {any} */ entity) => entity.host)
      .map((/** @type {any} */ entity) => ({
        name: entity.name,
        isBrand: false,
        rank: (/** @type {any} */ sample) =>
          (sample.competitors || []).find((/** @type {any} */ row) => row.name === entity.name)?.sourceRank
      }))
  ];
  return entities.map((entity) => {
    const ranks = ranked.map(entity.rank).filter((value) => Number(value) > 0);
    return {
      name: entity.name,
      isBrand: entity.isBrand,
      cited: ranks.length,
      averageRank: ranks.length
        ? Math.round((ranks.reduce((sum, value) => sum + value, 0) / ranks.length) * 10) / 10
        : null,
      firstSource: rate(ranks.filter((value) => value === 1).length, ranked.length),
      topThree: rate(ranks.filter((value) => value <= 3).length, ranked.length)
    };
  });
}

/** @param {number[]} counts @returns {number[]} */
export function percentShares(counts) {
  const clean = counts.map((count) => (Number.isFinite(count) && count > 0 ? Math.floor(count) : 0));
  const total = clean.reduce((sum, count) => sum + count, 0);
  if (!total) return clean.map(() => 0);
  const raw = clean.map((count) => (count * 100) / total);
  const shares = raw.map(Math.floor);
  let left = 100 - shares.reduce((sum, share) => sum + share, 0);
  const byRemainder = raw
    .map((value, index) => ({ index, rest: value - Math.floor(value) }))
    .sort((a, b) => b.rest - a.rest || a.index - b.index);
  for (const { index } of byRemainder) {
    if (left <= 0) break;
    shares[index] += 1;
    left -= 1;
  }
  return shares;
}

/** @param {number} part @param {number} whole @returns {number} */
const rate = (part, whole) => (whole ? Math.round((part * 100) / whole) : 0);

/** @param {any[]} samples @param {any} site @returns {any} */
export function summarizeRun(samples, site) {
  const answered = samples.filter((sample) => !sample.error);
  const competitors = site.competitors || [];
  const brandMentions = answered.filter((sample) => sample.mentioned).length;
  const brandCitations = answered.filter((sample) => sample.cited).length;
  const positions = answered.map((sample) => Number(sample.position)).filter((value) => value > 0);
  const competitorCounts = competitors.map((/** @type {any} */ entity) => {
    const rows = answered.map((sample) =>
      (sample.competitors || []).find((/** @type {any} */ row) => row.name === entity.name)
    );
    return {
      mentions: rows.filter((row) => row?.mentioned).length,
      citations: rows.filter((row) => row?.cited).length
    };
  });
  const shares = percentShares([brandMentions, ...competitorCounts.map((/** @type {any} */ row) => row.mentions)]);
  const shareOfVoice = [
    {
      name: site.brand.name,
      host: site.brand.host,
      isBrand: true,
      mentions: brandMentions,
      citations: brandCitations,
      share: shares[0]
    },
    ...competitors.map((/** @type {any} */ entity, /** @type {number} */ index) => ({
      name: entity.name,
      host: entity.host || "",
      isBrand: false,
      ...competitorCounts[index],
      share: shares[index + 1]
    }))
  ];

  const recommendation = recommendationSummary(answered, site);
  const sourcePosition = sourcePositionSummary(answered, site);

  /** @type {Record<string, any>} */
  const byProvider = {};
  for (const sample of samples) {
    const row = (byProvider[sample.provider] ||= { answers: 0, errors: 0, mentioned: 0, cited: 0 });
    if (sample.error) row.errors += 1;
    else {
      row.answers += 1;
      if (sample.mentioned) row.mentioned += 1;
      if (sample.cited) row.cited += 1;
    }
  }
  for (const row of Object.values(byProvider)) {
    row.mentionRate = rate(row.mentioned, row.answers);
    row.citationRate = rate(row.cited, row.answers);
  }

  const promptMap = new Map();
  for (const sample of samples) {
    const row = promptMap.get(sample.prompt) || { prompt: sample.prompt, providers: {} };
    const cell = row.providers[sample.provider];
    if (sample.error) {
      if (!cell) row.providers[sample.provider] = { error: true };
    } else {
      const rivals = (sample.competitors || [])
        .filter((/** @type {any} */ entity) => entity.mentioned)
        .map((/** @type {any} */ entity) => entity.name);
      const base =
        cell && !cell.error
          ? cell
          : { answers: 0, named: 0, mentioned: false, cited: false, position: null, competitors: [] };
      base.answers += 1;
      if (sample.mentioned) {
        base.named += 1;
        base.mentioned = true;
        if (sample.position && (!base.position || sample.position < base.position)) base.position = sample.position;
      }
      base.cited ||= Boolean(sample.cited);
      base.competitors = [...new Set([...base.competitors, ...rivals])];
      if (sample.depth?.sentiment && !base.sentiment) base.sentiment = sample.depth.sentiment;
      if (sample.persona || sample.place)
        Object.assign(base, { persona: sample.persona || "", place: sample.place || "" });
      row.providers[sample.provider] = base;
    }
    promptMap.set(sample.prompt, row);
  }

  const sourceCounts = new Map();
  for (const sample of answered) {
    for (const host of new Set(sample.citedHosts || [])) sourceCounts.set(host, (sourceCounts.get(host) || 0) + 1);
  }
  const topSources = [...sourceCounts.entries()]
    .map(([host, count]) => ({ host, count, own: hostMatches(host, site.brand.host) }))
    .sort((a, b) => b.count - a.count || a.host.localeCompare(b.host))
    .slice(0, 15);

  return withRateRanges({
    answers: answered.length,
    errors: samples.length - answered.length,
    mentionRate: rate(brandMentions, answered.length),
    citationRate: rate(brandCitations, answered.length),
    averagePosition: positions.length
      ? Math.round((positions.reduce((sum, value) => sum + value, 0) / positions.length) * 10) / 10
      : null,
    shareOfVoice,
    segments: promptSegments(samples, site),
    recommendation,
    sourcePosition,
    byProvider,
    prompts: [...promptMap.values()],
    topSources,
    ...depthSummary(answered),
    aspects: aspectSummary(answered, {
      brand: site.brand?.name || "You",
      rivals: competitors.map((/** @type {any} */ entity) => entity.name).filter(Boolean)
    }),
    consistency: inclusionConsistency(samples),
    variants: variantBreakdown(samples),
    models: servedModels(samples),
    platforms: platformSources(answered, citationHost),
    forumThreads: forumThreads(answered, citationHost),
    formats: contentFormats(answered, citationHost, { ownHost: site.brand.host, matches: hostMatches }),
    listPages: listPageCandidates(answered, citationHost, {
      ownHost: site.brand.host,
      competitorHosts: competitors.map((/** @type {any} */ entity) => entity.host),
      matches: hostMatches
    }),
    appSearches: appSearches(answered),
    retrievedNotCited: retrievedNotCited(answered, {
      ownHost: site.brand.host,
      rivals: competitors,
      hostOf: citationHost,
      matches: hostMatches
    }),
    chatgptVerdicts: chatgptVerdicts(samples, { ownHost: site.brand.host, hostOf: citationHost, matches: hostMatches }),
    appBrands: appBrands(answered, [
      site.brand?.name,
      ...(site.brand?.aliases || []),
      ...competitors.map((/** @type {any} */ entity) => entity.name)
    ])
  });
}

/** @param {any} summary @param {any} site @returns {any[]} */
export function aiVisibilityRecommendations(summary, site) {
  if (!summary?.answers) return [];
  const items = [];
  const brand = site.brand.name;

  const ownStrength = (summary.recommendation || []).find((/** @type {any} */ row) => row.isBrand);
  const strongerRival = (summary.recommendation || []).find(
    (/** @type {any} */ row) => !row.isBrand && ownStrength && row.topPick - ownStrength.topPick >= 15
  );
  if (strongerRival) {
    items.push({
      kind: "recommendation_strength",
      title: `Answers pick ${strongerRival.name} first more often than ${brand}`,
      detail: `${strongerRival.name} is the top pick in ${strongerRival.topPick}% of answers, ${brand} in ${ownStrength.topPick}%. Answers lead with the option whose pages say plainly who it is best for, back it with numbers and reviews, and appear in the best-of lists the answers cite. Add a short “best for” summary and proof to your key pages and pitch the lists that rank ${strongerRival.name} first.`
    });
  }

  const mispriced = (summary.products?.rows || []).find((/** @type {any} */ row) => row.wrongPrice > 0);
  if (mispriced) {
    items.push({
      kind: "product_price",
      title: `AI answers quote the wrong price for ${mispriced.name}`,
      detail: `${mispriced.wrongPrice} answer${mispriced.wrongPrice === 1 ? "" : "s"} gave ${mispriced.statedPrice}${mispriced.statedCurrency && mispriced.statedCurrency !== "$" ? ` ${mispriced.statedCurrency}` : ""}, but your page says ${mispriced.yourPrice} ${mispriced.currency}. Keep the price in your Product structured data and your shopping feed in step with the page, remove old prices from cached copies and comparison pages you control, and resubmit the feed so the engines pick up the new price.`
    });
  }

  for (const fact of (summary.wrongFacts || []).slice(0, 2)) {
    items.push({
      kind: "wrong_fact",
      title: `Correct what AI says: “${fact.claim}”`,
      detail: `${fact.count} answer${fact.count === 1 ? "" : "s"} (${fact.engines.map((/** @type {any} */ key) => PROVIDER_LABELS[key] || key).join(", ")}) said this, but your site says: ${fact.fact}. State the right fact plainly on the page that covers it, in your Organization or Product structured data, and on the directories the answers cite.`
    });
  }

  const realLosses = (summary.lostCitations || []).filter((/** @type {any} */ row) => !row.withinNoise);
  const lostCount = realLosses.length;
  if (lostCount) {
    const first = realLosses[0];
    items.push({
      kind: "citation_lost",
      title: `Win back ${lostCount} lost citation${lostCount === 1 ? "" : "s"}`,
      detail: `${CITATION_SOURCE_LABELS[first.source] || PROVIDER_LABELS[first.source] || first.source} stopped citing ${site.brand.host} for “${first.prompt}”${first.replacedBy?.length ? ` and cites ${first.replacedBy.join(", ")} instead` : ""}. Check the page that used to be cited still loads, still answers the question in its first paragraph and was not changed or moved.`
    });
  }

  const lost = summary.prompts
    .map((/** @type {any} */ row) => {
      const answers = Object.values(row.providers).filter((cell) => !cell.error);
      const rivals = [...new Set(answers.flatMap((cell) => cell.competitors || []))];
      return { prompt: row.prompt, rivals, named: answers.some((cell) => cell.mentioned) };
    })
    .filter((/** @type {any} */ row) => !row.named && row.rivals.length);
  for (const row of lost.slice(0, 3)) {
    items.push({
      kind: "content_gap",
      title: `Answer “${row.prompt}” on your site`,
      detail: `AI answers name ${row.rivals.join(", ")} for this question but never ${brand}. Publish a page that answers it in the first paragraph, compares the options honestly and says who ${brand} is for.`
    });
  }

  const competitorHosts = (site.competitors || []).map((/** @type {any} */ entity) => entity.host).filter(Boolean);
  const listings = summary.topSources
    .filter(
      (/** @type {any} */ source) =>
        !source.own && !competitorHosts.some((/** @type {any} */ host) => hostMatches(source.host, host))
    )
    .filter((/** @type {any} */ source) => source.count >= 2)
    .slice(0, 3);
  for (const source of listings) {
    items.push({
      kind: "source_gap",
      title: `Get covered on ${source.host}`,
      detail: `AI answers cited ${source.host} ${source.count} ${forCount(source.count, "time", "times")} in this run. A listing, review or mention there feeds the answers directly.`
    });
  }

  for (const page of (summary.listPages || [])
    .filter((/** @type {any} */ row) => row.includesYou && row.yourSpot > 1 && row.rivalSpots?.[0]?.spot < row.yourSpot)
    .slice(0, 2)) {
    const top = page.rivalSpots[0];
    items.push({
      kind: "list_climb",
      title: `Move up on “${page.title || page.host}”`,
      detail: page.spotsNumbered
        ? `This list puts ${brand} at #${page.yourSpot} and ${top.name} at #${top.spot}, and AI answers cited it for ${page.questions || 1} of your questions. Send its writer something new to judge by: current prices, a test login, or a number only you have.${listOwnerPitchHint(page)}`
        : `This list names ${top.name} before ${brand}, and AI answers cited it for ${page.questions || 1} of your questions. Send its writer something new to judge by: current prices, a test login, or a number only you have.${listOwnerPitchHint(page)}`,
      url: page.url
    });
  }
  for (const page of (summary.listPages || []).filter((/** @type {any} */ row) => row.oldPrice).slice(0, 2)) {
    const money = (/** @type {any} */ amounts) =>
      amounts.map((/** @type {any} */ amount) => amount.toLocaleString("en-US")).join(", ");
    items.push({
      kind: "list_price",
      title: `“${page.title || page.host}” shows an old price for ${brand}`,
      detail: `This list, which AI answers cite, gives ${money(page.oldPrice.stated)} next to ${brand}, but your own facts list ${money(page.oldPrice.current)}. Answers repeat what the pages they cite say, so ask its writer to update the price, and send the pricing page link.`,
      url: page.url
    });
  }
  for (const page of (summary.listPages || [])
    .filter((/** @type {any} */ row) => row.includesYou === false)
    .slice(0, 3)) {
    items.push({
      kind: "list_gap",
      title: `Get added to “${page.title || page.host}”`,
      detail: `AI answers cited this list ${page.count} time${page.count === 1 ? "" : "s"} and it leaves ${brand} out${page.rivals?.length ? ` while naming ${page.rivals.join(", ")}` : ""}. It is in your link opportunities: ask the author to review ${brand} for the next update.${listOwnerPitchHint(page)}`,
      url: page.url
    });
  }

  const format = (summary.formats || []).find(
    (/** @type {any} */ row) =>
      row.format !== "other" &&
      row.own === 0 &&
      row.share >= 20 &&
      !["forum", "video", "review_site", "encyclopedia"].includes(row.format)
  );
  if (format) {
    items.push({
      kind: "format_gap",
      title: `Publish ${FORMAT_LABELS[format.format].toLowerCase()}: they earn ${format.share}% of citations`,
      detail:
        `${format.label} are the page type AI answers cite most for your questions (${format.count} ${forCount(format.count, "citation", "citations")}), and none of the cited ones are yours. ${format.examples[0] ? `For example ${format.examples[0].host}.` : ""} Write one for your top question in that format, with the answer in the first paragraph.`
          .replace(/\s+/g, " ")
          .trim(),
      url: format.examples[0]?.url || ""
    });
  }

  const objection =
    (summary.objections || []).find((/** @type {any} */ row) => row.count >= 2) || (summary.objections || [])[0];
  if (objection) {
    items.push({
      kind: "objection",
      title: `Answer the objection: “${objection.text}”`,
      detail: `AI answers raised this about ${brand} ${objection.count} time${objection.count === 1 ? "" : "s"}. Address it head on, with proof, on your pricing, comparison or FAQ page, so the next answer can quote your side.`
    });
  }

  const driver = (summary.aspects?.drivers || []).find(
    (/** @type {any} */ row) => row.negative >= 2 && row.rival && row.gap >= 20
  );
  if (driver) {
    items.push({
      kind: "negative_aspect",
      title: `Fix how answers judge your ${driver.label.toLowerCase()}`,
      detail: `${driver.negativeRate}% of AI opinions on ${brand}'s ${driver.label.toLowerCase()} are negative, against ${driver.rivalNegativeRate}% for ${driver.rival}.${driver.examples.length ? ` They say: “${driver.examples[0]}”.` : ""} Publish clear proof on this point (a comparison, numbers, reviews) on the page that covers it, and on the sources the answers cite.`
    });
  }

  const community = (summary.platforms || []).filter(
    (/** @type {any} */ row) => ["reddit", "youtube", "linkedin", "quora"].includes(row.platform) && row.count >= 2
  );
  for (const row of community.slice(0, 2)) {
    items.push({
      kind: "platform_gap",
      title: `Show up on the ${row.label} ${row.platform === "youtube" ? "videos" : row.platform === "reddit" ? "threads" : "posts"} AI cites`,
      detail: `${row.label} was cited ${row.count} ${forCount(row.count, "time", "times")}. Start with ${row.urls[0]?.url || row.label}: answer honestly as ${brand}, without a sales pitch.`,
      url: row.urls[0]?.url || ""
    });
  }

  if (summary.consistency?.sometimes > 0) {
    items.push({
      kind: "unsteady",
      title: `${brand} is named only some of the time`,
      detail: `Asked the same question again, ${summary.consistency.sometimes} of ${summary.consistency.pairs} question-engine ${forCount(summary.consistency.pairs, "pair", "pairs")} named you only in some answers (inclusion ${summary.consistency.inclusionRate}%). More independent sources saying the same thing about ${brand} make answers steadier.`
    });
  }

  if (summary.mentionRate > 0 && summary.citationRate * 2 < summary.mentionRate) {
    items.push({
      kind: "citation_gap",
      title: `${brand} is named but rarely linked`,
      detail: `Named in ${summary.mentionRate}% of answers, cited in ${summary.citationRate}%. Make your key pages quotable: a direct answer up top, FAQ and Organization structured data, and no content hidden behind scripts. The AI answer readiness section of your audit lists the exact fixes.`
    });
  }

  const chatgpt = summary.byProvider?.openai;
  if (chatgpt?.answers >= 3 && chatgpt.mentioned / chatgpt.answers < 0.5) {
    items.push({
      kind: "chatgpt_business_profile",
      title: `Claim ${brand} in ChatGPT Business Hub`,
      detail: `ChatGPT named ${brand} in ${chatgpt.mentioned} of ${chatgpt.answers} ${forCount(chatgpt.answers, "answer", "answers")}. OpenAI now lets businesses claim a profile in ChatGPT: open Business Hub, search for ${brand}, verify by phone, business email, domain or Shopify, then check your details and connect your product feed. It is free and is the first-party way to correct how ChatGPT describes you.`,
      url: "https://chatgpt.com/business-hub"
    });
  }

  const engines = Object.entries(summary.byProvider).filter(([, row]) => row.answers > 0);
  if (engines.some(([, row]) => row.mentioned > 0)) {
    for (const [provider, row] of engines.filter(([, row]) => row.mentioned === 0)) {
      items.push({
        kind: "engine_gap",
        title: `${PROVIDER_LABELS[provider] || provider} never named ${brand}`,
        detail: `${row.answers} ${forCount(row.answers, "answer", "answers")}, no mention. Each engine searches its own index: check that ${site.brand.host} is not blocking its crawler in robots.txt and is listed on the sources it cites.`
      });
    }
  }

  if (summary.mentionRate === 0) {
    items.push({
      kind: "invisible",
      title: `No AI answer named ${brand} yet`,
      detail: `Start with the basics answer engines read: an About page that says what ${brand} does and for whom, consistent name and description across directories, and pages that answer the questions above directly.`
    });
  }
  const excluded = summary.googleAiExclusion;
  if (excluded?.likely) {
    const where = excluded.examples.map((/** @type {any} */ row) => `“${row.keyword}” (#${row.position})`).join(", ");
    items.unshift({
      kind: "google_ai_excluded",
      title: `${site.brand.host} may be excluded from Google AI features`,
      detail: `${site.brand.host} ranks in Google's top 10 for ${excluded.rankedWithOverview} ${forCount(excluded.rankedWithOverview, "search that shows", "searches that show")} an AI Overview, such as ${where}, but is never one of its sources${excluded.confidence === "strong" ? `, and Search Console shows 0 AI impressions over ${excluded.gscDays} ${forCount(excluded.gscDays, "day", "days")}` : ""}. In Search Console, open Settings and check the setting that excludes the site from Google AI features (AI Overviews and AI Mode); a past owner or agency may have turned it on. Also check pages for nosnippet or a small max-snippet, which keep pages out of AI Overviews. Google-Extended in robots.txt doesn't affect AI Overviews. Until this is fixed, content and schema changes can't win Google AI citations.`,
      url: "https://search.google.com/search-console/settings"
    });
  }

  const lookalike = (summary.lookalikes || [])[0];
  if (lookalike) {
    items.unshift({
      kind: "lookalike_domain",
      title: `AI answers cite ${lookalike.host}, which looks like ${site.brand.host}`,
      detail: `${lookalike.answers} answer${lookalike.answers === 1 ? "" : "s"} cited ${lookalike.host} (${lookalike.reason}). If it isn't yours, check who owns it and what it says about ${brand}: report it to the engines and the registrar if it impersonates you, and make sure your own pages answer the same questions so answers cite you instead.`
    });
  }
  return items.slice(0, 12);
}

/** @type {Readonly<Record<string, string>>} */
export const CITATION_SOURCE_LABELS = Object.freeze({
  google_aio: "Google AI Overviews",
  google_ai_mode: "Google AI Mode"
});

/** @param {unknown} value @returns {string} */
function sentenceCase(value) {
  const text = cleanText(value, AI_VISIBILITY_LIMITS.promptLength);
  return text ? text[0].toUpperCase() + text.slice(1) : "";
}

/** @param {unknown} query @returns {string} */
function asQuestion(query) {
  const text = cleanText(query, AI_VISIBILITY_LIMITS.promptLength - 40).replace(/[?.!]+$/, "");
  if (!text) return "";
  if (/^(who|what|which|where|when|why|how|is|are|can|should|do|does)\b/i.test(text)) return `${sentenceCase(text)}?`;
  if (/\b(best|top|vs\.?|versus|alternatives?|reviews?|cheapest|recommended)\b/i.test(text))
    return `${sentenceCase(text)}?`;
  return `What are the best options for ${text}?`;
}

/** @param {string} topic @returns {string} */
export function topicInSentence(topic) {
  const words = String(topic || "").split(" ");
  const [first = "", ...rest] = words;
  if (!/^\p{Lu}\p{Ll}*$/u.test(first)) return topic;
  if (rest.some((word) => /\p{Lu}/u.test(word))) return topic;
  return first.toLowerCase() + (rest.length ? ` ${rest.join(" ")}` : "");
}

/** @param {unknown} title @param {string} brand @param {string} host @returns {string[]} */
const titleTopics = (title, brand, host) =>
  String(title || "")
    .split(/\s[|\-–—:·•]\s|\s[|·•]\s?/)
    .map((part) => cleanText(part, 120))
    .filter((part) => {
      const words = part.split(" ").length;
      if (words < 2 || words > 9) return false;
      if (firstMention(part, [brand, host].filter(Boolean)) >= 0) return false;
      return !/^(home|homepage|welcome|about( us)?|contact( us)?|blog|log ?in|sign ?up|pricing|privacy policy|terms)\b/i.test(
        part
      );
    });

/** @param {string} text @returns {string} */
const promptKey = (text) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

const FOCUS_TEMPLATES = Object.freeze([
  "Who makes the best %s?",
  "What should I look for in %s?",
  "How much does %s cost?",
  "What problems does %s solve?",
  "What are the main types of %s?"
]);

/** @description Suggested questions for a new site. With a focus topic, every suggestion comes from that one topic:
 * the playbook's "fifteen questions about one topic beat a hundred about everything".
 * @param {{ brand: { name: string, aliases?: string[], host: string }, competitors?: Array<{ name: string }>, report?: any, max?: number, focus?: unknown }} input
 * @returns {Array<{ text: string, source: string }>}
 */
export function buildBuyerPrompts({
  brand,
  competitors = [],
  report = null,
  max = AI_VISIBILITY_LIMITS.defaultPrompts,
  focus = ""
}) {
  const limit = Math.max(1, Math.min(AI_VISIBILITY_LIMITS.prompts, Math.floor(max) || 1));
  const names = [brand.name, ...(brand.aliases || []), brand.host].filter(Boolean);
  /** @type {Array<{ text: string, source: string }>} */
  const out = [];
  const keys = new Set();
  /** @param {unknown} text @param {string} source */
  const add = (text, source) => {
    const clean = cleanText(text, AI_VISIBILITY_LIMITS.promptLength);
    const key = promptKey(clean);
    if (!key || keys.has(key)) return;
    keys.add(key);
    out.push({ text: clean, source });
  };
  const topic = cleanText(focus, 60)
    .replace(/[?.!]+$/, "")
    .trim();
  const focusWords = promptKey(topic)
    .split(" ")
    .filter((word) => word.length >= 3);
  /** @param {unknown} text */
  const onTopic = (text) => {
    if (!focusWords.length) return true;
    const key = ` ${promptKey(String(text || ""))} `;
    return focusWords.some((word) => key.includes(` ${word.slice(0, Math.max(3, word.length - 1))}`));
  };
  if (topic) {
    const phrase = topicInSentence(topic);
    for (const template of FOCUS_TEMPLATES) add(template.replace("%s", phrase), "focus");
  }

  const queries = (report?.keywordRankAudit?.rows || [])
    .slice()
    .sort(
      (/** @type {any} */ a, /** @type {any} */ b) =>
        Number(b.impressions || 0) - Number(a.impressions || 0) || Number(b.clicks || 0) - Number(a.clicks || 0)
    );
  for (const row of queries) {
    const query = row.query || row.normalizedQuery || "";
    if (String(query).split(/\s+/).filter(Boolean).length < 2) continue;
    if (firstMention(query, names) >= 0 || !onTopic(query)) continue;
    add(asQuestion(query), "search");
    if (out.length >= Math.ceil(limit / 2)) break;
  }

  const pages = report?.pageSummaries || [];
  const templates = ["Who makes the best %s?", "Which companies offer %s?", "What should I look for in %s?"];
  let used = 0;
  for (const page of pages) {
    if (!onTopic([page.title, page.h1, page.url || page.path].join(" "))) continue;
    for (const topic of [
      ...titleTopics(page.title, brand.name, brand.host),
      ...titleTopics(page.h1, brand.name, brand.host)
    ]) {
      add(templates[used % templates.length].replace("%s", topicInSentence(topic)), "page");
      used += 1;
      if (out.length >= limit - Math.min(2, competitors.length) - 1) break;
    }
    if (out.length >= limit - Math.min(2, competitors.length) - 1) break;
  }

  for (const entity of competitors) {
    if (!entity.name) continue;
    add(`What are the best alternatives to ${entity.name}?`, "competitor");
    add(`${brand.name} vs ${entity.name}: which is better?`, "competitor");
  }
  add(`What is ${brand.name} and is it any good?`, "brand");
  if (!out.some((prompt) => prompt.source !== "brand"))
    add(`What are the best alternatives to ${brand.name}?`, "brand");
  return out.slice(0, limit);
}

/** @param {{ prompts: number, providers: string[], cadenceDays?: number, unitCosts?: Record<string, number> }} input */
export function estimateMonthlyCost({
  prompts,
  providers,
  cadenceDays = AI_VISIBILITY_CADENCE_DAYS,
  unitCosts = PROVIDER_UNIT_COST_USD
}) {
  const runs = 30 / Math.max(1, cadenceDays);
  const byProvider = Object.fromEntries(
    providers.map((provider) => [provider, Math.round(prompts * runs * (unitCosts[provider] || 0) * 100) / 100])
  );
  const total = Math.round(Object.values(byProvider).reduce((sum, value) => sum + value, 0) * 100) / 100;
  return {
    runsPerMonth: Math.round(runs * 10) / 10,
    answersPerMonth: Math.round(prompts * providers.length * runs),
    perAnswer: Object.fromEntries(providers.map((provider) => [provider, unitCosts[provider] || 0])),
    byProvider,
    total
  };
}

/** @param {any} input */
export function cleanSiteSettings(input) {
  const host = normalizeHost(input.host);
  const name = cleanText(input.brand, AI_VISIBILITY_LIMITS.nameLength) || brandFromHost(host);
  const aliases = [
    ...new Set(
      (Array.isArray(input.aliases) ? input.aliases : [])
        .map((/** @type {any} */ alias) => cleanText(alias, AI_VISIBILITY_LIMITS.nameLength))
        .filter((/** @type {any} */ alias) => alias.length >= 2 && alias.toLowerCase() !== name.toLowerCase())
    )
  ].slice(0, AI_VISIBILITY_LIMITS.aliases);
  const seen = new Set([host]);
  /** @type {Array<{ name: string, host: string }>} */
  const competitors = [];
  for (const entry of Array.isArray(input.competitors) ? input.competitors : []) {
    const raw = typeof entry === "string" ? { url: entry } : entry || {};
    const competitorHost = normalizeHost(raw.url || raw.host || "");
    const competitorName = cleanText(raw.name, AI_VISIBILITY_LIMITS.nameLength) || brandFromHost(competitorHost);
    const key = competitorHost || competitorName.toLowerCase();
    if (!competitorName || seen.has(key)) continue;
    seen.add(key);
    competitors.push({ name: competitorName, host: competitorHost });
    if (competitors.length >= AI_VISIBILITY_LIMITS.competitors) break;
  }
  return {
    host,
    brand: { name, aliases, host },
    competitors,
    prompts: cleanPrompts(input.prompts),
    personas: cleanList(input.personas, DEPTH_LIMITS.personas, DEPTH_LIMITS.personaLength),
    places: cleanList(input.places, DEPTH_LIMITS.places, DEPTH_LIMITS.placeLength),
    facts: cleanText(input.facts, DEPTH_LIMITS.facts),
    repeats: Math.max(1, Math.min(DEPTH_LIMITS.repeats, Math.floor(Number(input.repeats)) || 1)),
    dailyTop: Math.max(0, Math.min(DEPTH_LIMITS.dailyTop, Math.floor(Number(input.dailyTop)) || 0)),
    engines: cleanEngines(input.engines),
    local: cleanLocal(input.local)
  };
}

/** @type {Readonly<Record<string, string>>} */
const ENGINE_ALIASES = Object.freeze({
  chatgpt: "openai",
  gpt: "openai",
  claude: "anthropic",
  grok: "xai",
  "meta-ai": "meta",
  "ai-mode": "google_ai_mode",
  "google-ai-mode": "google_ai_mode",
  gemini: "gemini",
  perplexity: "perplexity",
  brave: "brave"
});

export const ENGINE_KEYS = Object.freeze(Object.keys(PROVIDER_LABELS));

/** @param {unknown} value @returns {string} */
export function engineKey(value) {
  const raw = String(value ?? "")
    .toLowerCase()
    .trim()
    .replace(/[\s_]+/g, "-");
  const key = ENGINE_ALIASES[raw] || raw.replace(/-/g, "_");
  return ENGINE_KEYS.includes(key) ? key : "";
}

/** @param {unknown} list @returns {string[]} */
export function unknownEngines(list) {
  return (Array.isArray(list) ? list : [])
    .filter((value) => !engineKey(value))
    .map((value) => String(value).slice(0, 40));
}

/** @param {unknown} list @returns {string[]} */
export function cleanEngines(list) {
  if (!Array.isArray(list)) return [];
  return [...new Set(list.map(engineKey).filter(Boolean))].slice(0, 12);
}

/** @template {{ key: string, optIn?: boolean }} T @param {T[]} [engines] @param {string[]} [chosen] @returns {T[]} */
export function enginesForSite(engines = [], chosen = []) {
  const picked = engines.filter((engine) => chosen.includes(engine.key));
  return picked.length ? picked : engines.filter((engine) => !engine.optIn);
}

/** @param {unknown} list @returns {Array<{ text: string, source: string, intent?: string, branded?: boolean }>} */
function uniquePrompts(list) {
  const keys = new Set();
  /** @type {Array<{ text: string, source: string, intent?: string, branded?: boolean }>} */
  const out = [];
  for (const prompt of Array.isArray(list) ? list : []) {
    const text = cleanText(typeof prompt === "string" ? prompt : prompt?.text, AI_VISIBILITY_LIMITS.promptLength);
    const key = promptKey(text);
    if (!key || keys.has(key)) continue;
    keys.add(key);
    const source = typeof prompt === "object" && prompt?.source ? cleanText(prompt.source, 20) : "owner";
    out.push({ text, source, ...cleanPromptTags(prompt) });
  }
  return out;
}

/** @param {unknown} list */
function cleanPrompts(list) {
  if (list === undefined) return undefined;
  return uniquePrompts(list).slice(0, AI_VISIBILITY_LIMITS.prompts);
}

/** @param {unknown} list @returns {number} */
export function promptCount(list) {
  return uniquePrompts(list).length;
}
