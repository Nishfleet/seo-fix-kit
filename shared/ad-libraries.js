import { registrableDomain } from "./link-graph.js";

export const CHATGPT_ADS_COST_USD = 0.004;
export const CHATGPT_ADS_KEYWORDS = 5;
export const AD_LIBRARY_ROWS = 25;
export const META_GRAPH_VERSION = "v23.0";

const DSA_COUNTRIES = new Set(
  "at be bg hr cy cz dk ee fi fr de gr hu ie it lv lt lu mt nl pl pt ro sk si es se is li no".split(" ")
);
const TIKTOK_COUNTRIES = new Set([...DSA_COUNTRIES, "ch", "gb"]);
const FALLBACK_COUNTRIES = ["DE", "FR", "ES", "IT", "NL", "IE"];

/** @description A Meta Ad Library, ScrapeCreators or TikTok library ad; which fields arrive depends on the source.
 * @typedef {{
 *   id?: unknown, ad_creative_link_captions?: unknown, page_name?: unknown, ad_delivery_start_time?: unknown,
 *   ad_delivery_stop_time?: unknown, ad_creative_bodies?: unknown, ad_creative_link_titles?: unknown,
 *   publisher_platforms?: unknown, ad_snapshot_url?: unknown, ad_archive_id?: unknown,
 *   snapshot?: { page_name?: unknown, body?: { text?: unknown } | null, title?: unknown, cards?: unknown } | null,
 *   start_date?: unknown, end_date?: unknown, publisher_platform?: unknown, is_active?: unknown, name?: unknown,
 *   advertiser_name?: unknown, last_shown_date?: unknown, first_shown_date?: unknown, estimated_audience?: unknown,
 *   url?: unknown
 * }} LibraryAd
 */
/** @typedef {{ page_id?: unknown, page_is_deleted?: unknown, name?: unknown, ig_followers?: unknown }} MetaPage */
/** @typedef {{ type?: unknown, url?: unknown, domain?: unknown, title?: unknown, snippet?: unknown, is_rendered?: unknown, advertiser?: { url?: unknown, name?: unknown } | null }} ChatgptItem */
/** @typedef {{ keyword: string, ads?: ReturnType<typeof parseChatgptAds> | null }} AdSighting */

/** @param {unknown} value @param {number} max */
const text = (value, max) =>
  String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

/** @param {unknown} value @returns {unknown[]} */
const list = (value) => (Array.isArray(value) ? value : []);

