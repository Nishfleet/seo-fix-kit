import { classifyPage } from "./competitor-playbook.js";
import { registrableDomain } from "./link-graph.js";
import { brandToken, isBrandQuery } from "./search-opportunities.js";
import { pathOnly as pathOf } from "./url.js";
import { forCount } from "./for-count.js";

/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {import("./audit/types").VerticalFacts} VerticalFacts */
/** @typedef {"stats-page" | "price-index" | "benchmark-report" | "calculator" | "map" | "dataset" | "annual-survey"} DataAssetType */
/** @typedef {keyof typeof LINKERS} LinkerKey */
/** @typedef {{ label: string, weight: number, linkers: LinkerKey[], title: (topic: string, year: number) => string }} DataAssetTypeSpec */
/** @typedef {string | { name?: string, city?: string } | null | undefined} CityInput */
/** @typedef {{ query?: string, impressions?: unknown, clicks?: unknown, position?: unknown, pageUrl?: string, page?: string, searchVolume?: unknown, volume?: unknown }} KeywordInputRow */
/** @typedef {{ url?: string, title?: string, refDomains?: unknown }} CompetitorPageInput */
/** @typedef {{ query: string, impressions: number, clicks: number, position: number | null, page: string, volume: number }} DemandRow */
/** @typedef {{ source: string, label: string, evidence: string[] }} DataFeed */
/** @typedef {{ type: DataAssetType, topic: string, title?: string, own: number, feeds: DataFeed[], linkers?: LinkerKey[], outline: string[] }} AssetSeed */
/** @typedef {AssetSeed & { rows: DemandRow[] }} AssetIdea */
/** @typedef {{ url: string, title: string, domain: string, refDomains: number, type: DataAssetType }} CompetitorAssetRow */
/** @typedef {{ name: string, price: number, currency: string, category: string, url: string }} PricePoint */
/** @typedef {ReturnType<typeof siteDataFacts>} SiteDataFacts */
/** @typedef {{ site?: string, pages?: AuditPage[], keywordRows?: KeywordInputRow[], competitorPages?: CompetitorPageInput[], cities?: CityInput[], now?: number }} DataAssetInput */
/** @typedef {{ url?: string, origin?: string, pages?: AuditPage[], keywordRankAudit?: { rows?: KeywordInputRow[] } | null, serviceCity?: { cities?: CityInput[] } | null }} DataAssetReport */
/** @typedef {{ status?: string, competitors?: { topPages?: CompetitorPageInput[] }[], gaps?: { references?: string[], workingTitle?: string, topic?: string, refDomains?: number | null }[] }} DataAssetPlaybook */

export const DATA_ASSETS_SHOWN = 12;
export const MIN_PRICE_POINTS = 5;
export const MIN_QUERY_IMPRESSIONS = 20;
export const MIN_COMPETITOR_REF_DOMAINS = 5;

export const EARNED_LINKS_POLICY =
  "Earned links only. Publish the asset, then tell the writers, bloggers and niche sites who cover the topic. Never trade, swap or pay for links.";

export const LINK_SCHEME =
  /\b(?:link[\s-]*(?:exchanges?|swaps?|farms?|schemes?|insertions?|sellers?|packages?)|exchang\w*\s+links?|swap\w*\s+links?|reciprocal|pbns?|private\s+blog\s+networks?|(?:buy|buying|bought|purchase|cheap|paid|sell|selling)\s+(?:back)?links?|(?:back)?links?\s+for\s+sale|guest\s+post(?:ing)?\s+(?:services?|packages?|prices?|sites?\s+list))\b/i;

const LINKERS = {
  journalists: "Journalists and editors who quote numbers in their stories",
  bloggers: "Bloggers who write about the topic and need a source to cite",
  niche: "Niche and trade sites that keep resource pages",
  researchers: "Analysts, students and researchers who cite data",
  local: "Local news sites, city guides and community pages",
  shoppers: "Deal sites, buying guides and comparison writers",
  careers: "Career sites, recruiters and industry newsletters",
  tools: "Resource lists and 'best free tools' roundups"
};

