/** @typedef {import("./audit/types").AuditFetcher} AuditFetcher */
/** @typedef {{ sitelinks?: Record<string, { title?: unknown }>, claims?: Record<string, { mainsnak?: { datavalue?: { value?: unknown } } }[]> }} WikidataEntity */
/** @typedef {{ checked?: boolean, item?: string } | null} WikidataLookup */
/** @typedef {{ found: false } | { found: true, title: string, subscribers: number | null, videos: number }} YoutubeStats */

import { forCount } from "./for-count.js";

const WIKIDATA_API = "https://www.wikidata.org/w/api.php";
const PAGEVIEWS_API = "https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article";
const YOUTUBE_CHANNELS_API = "https://www.googleapis.com/youtube/v3/channels";
const USER_AGENT = "SEOFixKit/1 (+https://seofixkit.com/bot)";
const DAY_MS = 86_400_000;

/** @type {Record<string, string>} */
const PROFILE_CLAIMS = {
  P2002: "x.com",
  P4264: "linkedin.com/company",
  P2013: "facebook.com",
  P2003: "instagram.com",
  P3984: "reddit.com/r",
  P2397: "youtube.com/channel",
  P2037: "github.com",
  P2088: "crunchbase.com/organization"
};

/** @type {[string, RegExp][]} */
const PROFILE_HOSTS = [
  ["X", /^(x|twitter)\.com\//],
  ["LinkedIn", /^linkedin\.com\/(company|school|showcase)\//],
  ["Facebook", /^facebook\.com\//],
  ["Instagram", /^instagram\.com\//],
  ["YouTube", /^youtube\.com\//],
  ["TikTok", /^tiktok\.com\//],
  ["GitHub", /^github\.com\//],
  ["Crunchbase", /^crunchbase\.com\//],
  ["Wikipedia", /^[a-z-]+\.wikipedia\.org\//],
  ["Wikidata", /^wikidata\.org\//],
  ["Reddit", /^reddit\.com\/r\//],
  ["Pinterest", /^pinterest\.[a-z.]+\//],
  ["Threads", /^threads\.(net|com)\//],
  ["Bluesky", /^bsky\.app\//],
  ["G2", /^g2\.com\//],
  ["Trustpilot", /^([a-z]{2}\.)?trustpilot\.com\//],
  ["Product Hunt", /^producthunt\.com\/(products|posts|@)/],
  ["DEV", /^dev\.to\/[\w-]+/],
  ["Indie Hackers", /^indiehackers\.com\/(product|@)/],
  ["Hacker News", /^news\.ycombinator\.com\/user/],
  ["Capterra", /^capterra\.[a-z.]+\/(p|software)\//],
  ["AlternativeTo", /^alternativeto\.net\/software\//],
  ["SaaSHub", /^saashub\.com\/[\w-]+/],
  ["BetaList", /^betalist\.com\/startups\//],
  ["Wellfound", /^(wellfound\.com|angel\.co)\/company\//],
  ["Medium", /^([\w-]+\.)?medium\.com(\/@|\/[\w-]+|$)/],
  ["Substack", /^[\w-]+\.substack\.com/],
  ["Hugging Face", /^huggingface\.co\/[\w-]+/],
  ["npm", /^npmjs\.com\/(package|org)\//],
  ["Chrome Web Store", /^(chromewebstore\.google\.com\/detail|chrome\.google\.com\/webstore\/detail)\//],
  ["App Store", /^apps\.apple\.com\//],
  ["Google Play", /^play\.google\.com\/store\/apps\//],
  ["Clutch", /^clutch\.co\/profile\//],
  ["Glassdoor", /^glassdoor\.[a-z.]+\/(overview|reviews)\//],
  ["Yelp", /^yelp\.[a-z.]+\/biz\//],
  ["Tripadvisor", /^tripadvisor\.[a-z.]+\//],
  ["Discord", /^discord\.(gg|com\/invite)\//],
  ["There's An AI For That", /^theresanaiforthat\.com\/ai\/[\w-]+/],
  ["Futurepedia", /^futurepedia\.io\/tool\/[\w-]+/],
  ["Toolify", /^toolify\.ai\/([a-z]{2}(-[a-z]{2})?\/)?tool\/[\w-]+/],
  ["Future Tools", /^futuretools\.io\/tools\/[\w-]+/],
  ["TopAI.tools", /^topai\.tools\/t\/[\w-]+/]
];

/** @type {[string, string, string[], string][]} */
const PROFILE_SUGGESTIONS = [
  [
    "LinkedIn",
    "https://www.linkedin.com/company/setup/new/",
    ["any"],
    "A company page is the profile AI assistants most often use to confirm who runs a business."
  ],
  [
    "Crunchbase",
    "https://www.crunchbase.com/",
    ["any"],
    "A free company profile that answer engines and journalists check for founders, location and funding."
  ],
  [
    "There's An AI For That",
    "https://theresanaiforthat.com/",
    ["ai"],
    "The biggest AI tool directory; people and assistants use it to find AI tools by task."
  ],
  [
    "Futurepedia",
    "https://www.futurepedia.io/",
    ["ai"],
    "A large AI tool directory with a free listing, reviews and category pages."
  ],
  ["X", "https://x.com/", ["any"], "A handle in your name, linked from your site, stops lookalikes taking it."],
  [
    "YouTube",
    "https://www.youtube.com/",
    ["any"],
    "AI answers often cite YouTube, and a channel adds a strong brand signal."
  ],
  [
    "Product Hunt",
    "https://www.producthunt.com/",
    ["software"],
    'A free product page with reviews that ranks for your brand name and "alternatives" searches.'
  ],
  ["G2", "https://www.g2.com/", ["software"], "Buyers and AI assistants lean on G2 reviews when comparing software."],
  [
    "Capterra",
    "https://www.capterra.com/",
    ["software"],
    'A free listing that ranks for category and "alternative to" searches.'
  ],
  [
    "AlternativeTo",
    "https://alternativeto.net/",
    ["software"],
    "Free listing shown when people search for an alternative to a better-known tool."
  ],
  [
    "SaaSHub",
    "https://www.saashub.com/",
    ["software"],
    "Free software directory page with alternatives and comparisons."
  ],
  [
    "GitHub",
    "https://github.com/",
    ["software"],
    "An organization page shows the code, docs or integrations behind the product."
  ],
  ["DEV", "https://dev.to/", ["software"], "A free developer blog profile; posts there are widely read and cited."],
  [
    "Indie Hackers",
    "https://www.indiehackers.com/",
    ["software"],
    "A free product page in a founder community that links back to you."
  ],
  ["Toolify", "https://www.toolify.ai/", ["ai"], "An AI tool directory with category rankings and a free listing."],
  [
    "Future Tools",
    "https://www.futuretools.io/",
    ["ai"],
    "A hand-picked AI tool directory with a free submission form."
  ],
  [
    "TopAI.tools",
    "https://topai.tools/",
    ["ai"],
    "A free AI tool directory searched by task, with alternatives pages."
  ],
  ["BetaList", "https://betalist.com/", ["software"], "Free launch listing for new startups."],
  ["Wellfound", "https://wellfound.com/", ["software"], "Free startup profile used by candidates and investors."],
  [
    "Trustpilot",
    "https://business.trustpilot.com/",
    ["store", "local"],
    "Free business profile for reviews that show up for your brand name."
  ],
  [
    "Yelp",
    "https://biz.yelp.com/",
    ["local"],
    "Free business page that maps, assistants and directories copy details from."
  ],
  [
    "Facebook",
    "https://www.facebook.com/pages/create",
    ["local", "store"],
    "A page with your hours and address that local results and assistants cross-check."
  ],
  [
    "Instagram",
    "https://www.instagram.com/",
    ["store"],
    "Shoppers check it before buying, and assistants use it to confirm a brand."
  ],
  [
    "Pinterest",
    "https://business.pinterest.com/",
    ["store"],
    "Product pins send shopping traffic and link back to product pages."
  ],
  [
    "TikTok",
    "https://www.tiktok.com/business/",
    ["store"],
    "Product discovery for shoppers, and a handle in your name."
  ]
];

const SOFTWARE_TYPES = /^(SoftwareApplication|WebApplication|MobileApplication|SoftwareSourceCode)$/i;
const STORE_TYPES = /^(Product|ProductGroup|Store|OnlineStore|OfferCatalog)$/i;

const AI_WORDS = /\b(artificial intelligence|GPTs?|LLMs?|machine learning|chatbots?|AI[- ]powered)\b/i;

/** @param {unknown} text */
const mentionsAi = (text) =>
  (Array.isArray(text) ? text : [text]).some(
    (value) => /\bA\.?I\b/.test(String(value || "")) || AI_WORDS.test(String(value || ""))
  );

/** @param {{ schemaTypes?: unknown[] | null, local?: boolean, text?: unknown }} [input] */
export function siteKind({ schemaTypes = [], local = false, text = [] } = {}) {
  const types = (schemaTypes || []).map((type) => String(type).replace(/^https?:\/\/schema\.org\//i, ""));
  if (types.some((type) => SOFTWARE_TYPES.test(type))) return mentionsAi(text) ? "ai" : "software";
  if (local) return "local";
  if (types.some((type) => STORE_TYPES.test(type))) return "store";
  return "any";
}

/** @param {string[]} [networks]
 * @param {string} [kind]
 * @param {number} [limit] */
export function missingProfiles(networks = [], kind = "any", limit = 6) {
  const have = new Set(networks);
  /** @param {string[]} kinds */
  const fits = (kinds) =>
    kinds.includes("any") || kinds.includes(kind) || (kind === "ai" && kinds.includes("software"));
  return PROFILE_SUGGESTIONS.filter(([network, , kinds]) => !have.has(network) && fits(kinds))
    .slice(0, limit)
    .map(([network, url, , why]) => ({ network, url, why }));
}

/** @param {AuditFetcher} fetchImpl
 * @param {string} url
 * @returns {Promise<unknown>} */
async function getJson(fetchImpl, url) {
  try {
    const response = await fetchImpl(url, {
      headers: { "user-agent": USER_AGENT, accept: "application/json" },
      signal: AbortSignal.timeout(5_000)
    });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

/** @param {WikidataEntity["claims"]} claims
 * @param {string} property */
const firstClaim = (claims, property) => {
  const value = claims?.[property]?.[0]?.mainsnak?.datavalue?.value;
  return typeof value === "string" ? value.slice(0, 120) : "";
};

/** @param {unknown} input a Wikidata entity from wbgetentities */
export function wikidataDetails(input) {
  if (!input || typeof input !== "object") return null;
  const entity = /** @type {WikidataEntity} */ (input);
  const sitelinks = Object.keys(entity.sitelinks || {}).filter(
    (key) => /^[a-z_]+wiki$/.test(key) && key !== "commonswiki"
  );
  const english = entity.sitelinks?.enwiki?.title;
  const firstWiki = sitelinks[0];
  const wikipedia = english
    ? { lang: "en", title: String(english) }
    : firstWiki
      ? {
          lang: firstWiki.replace(/wiki$/, "").replace(/_/g, "-"),
          title: String(/** @type {Record<string, { title?: unknown }>} */ (entity.sitelinks)[firstWiki].title)
        }
      : null;
  const profiles = Object.entries(PROFILE_CLAIMS)
    .map(([property, prefix]) => {
      const value = firstClaim(entity.claims, property);
      return value ? `${prefix}/${value}` : "";
    })
    .filter(Boolean);
  return {
    wikipediaLanguages: sitelinks.length,
    wikipedia,
    youtubeChannelId: /^UC[\w-]{22}$/.test(firstClaim(entity.claims, "P2397"))
      ? firstClaim(entity.claims, "P2397")
      : "",
    profiles
  };
}

/** @param {AuditFetcher} fetchImpl
 * @param {string} item a Wikidata item id such as Q42 */
export async function lookupWikidataDetails(fetchImpl, item) {
  if (!/^Q\d+$/.test(String(item || ""))) return null;
  const params = new URLSearchParams({ action: "wbgetentities", ids: item, props: "sitelinks|claims", format: "json" });
  const data = /** @type {{ entities?: Record<string, unknown> } | null} */ (
    await getJson(fetchImpl, `${WIKIDATA_API}?${params}`)
  );
  return wikidataDetails(data?.entities?.[item]);
}

/** @param {number} time */
const ymd = (time) => new Date(time).toISOString().slice(0, 10).replace(/-/g, "");

/** @param {AuditFetcher} fetchImpl
 * @param {{ lang: string, title: string } | null | undefined} wikipedia
 * @param {number} [now] */
export async function wikipediaViews(fetchImpl, wikipedia, now = Date.now()) {
  if (!wikipedia?.title || !/^[a-z-]{2,12}$/.test(wikipedia.lang)) return null;
  const title = encodeURIComponent(wikipedia.title.replace(/ /g, "_"));
  const url = `${PAGEVIEWS_API}/${wikipedia.lang}.wikipedia/all-access/user/${title}/daily/${ymd(now - 31 * DAY_MS)}/${ymd(now - DAY_MS)}`;
  const data = /** @type {{ items?: unknown } | null} */ (await getJson(fetchImpl, url));
  if (!Array.isArray(data?.items)) return null;
  return /** @type {({ views?: unknown } | null)[]} */ (data.items).reduce(
    (sum, row) => sum + (Number(row?.views) || 0),
    0
  );
}

/** @param {unknown[]} [profiles] */
export function youtubeHandle(profiles = []) {
  for (const profile of profiles) {
    const match = String(profile).match(/^youtube\.com\/@([\w.-]{3,30})$/i);
    if (match) return match[1];
  }
  return "";
}

/** @param {AuditFetcher} fetchImpl
 * @param {{ channelId?: string, handle?: string }} [channel]
 * @param {string} [apiKey]
 * @returns {Promise<YoutubeStats | null>} */
export async function youtubeChannelStats(fetchImpl, { channelId = "", handle = "" } = {}, apiKey = "") {
  if (!apiKey || (!channelId && !handle)) return null;
  const params = new URLSearchParams({ part: "statistics,snippet", key: apiKey });
  if (channelId) params.set("id", channelId);
  else params.set("forHandle", `@${handle}`);
  const data =
    /** @type {{ items?: { snippet?: { title?: unknown }, statistics?: { hiddenSubscriberCount?: boolean, subscriberCount?: unknown, videoCount?: unknown } }[] } | null} */ (
      await getJson(fetchImpl, `${YOUTUBE_CHANNELS_API}?${params}`)
    );
  const channel = data?.items?.[0];
  if (!channel) return { found: false };
  const stats = channel.statistics || {};
  return {
    found: true,
    title: String(channel.snippet?.title || "").slice(0, 120),
    subscribers: stats.hiddenSubscriberCount ? null : Number(stats.subscriberCount) || 0,
    videos: Number(stats.videoCount) || 0
  };
}

/** @param {unknown[]} [profiles] */
export function profileNetworks(profiles = []) {
  const found = new Set();
  for (const profile of profiles) {
    const network = PROFILE_HOSTS.find(([, pattern]) => pattern.test(String(profile).toLowerCase()))?.[0];
    if (network) found.add(network);
  }
  return [...found].sort();
}

/** @param {number} value
 * @param {[number, number][]} steps */
const tier = (value, steps) => steps.reduce((points, [min, award]) => (value >= min ? award : points), 0);

/** @param {{ wikidata?: WikidataLookup, details?: ReturnType<typeof wikidataDetails>, views?: number | null, youtube?: YoutubeStats | null, profiles?: unknown[], kind?: string }} [input] */
export function brandAuthority({
  wikidata = null,
  details = null,
  views = null,
  youtube = null,
  profiles = [],
  kind = "any"
} = {}) {
  if (!wikidata?.checked) return null;
  const networks = profileNetworks([...profiles, ...(details?.profiles || [])]);
  const signals = [
    {
      key: "wikidata",
      label: "Wikidata item lists your site",
      max: 15,
      points: wikidata.item ? 15 : 0,
      detail: wikidata.item ? `Item ${wikidata.item}` : "No item has your domain as its official website."
    },
    {
      key: "wikipedia",
      label: "Wikipedia article",
      max: 20,
      points: details?.wikipedia ? 20 : 0,
      detail: details?.wikipedia
        ? `${details.wikipedia.title} (${details.wikipedia.lang}.wikipedia.org)`
        : "No Wikipedia article is linked from your Wikidata item."
    },
    {
      key: "languages",
      label: "Wikipedia languages",
      max: 10,
      points: Math.min(10, Math.max(0, (details?.wikipediaLanguages || 0) - 1) * 2),
      detail: `${details?.wikipediaLanguages || 0} language${details?.wikipediaLanguages === 1 ? "" : "s"}`
    },
    {
      key: "views",
      label: "Wikipedia readers, last 30 days",
      max: 15,
      points: tier(views || 0, [
        [100, 5],
        [1000, 10],
        [10000, 15]
      ]),
      detail: views === null ? "Not measured" : `${views.toLocaleString("en-US")} ${forCount(views, "view", "views")}`
    },
    {
      key: "profiles",
      label: "Official profiles linked (sameAs or Wikidata)",
      max: 15,
      points: Math.min(15, networks.length * 3),
      detail: networks.length ? networks.join(", ") : "No profiles linked from Organization schema or Wikidata."
    },
    {
      key: "youtube",
      label: "YouTube channel",
      max: 25,
      points: youtube?.found
        ? 10 +
          tier(youtube.subscribers || 0, [
            [1000, 5],
            [10000, 10],
            [100000, 15]
          ])
        : 0,
      detail: youtube?.found
        ? `${youtube.title}${youtube.subscribers === null ? ", subscribers hidden" : `, ${youtube.subscribers.toLocaleString("en-US")} ${forCount(youtube.subscribers, "subscriber", "subscribers")}`}`
        : youtube
          ? "The linked channel was not found."
          : "No channel linked, or YouTube isn't connected."
    }
  ];
  const measured = signals.filter((signal) => signal.key !== "youtube" || youtube);
  const max = measured.reduce((sum, signal) => sum + signal.max, 0);
  const points = measured.reduce((sum, signal) => sum + signal.points, 0);
  return {
    score: max ? Math.round((points / max) * 100) : 0,
    networks,
    kind,
    missing: missingProfiles(networks, kind),
    signals,
    next: signals
      .filter((signal) => signal.points < signal.max && (signal.key !== "youtube" || youtube))
      .sort((a, b) => b.max - b.points - (a.max - a.points))
      .slice(0, 3)
      .map((signal) => signal.key)
  };
}

/** @param {AuditFetcher} fetchImpl
 * @param {{ wikidata?: WikidataLookup, profiles?: unknown[], youtubeApiKey?: string, now?: number, kind?: string }} [input] */
export async function lookupBrandAuthority(
  fetchImpl,
  { wikidata = null, profiles = [], youtubeApiKey = "", now = Date.now(), kind = "any" } = {}
) {
  if (!wikidata?.checked) return null;
  const details = wikidata.item ? await lookupWikidataDetails(fetchImpl, wikidata.item) : null;
  const handle = youtubeHandle(profiles);
  const [views, youtube] = await Promise.all([
    details?.wikipedia ? wikipediaViews(fetchImpl, details.wikipedia, now) : null,
    youtubeChannelStats(fetchImpl, { channelId: details?.youtubeChannelId || "", handle }, youtubeApiKey)
  ]);
  return brandAuthority({ wikidata, details, views, youtube, profiles, kind });
}