/** @param {unknown} value */
function httpsUrl(value) {
  const raw = String(value || "").trim();
  return /^https:\/\/[^\s"'<>]+$/i.test(raw) ? raw.slice(0, 500) : "";
}

/** @param {unknown} value */
function day(value) {
  const raw = String(value ?? "").trim();
  const dashed = raw.match(/^(\d{4})-?(\d{2})-?(\d{2})/);
  return dashed ? `${dashed[1]}-${dashed[2]}-${dashed[3]}` : "";
}

/** @param {unknown} domain */
export const brandOf = (domain) => String(domain || "").split(".")[0];

/** @param {unknown} value */
const squash = (value) =>
  String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

/** @param {unknown} market */
export function libraryCountries(market) {
  const code = String(market || "").toLowerCase();
  if (DSA_COUNTRIES.has(code)) return { countries: [code.toUpperCase()], euOnly: false };
  return { countries: FALLBACK_COUNTRIES, euOnly: true };
}

/** @param {unknown} market */
export function tiktokRegion(market) {
  const code = String(market || "").toLowerCase();
  const country = code === "uk" ? "gb" : code;
  return TIKTOK_COUNTRIES.has(country) ? country.toUpperCase() : "";
}

export const TIKTOK_OUTSIDE_LIBRARY =
  "TikTok publishes only ads shown in Europe, Switzerland and the UK, so there are none to check for this site's country.";

/** @param {string} domain @param {string[]} countries @param {string} token */
export function metaArchiveQuery(domain, countries, token) {
  const params = new URLSearchParams({
    access_token: token,
    search_terms: brandOf(domain),
    ad_reached_countries: JSON.stringify(countries),
    ad_type: "ALL",
    ad_active_status: "ALL",
    limit: String(AD_LIBRARY_ROWS),
    fields: [
      "id",
      "page_id",
      "page_name",
      "ad_creative_bodies",
      "ad_creative_link_titles",
      "ad_creative_link_captions",
      "ad_delivery_start_time",
      "ad_delivery_stop_time",
      "ad_snapshot_url",
      "publisher_platforms"
    ].join(",")
  });
  return `https://graph.facebook.com/${META_GRAPH_VERSION}/ads_archive?${params}`;
}

/** @param {string} domain @param {string[]} names @param {string[]} captions */
function belongsTo(domain, names, captions) {
  const brand = squash(brandOf(domain));
  if (!brand) return false;
  if (captions.some((caption) => squash(caption).includes(squash(domain)) || squash(caption) === brand)) return true;
  return names.some((name) => squash(name) === brand);
}

/** @param {{ data?: unknown } | null | undefined} payload @param {string} domain @param {number} [now] */
export function parseMetaAds(payload, domain, now = Date.now()) {
  const ads = [];
  for (const row of /** @type {(LibraryAd | null)[]} @description provider rows, every field optional */ (
    list(payload?.data)
  )) {
    const id = text(row?.id, 40);
    if (!row || !id) continue;
    const captions = list(row.ad_creative_link_captions).map((value) => text(value, 120));
    const page = text(row.page_name, 120);
    if (!belongsTo(domain, [page], captions)) continue;
    const started = day(row.ad_delivery_start_time);
    const stopped = day(row.ad_delivery_stop_time);
    ads.push({
      id,
      page,
      body: text(list(row.ad_creative_bodies)[0], 400),
      title: text(list(row.ad_creative_link_titles)[0], 120),
      platforms: list(row.publisher_platforms)
        .map((value) => text(value, 30).toLowerCase())
        .slice(0, 6),
      started,
      stopped,
      active: Boolean(started) && (!stopped || Date.parse(stopped) >= now - 86_400_000),
      snapshotUrl: httpsUrl(row.ad_snapshot_url)
    });
  }
  return ads.sort((a, b) => b.started.localeCompare(a.started));
}

export const SCRAPECREATORS_COST_USD = 0.002;
export const SCRAPECREATORS_BASE = "https://api.scrapecreators.com";

/** @param {string} domain */
export const scMetaCompaniesUrl = (domain) =>
  `${SCRAPECREATORS_BASE}/v1/facebook/adLibrary/search/companies?${new URLSearchParams({ query: brandOf(domain) })}`;

/** @param {string} pageId @param {string} [country] */
export const scMetaAdsUrl = (pageId, country) =>
  `${SCRAPECREATORS_BASE}/v1/facebook/adLibrary/company/ads?${new URLSearchParams({
    pageId,
    trim: "true",
    ...(country ? { country } : {})
  })}`;

/** @param {string} domain @param {string} [region] */
export const scTiktokAdsUrl = (domain, region) =>
  `${SCRAPECREATORS_BASE}/v1/tiktok/ad-library/search?${new URLSearchParams({
    advertiser_name: brandOf(domain),
    ...(region ? { region } : {})
  })}`;

/** @param {unknown} value */
function epochDay(value) {
  if (value === null || value === undefined || value === "") return "";
  const number = Number(value);
  if (Number.isFinite(number) && number > 0) {
    const ms = number < 1e12 ? number * 1000 : number;
    return new Date(ms).toISOString().slice(0, 10);
  }
  return day(value);
}

/** @param {{ searchResults?: unknown } | null | undefined} payload @param {string} domain */
export function pickMetaPage(payload, domain) {
  const brand = squash(brandOf(domain));
  const pages = /** @type {(MetaPage | null)[]} @description provider rows, every field optional */ (
    list(payload?.searchResults)
  )
    .filter((row) => row !== null && row !== undefined)
    .filter((row) => row.page_id && !row.page_is_deleted)
    .map((row) => {
      const name = squash(row.name);
      return { row, rank: name === brand ? 0 : brand && name.includes(brand) ? 1 : 2 };
    })
    .filter((entry) => entry.rank < 2)
    .sort((a, b) => a.rank - b.rank || (Number(b.row.ig_followers) || 0) - (Number(a.row.ig_followers) || 0));
  const best = pages[0]?.row;
  return best ? { id: text(best.page_id, 40), name: text(best.name, 120) } : null;
}

/** @param {{ results?: unknown } | null | undefined} payload
 * @param {{ name?: unknown } | null | undefined} page
 * @param {number} [now]
 */
export function parseScMetaAds(payload, page, now = Date.now()) {
  const ads = [];
  for (const row of /** @type {(LibraryAd | null)[]} @description provider rows, every field optional */ (
    list(payload?.results)
  )) {
    const id = text(row?.ad_archive_id, 40);
    if (!row || !id) continue;
    const snapshot = row.snapshot || {};
    const started = epochDay(row.start_date);
    const stopped = epochDay(row.end_date);
    ads.push({
      id,
      page: text(snapshot.page_name || page?.name, 120),
      body: text(snapshot.body?.text, 400),
      title: text(
        snapshot.title ||
          /** @type {{ title?: unknown } | null | undefined} @description first card, if any */ (
            list(snapshot.cards)[0]
          )?.title,
        120
      ),
      platforms: list(row.publisher_platform)
        .map((value) => text(value, 30).toLowerCase())
        .slice(0, 6),
      started,
      stopped,
      active:
        typeof row.is_active === "boolean"
          ? row.is_active
          : Boolean(started) && (!stopped || Date.parse(stopped) >= now - 86_400_000),
      snapshotUrl: `https://www.facebook.com/ads/library/?id=${encodeURIComponent(id)}`
    });
  }
  return ads.sort((a, b) => b.started.localeCompare(a.started)).slice(0, AD_LIBRARY_ROWS);
}

/** @param {{ ads?: unknown } | null | undefined} payload @param {string} domain @param {number} [now] */
export function parseScTiktokAds(payload, domain, now = Date.now()) {
  const brand = squash(brandOf(domain));
  const ads = [];
  for (const row of /** @type {(LibraryAd | null)[]} @description provider rows, every field optional */ (
    list(payload?.ads)
  )) {
    const id = text(row?.id, 40);
    const advertiser = text(row?.name || row?.advertiser_name, 120);
    if (!row || !id || !brand || !squash(advertiser).includes(brand)) continue;
    const lastShown = epochDay(row.last_shown_date);
    ads.push({
      id,
      advertiser,
      firstShown: epochDay(row.first_shown_date),
      lastShown,
      active: Boolean(lastShown) && now - Date.parse(lastShown) <= 7 * 86_400_000,
      reach: text(row.estimated_audience, 40) || null,
      videoUrl: httpsUrl(row.url)
    });
  }
  return ads.sort((a, b) => b.lastShown.localeCompare(a.lastShown)).slice(0, AD_LIBRARY_ROWS);
}

/** @param {{ tasks?: ({ result?: ({ items?: unknown } | null)[] | null } | null)[] | null } | null | undefined} payload */
export function parseChatgptAds(payload) {
  const result = payload?.tasks?.[0]?.result?.[0];
  const ads = [];
  for (const item of /** @type {(ChatgptItem | null)[]} @description provider items, every field optional */ (
    list(result?.items)
  )) {
    if (item?.type !== "chat_gpt_ad") continue;
    const url = httpsUrl(item.url) || httpsUrl(item.advertiser?.url);
    const domain = registrableDomain(url || (item.domain ? `https://${item.domain}/` : ""));
    if (!domain) continue;
    ads.push({
      domain,
      advertiser: text(item.advertiser?.name, 120),
      title: text(item.title, 160),
      snippet: text(item.snippet, 300),
      url,
      rendered: item.is_rendered !== false
    });
  }
  return ads;
}

/** @param {AdSighting[] | null | undefined} sightings @param {unknown} [own] */
export function chatgptAdRollup(sightings, own) {
  /** @type {Map<string, { domain: string, advertiser: string, keywords: Set<string>, own: boolean }>} */
  const byDomain = new Map();
  for (const sighting of /** @type {AdSighting[]} @description a list or nothing */ (list(sightings)))
    for (const ad of /** @type {ReturnType<typeof parseChatgptAds>} @description ads parsed earlier */ (
      list(sighting.ads)
    )) {
      const entry = byDomain.get(ad.domain) || {
        domain: ad.domain,
        advertiser: ad.advertiser,
        keywords: new Set(),
        own: ad.domain === own
      };
      entry.keywords.add(sighting.keyword);
      byDomain.set(ad.domain, entry);
    }
  return [...byDomain.values()]
    .map((entry) => ({ ...entry, keywords: [...entry.keywords], keywordCount: entry.keywords.size }))
    .sort((a, b) => b.keywordCount - a.keywordCount || a.domain.localeCompare(b.domain));
}
