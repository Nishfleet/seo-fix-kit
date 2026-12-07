import { registrableDomain } from "./link-graph.js";
import { serpAdsFromItems, unpackSerpAds } from "./competitor-ads.js";

export const FEATURE_LABELS = Object.freeze({
  ai: "AI Overview",
  fs: "Featured snippet",
  paa: "People also ask",
  video: "Videos",
  local: "Local pack",
  shop: "Shopping",
  news: "Top stories",
  img: "Images",
  forum: "Forums",
  ad: "Ads",
  kg: "Knowledge panel",
  aimode_site: "AI Mode site card"
});

const BLOCK_PIXELS = Object.freeze({
  ai: 420,
  fs: 280,
  paa: 220,
  video: 360,
  local: 420,
  shop: 300,
  news: 380,
  img: 200,
  forum: 300,
  ad: 110,
  o: 110
});

export const FOLD_PIXELS = 620;

const DATAFORSEO_CODES = Object.freeze({
  ai_overview: "ai",
  featured_snippet: "fs",
  answer_box: "fs",
  people_also_ask: "paa",
  video: "video",
  short_videos: "video",
  local_pack: "local",
  map: "local",
  shopping: "shop",
  popular_products: "shop",
  commercial_units: "shop",
  top_stories: "news",
  images: "img",
  discussions_and_forums: "forum",
  perspectives: "forum",
  paid: "ad"
});

const text = (value, max = 200) =>
  String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

const list = (value) => (Array.isArray(value) ? value : []);

function pushBlock(layout, code) {
  if (layout.length >= 40) return;
  if (!code.startsWith("o") && layout[layout.length - 1] === code) return;
  layout.push(code);
}

function domainsOf(rows, limit) {
  return [...new Set(rows.map(registrableDomain).filter(Boolean))].slice(0, limit);
}

function emptyFeatures() {
  return { layout: [], estimated: false, kg: false, snippet: null, questions: [], videos: [], local: [], related: [] };
}

export function parseDataForSeoFeatures(payload) {
  const result = payload?.tasks?.[0]?.result?.[0];
  const items = [...list(result?.items)].sort(
    (a, b) => (Number(a?.rank_absolute) || 0) - (Number(b?.rank_absolute) || 0)
  );
  const features = emptyFeatures();
  for (const item of items) {
    const type = String(item?.type || "");
    if (type === "organic") {
      const position = Number(item.rank_group) || 0;
      if (position >= 1 && position <= 10) pushBlock(features.layout, `o${position}`);
      continue;
    }
    if (type === "knowledge_graph") {
      features.kg = true;
      continue;
    }
    if (type === "related_searches") {
      features.related.push(...list(item.items).map((row) => text(row, 120)));
      continue;
    }
    const code = DATAFORSEO_CODES[type];
    if (!code) continue;
    pushBlock(features.layout, code);
    if (code === "fs" && !features.snippet && item.url) {
      features.snippet = { domain: registrableDomain(item.url), url: text(item.url, 500) };
    }
    if (code === "paa") {
      for (const row of list(item.items)) {
        const answer = list(row?.expanded_element)[0];
        features.questions.push({ q: text(row?.title, 200), domain: registrableDomain(answer?.url) || "" });
      }
    }
    if (code === "video") features.videos.push(...list(item.items).map((row) => row?.url || row?.source));
    if (code === "local") features.local.push(...[item, ...list(item.items)].map((row) => text(row?.title, 120)));
  }
  const ads = serpAdsFromItems(items);
  return { ...finish(features), ...(ads.length ? { ads } : {}) };
}

