const WIKIDATA_API = "https://www.wikidata.org/w/api.php";
const PAGEVIEWS_API = "https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article";
const YOUTUBE_CHANNELS_API = "https://www.googleapis.com/youtube/v3/channels";
const USER_AGENT = "SEOFixKit/1 (+https://seofixkit.com/bot)";
const DAY_MS = 86_400_000;

const PROFILE_CLAIMS = {
  P2002: "x.com",
  P4264: "linkedin.com/company",
  P2013: "facebook.com",
  P2003: "instagram.com",
  P3984: "reddit.com/r",
  P2397: "youtube.com/channel"
};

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
  ["Trustpilot", /^trustpilot\.com\//]
];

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

const firstClaim = (claims, property) => {
  const value = claims?.[property]?.[0]?.mainsnak?.datavalue?.value;
  return typeof value === "string" ? value.slice(0, 120) : "";
};

export function wikidataDetails(entity) {
  if (!entity || typeof entity !== "object") return null;
  const sitelinks = Object.keys(entity.sitelinks || {}).filter(
    (key) => /^[a-z_]+wiki$/.test(key) && key !== "commonswiki"
  );
  const english = entity.sitelinks?.enwiki?.title;
  const firstWiki = sitelinks[0];
  const wikipedia = english
    ? { lang: "en", title: String(english) }
    : firstWiki
      ? { lang: firstWiki.replace(/wiki$/, "").replace(/_/g, "-"), title: String(entity.sitelinks[firstWiki].title) }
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

export async function lookupWikidataDetails(fetchImpl, item) {
  if (!/^Q\d+$/.test(String(item || ""))) return null;
  const params = new URLSearchParams({ action: "wbgetentities", ids: item, props: "sitelinks|claims", format: "json" });
  const data = await getJson(fetchImpl, `${WIKIDATA_API}?${params}`);
  return wikidataDetails(data?.entities?.[item]);
}

const ymd = (time) => new Date(time).toISOString().slice(0, 10).replace(/-/g, "");

export async function wikipediaViews(fetchImpl, wikipedia, now = Date.now()) {
  if (!wikipedia?.title || !/^[a-z-]{2,12}$/.test(wikipedia.lang)) return null;
  const title = encodeURIComponent(wikipedia.title.replace(/ /g, "_"));
  const url = `${PAGEVIEWS_API}/${wikipedia.lang}.wikipedia/all-access/user/${title}/daily/${ymd(now - 31 * DAY_MS)}/${ymd(now - DAY_MS)}`;
  const data = await getJson(fetchImpl, url);
  if (!Array.isArray(data?.items)) return null;
  return data.items.reduce((sum, row) => sum + (Number(row?.views) || 0), 0);
}

export function youtubeHandle(profiles = []) {
  for (const profile of profiles) {
    const match = String(profile).match(/^youtube\.com\/@([\w.-]{3,30})$/i);
    if (match) return match[1];
  }
  return "";
}

export async function youtubeChannelStats(fetchImpl, { channelId = "", handle = "" } = {}, apiKey = "") {
  if (!apiKey || (!channelId && !handle)) return null;
  const params = new URLSearchParams({ part: "statistics,snippet", key: apiKey });
  if (channelId) params.set("id", channelId);
  else params.set("forHandle", `@${handle}`);
  const data = await getJson(fetchImpl, `${YOUTUBE_CHANNELS_API}?${params}`);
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

export function profileNetworks(profiles = []) {
  const found = new Set();
  for (const profile of profiles) {
    const network = PROFILE_HOSTS.find(([, pattern]) => pattern.test(String(profile).toLowerCase()))?.[0];
    if (network) found.add(network);
  }
  return [...found].sort();
}

const tier = (value, steps) => steps.reduce((points, [min, award]) => (value >= min ? award : points), 0);

export function brandAuthority({ wikidata = null, details = null, views = null, youtube = null, profiles = [] } = {}) {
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
      detail: views === null ? "Not measured" : `${views.toLocaleString("en-US")} views`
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
        ? `${youtube.title}${youtube.subscribers === null ? ", subscribers hidden" : `, ${youtube.subscribers.toLocaleString("en-US")} subscribers`}`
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
    signals,
    next: signals
      .filter((signal) => signal.points < signal.max && (signal.key !== "youtube" || youtube))
      .sort((a, b) => b.max - b.points - (a.max - a.points))
      .slice(0, 3)
      .map((signal) => signal.key)
  };
}

export async function lookupBrandAuthority(
  fetchImpl,
  { wikidata = null, profiles = [], youtubeApiKey = "", now = Date.now() } = {}
) {
  if (!wikidata?.checked) return null;
  const details = wikidata.item ? await lookupWikidataDetails(fetchImpl, wikidata.item) : null;
  const handle = youtubeHandle(profiles);
  const [views, youtube] = await Promise.all([
    details?.wikipedia ? wikipediaViews(fetchImpl, details.wikipedia, now) : null,
    youtubeChannelStats(fetchImpl, { channelId: details?.youtubeChannelId || "", handle }, youtubeApiKey)
  ]);
  return brandAuthority({ wikidata, details, views, youtube, profiles });
}
