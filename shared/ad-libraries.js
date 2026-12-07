import { registrableDomain } from "./link-graph.js";

export const CHATGPT_ADS_COST_USD = 0.004;
export const CHATGPT_ADS_KEYWORDS = 5;
export const AD_LIBRARY_ROWS = 25;
export const META_GRAPH_VERSION = "v23.0";

const DSA_COUNTRIES = new Set(
  "at be bg hr cy cz dk ee fi fr de gr hu ie it lv lt lu mt nl pl pt ro sk si es se is li no".split(" ")
);
const FALLBACK_COUNTRIES = ["DE", "FR", "ES", "IT", "NL", "IE"];

const text = (value, max) =>
  String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

const list = (value) => (Array.isArray(value) ? value : []);

function httpsUrl(value) {
  const raw = String(value || "").trim();
  return /^https:\/\/[^\s"'<>]+$/i.test(raw) ? raw.slice(0, 500) : "";
}

function day(value) {
  const raw = String(value ?? "").trim();
  const dashed = raw.match(/^(\d{4})-?(\d{2})-?(\d{2})/);
  return dashed ? `${dashed[1]}-${dashed[2]}-${dashed[3]}` : "";
}

export const brandOf = (domain) => String(domain || "").split(".")[0];

const squash = (value) =>
  String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

export function libraryCountries(market) {
  const code = String(market || "").toLowerCase();
  if (DSA_COUNTRIES.has(code)) return { countries: [code.toUpperCase()], euOnly: false };
  return { countries: FALLBACK_COUNTRIES, euOnly: true };
}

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

function belongsTo(domain, names, captions) {
  const brand = squash(brandOf(domain));
  if (!brand) return false;
  if (captions.some((caption) => squash(caption).includes(squash(domain)) || squash(caption) === brand)) return true;
  return names.some((name) => squash(name) === brand);
}

export function parseMetaAds(payload, domain, now = Date.now()) {
  const ads = [];
  for (const row of list(payload?.data)) {
    const id = text(row?.id, 40);
    if (!id) continue;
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

export function tiktokAdQuery(domain, countries, now = Date.now()) {
  const max = new Date(now).toISOString().slice(0, 10).replaceAll("-", "");
  const min = new Date(now - 365 * 86_400_000).toISOString().slice(0, 10).replaceAll("-", "");
  return {
    filters: { ad_published_date_range: { min, max }, country_code: countries[0] },
    search_term: brandOf(domain),
    max_count: AD_LIBRARY_ROWS
  };
}

export const TIKTOK_AD_FIELDS =
  "ad.id,ad.first_shown_date,ad.last_shown_date,ad.status,ad.videos,ad.image_urls,ad.reach,advertiser.business_id,advertiser.business_name,advertiser.paid_for_by";

export function parseTiktokAds(payload, domain) {
  const brand = squash(brandOf(domain));
  const ads = [];
  for (const row of list(payload?.data?.ads)) {
    const ad = row?.ad || {};
    const advertiser = text(row?.advertiser?.business_name || row?.advertiser?.paid_for_by, 120);
    const id = text(ad.id, 40);
    if (!id || !brand || !squash(advertiser).includes(brand)) continue;
    ads.push({
      id,
      advertiser,
      firstShown: day(ad.first_shown_date),
      lastShown: day(ad.last_shown_date),
      active: String(ad.status || "").toLowerCase() === "active",
      reach: Number(ad.reach?.unique_users_seen) || null,
      videoUrl: httpsUrl(list(ad.videos)[0]?.url),
      imageUrl: httpsUrl(list(ad.image_urls)[0])
    });
  }
  return ads.sort((a, b) => b.lastShown.localeCompare(a.lastShown));
}

export function parseChatgptAds(payload) {
  const result = payload?.tasks?.[0]?.result?.[0];
  const ads = [];
  for (const item of list(result?.items)) {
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

export function chatgptAdRollup(sightings, own) {
  const byDomain = new Map();
  for (const sighting of list(sightings))
    for (const ad of list(sighting.ads)) {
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