export function parseSerperFeatures(payload) {
  const features = emptyFeatures();
  features.estimated = true;
  const organic = list(payload?.organic)
    .map((row, index) => Number(row?.position) || index + 1)
    .filter((position) => position >= 1 && position <= 10)
    .sort((a, b) => a - b);
  const has = (key) => list(payload?.[key]).length > 0;
  const top = [];
  if (payload?.aiOverview || payload?.ai_overview) top.push("ai");
  if (payload?.answerBox) top.push("fs");
  if (has("places")) top.push("local");
  if (has("shopping")) top.push("shop");
  const afterFirst = has("peopleAlsoAsk") ? ["paa"] : [];
  const middle = [has("videos") && "video", has("topStories") && "news", has("images") && "img"].filter(Boolean);
  for (const code of top) pushBlock(features.layout, code);
  organic.forEach((position, index) => {
    pushBlock(features.layout, `o${position}`);
    if (index === 0) afterFirst.forEach((code) => pushBlock(features.layout, code));
    if (index === 2) middle.forEach((code) => pushBlock(features.layout, code));
  });
  if (organic.length < 3)
    [...(organic.length ? [] : afterFirst), ...middle].forEach((code) => pushBlock(features.layout, code));
  features.kg = Boolean(payload?.knowledgeGraph);
  const box = payload?.answerBox;
  if (box?.link) features.snippet = { domain: registrableDomain(box.link), url: text(box.link, 500) };
  features.questions = list(payload?.peopleAlsoAsk).map((row) => ({
    q: text(row?.question || row?.title, 200),
    domain: registrableDomain(row?.link) || ""
  }));
  features.videos = list(payload?.videos).map((row) => row?.link);
  features.local = list(payload?.places).map((row) => text(row?.title, 120));
  features.related = list(payload?.relatedSearches).map((row) => text(row?.query, 120));
  return finish(features);
}

function finish(features) {
  const seen = new Set();
  return {
    ...features,
    questions: features.questions
      .filter((row) => row.q && !seen.has(row.q.toLowerCase()) && seen.add(row.q.toLowerCase()))
      .slice(0, 8),
    videos: domainsOf(features.videos, 5),
    local: [...new Set(features.local.filter(Boolean))].slice(0, 5),
    related: [...new Set(features.related.filter(Boolean))].slice(0, 8)
  };
}

export function unpackFeatures(value) {
  if (!value) return null;
  let parsed = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!parsed || !Array.isArray(parsed.layout)) return null;
  return {
    layout: parsed.layout.map(String).slice(0, 40),
    estimated: Boolean(parsed.estimated),
    kg: Boolean(parsed.kg),
    snippet: parsed.snippet?.domain
      ? { domain: String(parsed.snippet.domain), url: String(parsed.snippet.url || "") }
      : null,
    questions: list(parsed.questions)
      .filter((row) => row?.q)
      .map((row) => ({ q: String(row.q), domain: String(row.domain || "") })),
    videos: list(parsed.videos).map(String),
    local: list(parsed.local).map(String),
    related: list(parsed.related).map(String),
    ...(Array.isArray(parsed.ads) && parsed.ads.length ? { ads: unpackSerpAds(parsed.ads) } : {})
  };
}

export function featureCodes(features) {
  if (!features) return [];
  const codes = new Set(features.layout.filter((code) => !/^o\d+$/.test(code)));
  if (features.kg) codes.add("kg");
  return Object.keys(FEATURE_LABELS).filter((code) => codes.has(code));
}

export function pixelsAbove(features, position) {
  if (!features || !(position >= 1)) return null;
  const index = features.layout.indexOf(`o${position}`);
  if (index < 0) return null;
  return features.layout.slice(0, index).reduce((total, code) => total + (BLOCK_PIXELS[code] ?? BLOCK_PIXELS.o), 0);
}

export function aboveTheFold(features, position) {
  const pixels = pixelsAbove(features, position);
  if (pixels === null) return null;
  return {
    pixels,
    visible: pixels + BLOCK_PIXELS.o <= FOLD_PIXELS,
    blocksAbove: features.layout
      .slice(0, features.layout.indexOf(`o${position}`))
      .filter((code) => !/^o\d+$/.test(code)),
    estimated: features.estimated
  };
}

export function aiOverviewPlacement(features) {
  if (!features) return null;
  const index = features.layout.indexOf("ai");
  if (index < 0) return null;
  const organicBefore = features.layout.slice(0, index).filter((code) => /^o\d+$/.test(code)).length;
  return organicBefore === 0 ? "top" : organicBefore < 5 ? "middle" : "bottom";
}

export function serpFeatureRow(features, domain, position) {
  if (!features) return null;
  const fold = aboveTheFold(features, position);
  return {
    codes: featureCodes(features),
    snippetOwner: features.snippet?.domain || "",
    ownSnippet: Boolean(domain && features.snippet?.domain === domain),
    questions: features.questions.map((row) => row.q),
    ownAnswers: features.questions.filter((row) => row.domain === domain).length,
    ownVideo: features.videos.includes(domain),
    aboveFold: fold ? fold.visible : null,
    pixelsAbove: fold ? fold.pixels : null,
    aiPlacement: aiOverviewPlacement(features),
    estimated: features.estimated
  };
}