/** @type {Readonly<Record<DataAssetType, DataAssetTypeSpec>>} */
export const DATA_ASSET_TYPES = Object.freeze({
  "stats-page": {
    label: "Stats page",
    weight: 6,
    linkers: ["journalists", "bloggers", "researchers"],
    title: (topic, year) => `${topic} statistics ${year}`
  },
  "price-index": {
    label: "Price index",
    weight: 8,
    linkers: ["journalists", "shoppers", "niche"],
    title: (topic, year) => `${topic} price index ${year}`
  },
  "benchmark-report": {
    label: "Benchmark report",
    weight: 7,
    linkers: ["journalists", "niche", "researchers"],
    title: (topic, year) => `${topic} benchmarks ${year}`
  },
  calculator: {
    label: "Interactive calculator",
    weight: 7,
    linkers: ["bloggers", "tools", "niche"],
    title: (topic) => `${topic} cost calculator`
  },
  map: {
    label: "Map",
    weight: 5,
    linkers: ["local", "journalists", "bloggers"],
    title: (topic, year) => `${topic} map ${year}`
  },
  dataset: {
    label: "Dataset download",
    weight: 4,
    linkers: ["researchers", "bloggers", "niche"],
    title: (topic, year) => `${topic} dataset ${year} (free CSV)`
  },
  "annual-survey": {
    label: "Annual survey",
    weight: 6,
    linkers: ["journalists", "niche", "bloggers"],
    title: (topic, year) => `${topic} survey ${year}`
  }
});

/** @type {[DataAssetType, RegExp][]} */
const INTENT_RULES = [
  ["calculator", /\b(?:cost of|costs? to|how much (?:does|do|is|are|to)|calculator|estimator?|estimate)\b/],
  ["price-index", /\b(?:prices?|pricing|price index|cheapest|most expensive)\b/],
  ["annual-survey", /\b(?:surveys?|polls?)\b/],
  [
    "benchmark-report",
    /\b(?:average|averages|benchmarks?|median|typical|rates?|reports?|trends?|forecasts?|state of)\b/
  ],
  ["map", /\b(?:maps?|by (?:state|city|country|county|region|area))\b/],
  ["dataset", /\b(?:datasets?|database|csv|list of)\b/],
  ["stats-page", /\b(?:statistics|stats|how many|data|facts|figures|percent(?:age)?|numbers|index)\b/]
];

const INTENT_WORDS = new Set(
  (
    "cost costs of to how much does do is are calculator estimator estimate prices price pricing index cheapest most " +
    "expensive survey surveys poll polls average averages benchmark benchmarks median typical rate rates report reports " +
    "trend trends forecast forecasts state map maps by city country county region area dataset datasets database csv " +
    "list statistics stats many data facts figures percent percentage numbers the a an in for and on per what us uk " +
    "global worldwide near me vs"
  ).split(" ")
);

const ASSET_PAGE =
  /\b(?:statistics|stats|report|survey|index|benchmarks?|calculator|map|dataset|data|trends|study|research)\b/i;

/** @param {unknown} value */
const num = (value) => {
  const number = Number(String(value ?? "").replace(/[^0-9.]/g, ""));
  return Number.isFinite(number) && number > 0 ? number : 0;
};
/** @param {number} value */
const round = (value) => (value >= 100 ? Math.round(value) : Math.round(value * 100) / 100);
/** @param {number | null | undefined} value */
const count = (value) => new Intl.NumberFormat("en-US").format(Math.round(value || 0));
/** @param {number} value @param {string} one @param {string} many */
const plural = (value, one, many) => `${count(value)} ${value === 1 ? one : many}`;
/** @param {unknown} text */
const capital = (text) => String(text || "").replace(/^\w/, (letter) => letter.toUpperCase());
/** @param {unknown} query
 * @returns {DataAssetType | ""} */
export function dataIntent(query) {
  const text = String(query || "").toLowerCase();
  if (LINK_SCHEME.test(text)) return "";
  return INTENT_RULES.find(([, rule]) => rule.test(text))?.[0] || "";
}

/** @param {unknown} query @param {string} [brand] */
export function queryTopic(query, brand = "") {
  return String(query || "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word && !INTENT_WORDS.has(word) && !/^(?:19|20)\d\d$/.test(word) && word !== brand)
    .slice(0, 5)
    .join(" ");
}

/** @param {unknown} text */
const tokens = (text) =>
  new Set(
    String(text || "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length > 2 && !INTENT_WORDS.has(word))
      .map((word) => word.replace(/(?:ies)$/, "y").replace(/s$/, ""))
  );
/** @param {unknown} a @param {unknown} b */
const overlaps = (a, b) => [...tokens(a)].some((word) => tokens(b).has(word));

/** @param {number[]} values */
function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** @param {AuditPage[] | null} [pages] @param {CityInput[] | null} [cities] */
export function siteDataFacts(pages = [], cities = []) {
  const seen = new Set();
  /** @type {PricePoint[]} */
  const products = [];
  /** @type {VerticalFacts["jobs"]} */
  const jobs = [];
  /** @type {VerticalFacts["recipes"]} */
  const recipes = [];
  /** @type {VerticalFacts["events"]} */
  const events = [];
  /** @type {Set<string>} */
  const places = new Set();
  /** @type {Record<string, number>} */
  const pageTypes = {};
  for (const page of pages || []) {
    const url = page.finalUrl || page.url || "";
    const type = classifyPage(url, page.rendered?.title || page.title || "");
    pageTypes[type] = (pageTypes[type] || 0) + 1;
    for (const product of page.storeFacts?.products || []) {
      const price = num(product.price);
      const key = product.sku || product.gtin || `${product.name}|${product.url || url}`;
      if (!product.name || !price || seen.has(key) || LINK_SCHEME.test(product.name)) continue;
      seen.add(key);
      products.push({
        name: product.name,
        price,
        currency: product.currency || "",
        category: String(product.category || "")
          .split(">")[0]
          .trim(),
        url: product.url || url
      });
    }
    /** @type {Partial<VerticalFacts>} */
    const facts = page.verticalFacts || {};
    jobs.push(...(facts.jobs || []).filter((job) => job.title));
    recipes.push(...(facts.recipes || []).filter((recipe) => recipe.name));
    events.push(...(facts.events || []).filter((event) => event.name));
    for (const name of page.localSchema?.areaServed || []) places.add(String(name).trim());
    for (const item of facts.lodging || []) if (item.name) places.add(item.name);
    for (const item of facts.restaurants || []) if (item.name) places.add(item.name);
  }
  for (const city of cities || []) {
    const name = typeof city === "string" ? city : city?.name || city?.city || "";
    if (name) places.add(String(name).trim());
  }
  return { products, jobs, recipes, events, places: [...places].filter(Boolean), pageTypes };
}

/** @param {PricePoint[]} products */
function priceGroups(products) {
  /** @type {Map<string, PricePoint[]>} */
  const groups = new Map();
  for (const product of products) {
    const key = product.category || "";
    const group = groups.get(key) || [];
    if (!groups.has(key)) groups.set(key, group);
    group.push(product);
  }
  const named = [...groups.entries()].filter(([key, rows]) => key && rows.length >= MIN_PRICE_POINTS);
  if (named.length) return named.map(([category, rows]) => ({ category, rows }));
  return products.length >= MIN_PRICE_POINTS ? [{ category: "", rows: products }] : [];
}

/** @param {PricePoint[]} rows */
function priceEvidence(rows) {
  const currency = rows.find((row) => row.currency)?.currency || "";
  const same = rows.filter((row) => (row.currency || "") === currency);
  const prices = same.map((row) => row.price);
  const unit = currency ? ` ${currency}` : "";
  return [
    `${plural(same.length, "price point", "price points")} in your product markup, from ${round(Math.min(...prices))} to ${round(Math.max(...prices))}${unit}, median ${round(median(prices))}${unit}`,
    `For example: ${same
      .slice(0, 3)
      .map((row) => `${row.name} (${round(row.price)}${unit})`)
      .join(", ")}`
  ];
}

/** @param {SiteDataFacts} facts @param {string} siteName */
function crawlSeeds(facts, siteName) {
  /** @type {AssetSeed[]} */
  const seeds = [];
  for (const group of priceGroups(facts.products)) {
    seeds.push({
      type: "price-index",
      topic: group.category || siteName,
      own: 30 + Math.min(20, group.rows.length),
      feeds: [{ source: "crawl", label: "Your product prices", evidence: priceEvidence(group.rows) }],
      outline: [
        "A table of every item with today's price, plus the median, low and high for each group",
        "What changed since the last edition, re-run from the same product markup each month or quarter",
        "Method: which items, which date and which currency, in two sentences",
        "A CSV download and an embeddable chart with a link back to the page",
        "The same URL for every edition, with the date in the heading"
      ]
    });
  }
  if (facts.jobs.length >= 3) {
    const paid = facts.jobs.filter((job) => job.salary).length;
    seeds.push({
      type: "benchmark-report",
      topic: `${siteName} salary`,
      own: 25 + Math.min(15, facts.jobs.length),
      feeds: [
        {
          source: "crawl",
          label: "Your job postings",
          evidence: [
            `${plural(facts.jobs.length, "job posting", "job postings")} in your markup, ${paid} with a salary`,
            `For example: ${facts.jobs
              .slice(0, 3)
              .map((job) => job.title)
              .join(", ")}`
          ]
        }
      ],
      linkers: ["careers"],
      outline: [
        "Pay ranges by role and seniority from the postings you publish",
        "How many roles are remote, hybrid or on site",
        "Which roles you hire for most, and how that moved since last year",
        "Method and sample size, then a CSV of the anonymised ranges"
      ]
    });
  }
  if (facts.recipes.length >= 5) {
    seeds.push({
      type: "dataset",
      topic: `${siteName} recipe`,
      own: 20 + Math.min(15, facts.recipes.length),
      feeds: [
        {
          source: "crawl",
          label: "Your recipes",
          evidence: [
            `${plural(facts.recipes.length, "recipe", "recipes")} with Recipe markup, like ${facts.recipes
              .slice(0, 3)
              .map((recipe) => recipe.name)
              .join(", ")}`
          ]
        }
      ],
      outline: [
        "One table of every recipe with cook time, servings, main ingredient and rating",
        "Headline numbers: the average cook time, the most used ingredients, the quickest dishes",
        "A free CSV download under an open licence that asks for a link as the credit",
        "A short note on how the data was collected"
      ]
    });
  }
  if (facts.events.length >= 3) {
    seeds.push({
      type: "dataset",
      topic: `${siteName} events`,
      own: 18 + Math.min(12, facts.events.length),
      feeds: [
        {
          source: "crawl",
          label: "Your events",
          evidence: [`${plural(facts.events.length, "event", "events")} with Event markup`]
        }
      ],
      outline: [
        "Every event of the year in one table: date, place, format, price",
        "Counts by month and by city, and how many are online",
        "A calendar file and CSV to download"
      ]
    });
  }
  const locationPages = facts.pageTypes.location || 0;
  if (facts.places.length >= 3 || locationPages >= 3) {
    seeds.push({
      type: "map",
      topic: siteName,
      title: `${siteName} ${facts.products.length ? "prices" : "data"} by area map`,
      own: 18 + Math.min(15, Math.max(facts.places.length, locationPages)),
      feeds: [
        {
          source: "crawl",
          label: "Your locations",
          evidence: [
            facts.places.length
              ? `${plural(facts.places.length, "place", "places")} in your markup and listing: ${facts.places.slice(0, 5).join(", ")}`
              : `${plural(locationPages, "location page", "location pages")} on your site`
          ]
        }
      ],
      linkers: ["local"],
      outline: [
        "An interactive map with one pin or shaded area per place you serve",
        "One number per place that only you have, like prices, wait times or how many jobs you did there",
        "A short write-up per area that local news can quote",
        "An embed code so local sites can show the map with a link back"
      ]
    });
  }
  return seeds;
}

/** @param {KeywordInputRow[] | null} rows @param {string} brand */
function querySeeds(rows, brand) {
  /** @type {Map<string, { type: DataAssetType, topic: string, rows: DemandRow[] }>} */
  const clusters = new Map();
  for (const row of rows || []) {
    const query = String(row.query || "").trim();
    const type = dataIntent(query);
    if (!type || isBrandQuery(query, brand)) continue;
    const topic = queryTopic(query, brand);
    if (!topic) continue;
    const key = `${type}|${[...tokens(topic)].sort().join(" ")}`;
    const cluster = clusters.get(key) || { type, topic, rows: [] };
    cluster.rows.push({
      query,
      impressions: num(row.impressions),
      clicks: num(row.clicks),
      position: Number(row.position) || null,
      page: row.pageUrl || row.page || "",
      volume: num(row.searchVolume || row.volume)
    });
    clusters.set(key, cluster);
  }
  return [...clusters.values()]
    .map((cluster) => {
      const sorted = cluster.rows.sort((a, b) => b.impressions - a.impressions || a.query.localeCompare(b.query));
      const impressions = sorted.reduce((sum, row) => sum + row.impressions, 0);
      const volume = Math.max(0, ...sorted.map((row) => row.volume));
      return { ...cluster, rows: sorted.slice(0, 5), impressions, volume };
    })
    .filter((cluster) => cluster.impressions >= MIN_QUERY_IMPRESSIONS || cluster.volume >= 50);
}

/** @param {CompetitorPageInput[] | null} [pages]
 * @returns {CompetitorAssetRow[]} */
function competitorRows(pages = []) {
  return (pages || [])
    .filter(
      /** @returns {page is CompetitorPageInput & { url: string }} */
      (page) => Boolean(page?.url) && num(page.refDomains) >= MIN_COMPETITOR_REF_DOMAINS
    )
    .filter((page) => ASSET_PAGE.test(`${pathOf(page.url).replace(/[-/_]/g, " ")} ${page.title || ""}`))
    .filter((page) => !LINK_SCHEME.test(`${page.url} ${page.title || ""}`))
    .map((page) => ({
      url: page.url,
      title: String(page.title || "").slice(0, 160),
      domain: registrableDomain(page.url),
      refDomains: num(page.refDomains),
      type: dataIntent(`${page.title || ""} ${pathOf(page.url).replace(/[-/_]/g, " ")}`) || "stats-page"
    }));
}

/** @param {DataAssetType} type @param {LinkerKey[]} [extra] */
const linkersFor = (type, extra = []) =>
  [...new Set([...extra, ...DATA_ASSET_TYPES[type].linkers])].map((key) => LINKERS[key]);

/** @param {DataAssetType} type @param {{ rows: { query: string }[] }} cluster */
function queryOutline(type, cluster) {
  const asked = cluster.rows
    .slice(0, 3)
    .map((row) => `"${row.query}"`)
    .join(", ");
  /** @type {Record<DataAssetType, string[]>} */
  const base = {
    "stats-page": [
      `The 10 numbers people search for, each a sentence a writer can quote: ${asked}`,
      "Where each number comes from (your own records first), the date range and the sample size",
      "One chart per section and a 'cite this page' line with the URL"
    ],
    "price-index": [
      `A price table that answers ${asked}`,
      "Median, low and high, and how they moved since the last edition",
      "A CSV download and an embeddable chart"
    ],
    "benchmark-report": [
      `The benchmark figures behind ${asked}, from your own customers, orders or jobs`,
      "Results split by size, region or segment, so each reader finds their own row",
      "A downloadable summary and charts others can embed with a credit link"
    ],
    calculator: [
      `A calculator that answers ${asked} with a range, not a single guess`,
      "The inputs that change the answer, and the real figures from your own work behind each default",
      "A short guide under the tool and an embed code with a credit link"
    ],
    map: [`A map that answers ${asked}`, "One figure per place, a ranked table under the map and an embed code"],
    dataset: [
      `The data behind ${asked} as a free CSV under an open licence that asks for a link as the credit`,
      "A preview table, a data dictionary and how it was collected"
    ],
    "annual-survey": [
      `Survey your customers or audience on what people search for: ${asked}`,
      "Ten to fifteen questions, a sample of at least a few hundred, results by segment",
      "Headline findings first, the full results as a PDF and CSV, repeated each year at the same URL"
    ]
  };
  return [...base[type], "Update it every year at the same URL and say when it was last updated"];
}

/** @param {DemandRow[]} rows */
function demandOf(rows) {
  return {
    impressions: rows.reduce((sum, row) => sum + row.impressions, 0),
    clicks: rows.reduce((sum, row) => sum + row.clicks, 0),
    volume: Math.max(0, ...rows.map((row) => row.volume)),
    queries: rows.slice(0, 5)
  };
}

/** @param {{ type: DataAssetType, demand: { impressions: number, volume: number }, competitorProof: { refDomains: number }[] }} idea
 * @param {number} ownPoints */
function scoreIdea(idea, ownPoints) {
  const demand = idea.demand.impressions ? Math.min(30, Math.round(Math.log10(idea.demand.impressions + 1) * 9)) : 0;
  const volume = idea.demand.volume ? Math.min(10, Math.round(Math.log10(idea.demand.volume + 1) * 3)) : 0;
  const proof = idea.competitorProof.reduce((sum, row) => sum + row.refDomains, 0);
  const competitor = proof ? Math.min(15, Math.round(Math.log2(proof + 1) * 2.5)) : 0;
  return Math.min(100, ownPoints + demand + volume + competitor + DATA_ASSET_TYPES[idea.type].weight);
}

/** @param {DataAssetInput} [input] */
export function buildDataAssetIdeas({
  site = "",
  pages = [],
  keywordRows = [],
  competitorPages = [],
  cities = [],
  now = Date.now()
} = {}) {
  const domain = registrableDomain(site);
  const brand = brandToken(domain);
  const year = new Date(now).getUTCFullYear();
  const siteName = capital(brand || domain.split(".")[0] || "your market");
  const facts = siteDataFacts(pages, cities);
  const queries = querySeeds(keywordRows, brand);
  const rivals = competitorRows(competitorPages);
  /** @type {AssetIdea[]} */
  const ideas = crawlSeeds(facts, siteName).map((seed) => ({ ...seed, rows: [] }));

  for (const cluster of queries) {
    const host = ideas.find(
      (idea) =>
        (idea.type === cluster.type || (idea.type === "price-index" && cluster.type === "calculator")) &&
        overlaps(idea.topic, cluster.topic)
    );
    if (host) {
      host.rows.push(...cluster.rows);
      continue;
    }
    ideas.push({
      type: cluster.type,
      topic: cluster.topic,
      own: 15,
      feeds: [],
      outline: queryOutline(cluster.type, cluster),
      rows: cluster.rows
    });
  }

  const ownQueries = (keywordRows || []).map((row) => String(row.query || "")).filter(Boolean);
  /** @type {Map<AssetIdea, CompetitorAssetRow[]>} */
  const proofFor = new Map();
  for (const rival of rivals) {
    const host =
      ideas.find((idea) => idea.type === rival.type && overlaps(idea.topic, rival.title || pathOf(rival.url))) ||
      ideas.find((idea) => overlaps(idea.topic, rival.title || pathOf(rival.url)));
    if (host) {
      const proof = proofFor.get(host) || [];
      if (!proofFor.has(host)) proofFor.set(host, proof);
      proof.push(rival);
      continue;
    }
    const related = ownQueries.filter(
      (query) => !isBrandQuery(query, brand) && overlaps(query, rival.title || pathOf(rival.url))
    );
    if (!related.length) continue;
    const topic = queryTopic(
      rival.title || pathOf(rival.url).replace(/[-/_]/g, " "),
      registrableDomain(rival.url).split(".")[0]
    );
    if (!topic) continue;
    /** @type {AssetIdea} */
    const seed = {
      type: rival.type,
      topic,
      own: 8,
      feeds: [],
      outline: queryOutline(rival.type, { rows: related.slice(0, 3).map((query) => ({ query })) }),
      rows: (keywordRows || [])
        .filter((row) => related.includes(String(row.query || "")))
        .map((row) => ({
          query: String(row.query || ""),
          impressions: num(row.impressions),
          clicks: num(row.clicks),
          position: Number(row.position) || null,
          page: row.pageUrl || "",
          volume: num(row.searchVolume || row.volume)
        }))
        .sort((a, b) => b.impressions - a.impressions)
    };
    ideas.push(seed);
    proofFor.set(seed, [rival]);
  }

  const built = ideas
    .map((idea) => {
      const rows = [...idea.rows].sort((a, b) => b.impressions - a.impressions || a.query.localeCompare(b.query));
      const demand = demandOf(rows);
      const proof = (proofFor.get(idea) || []).sort((a, b) => b.refDomains - a.refDomains).slice(0, 3);
      const feeds = [...idea.feeds];
      if (rows.length) {
        feeds.push({
          source: "search-console",
          label: "Your Search Console queries",
          evidence: rows
            .slice(0, 5)
            .map(
              (row) =>
                `"${row.query}": ${count(row.impressions)} ${forCount(row.impressions, "impression", "impressions")}${row.position ? `, position ${Math.round(row.position * 10) / 10}` : ""}`
            )
        });
      }
      if (demand.volume) {
        feeds.push({
          source: "keywords",
          label: "Keyword data",
          evidence: [
            `About ${count(demand.volume)} Google ${forCount(demand.volume, "search", "searches")} a month for the top query`
          ]
        });
      }
      const type = DATA_ASSET_TYPES[idea.type];
      const signal = demand.impressions
        ? `${count(demand.impressions)} Search Console ${forCount(demand.impressions, "impression", "impressions")} across ${plural(rows.length, "query", "queries")} like "${rows[0].query}"`
        : proof.length
          ? `${proof[0].domain}'s similar page earns links from ${count(proof[0].refDomains)} ${forCount(proof[0].refDomains, "site", "sites")}`
          : "No searches seen yet: the demand is from writers who need the numbers, so pitch it to them";
      const linkers = linkersFor(idea.type, idea.linkers || []);
      if (proof.length)
        linkers.unshift(
          `The ${count(proof[0].refDomains)} ${forCount(proof[0].refDomains, "site that links", "sites that link")} to ${proof[0].url}`
        );
      const result = {
        title: capital(idea.title ? `${idea.title} ${year}` : type.title(idea.topic, year)),
        type: idea.type,
        typeLabel: type.label,
        topic: idea.topic,
        feeds,
        demand,
        signal,
        competitorProof: proof.map(({ url, title, domain: rival, refDomains }) => ({
          url,
          title,
          domain: rival,
          refDomains
        })),
        linkers,
        outline: idea.outline,
        earnedLinksOnly: true
      };
      return { ...result, score: scoreIdea(result, idea.own) };
    })
    .filter((idea) => !LINK_SCHEME.test(`${idea.title} ${idea.topic}`))
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));

  const unique = [];
  const titles = new Set();
  for (const idea of built) {
    const key = idea.title.toLowerCase();
    if (titles.has(key)) continue;
    titles.add(key);
    unique.push({ id: `asset-${unique.length + 1}`, ...idea });
  }
  const ideasShown = unique.slice(0, DATA_ASSETS_SHOWN);
  return {
    status: ideasShown.length ? "ready" : "empty",
    site: domain,
    year,
    policy: EARNED_LINKS_POLICY,
    summary: {
      ideas: ideasShown.length,
      fromCrawl: ideasShown.filter((idea) => idea.feeds.some((feed) => feed.source === "crawl")).length,
      fromSearchConsole: ideasShown.filter((idea) => idea.feeds.some((feed) => feed.source === "search-console"))
        .length,
      withCompetitorProof: ideasShown.filter((idea) => idea.competitorProof.length).length
    },
    sources: {
      pricePoints: facts.products.length,
      jobs: facts.jobs.length,
      recipes: facts.recipes.length,
      events: facts.events.length,
      places: facts.places.length,
      dataQueries: queries.reduce((sum, cluster) => sum + cluster.rows.length, 0),
      competitorAssetPages: rivals.length
    },
    ideas: ideasShown
  };
}

/** @param {{ status?: string, ideas?: unknown[] } | null} [result] */
export function dataAssetsTeaser(result) {
  return {
    status: result?.status === "ready" ? "locked" : result?.status || "empty",
    found: result?.ideas?.length || 0,
    policy: EARNED_LINKS_POLICY
  };
}

/** @param {DataAssetReport} [report] @param {CompetitorPageInput[]} [competitorPages] @param {number} [now] */
export function reportDataAssetInput(report = {}, competitorPages = [], now = Date.now()) {
  return {
    site: report.url || report.origin || "",
    pages: report.pages || [],
    keywordRows: report.keywordRankAudit?.rows || [],
    cities: report.serviceCity?.cities || [],
    competitorPages,
    now
  };
}

/** @param {DataAssetPlaybook | null} [playbook]
 * @returns {CompetitorPageInput[]} */
export function playbookAssetPages(playbook) {
  if (playbook?.status !== "ready") return [];
  return [
    ...(playbook.competitors || []).flatMap((entry) => entry.topPages || []),
    ...(playbook.gaps || []).map((gap) => ({
      url: gap.references?.[0] || "",
      title: gap.workingTitle || gap.topic || "",
      refDomains: gap.refDomains
    }))
  ];
}
