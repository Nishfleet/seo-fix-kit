import { registrableDomain } from "./link-graph.js";

export const ADS_TRANSPARENCY_COST_USD = 0.002;
export const ADS_TRANSPARENCY_ROWS = 40;
export const SERP_ADS_KEPT = 6;
export const AD_RIVALS_SHOWN = 12;

const DAY_MS = 86_400_000;
const ACTIVE_DAYS = 7;
const FORMATS = new Set(["text", "image", "video"]);

const text = (value, max) =>
  String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

const list = (value) => (Array.isArray(value) ? value : []);

const activeAt = (lastShown, now) => Boolean(lastShown) && now - Date.parse(lastShown) <= ACTIVE_DAYS * DAY_MS;

function httpsUrl(value) {
  const raw = String(value || "").trim();
  return /^https:\/\/[^\s"'<>]+$/i.test(raw) ? raw.slice(0, 500) : "";
}

export function serpAdsFromItems(items) {
  const ads = [];
  for (const item of list(items)) {
    if (item?.type !== "paid") continue;
    const domain = registrableDomain(item.url || (item.domain ? `https://${item.domain}/` : ""));
    if (!domain) continue;
    ads.push({
      d: domain,
      t: text(item.title, 90),
      s: text(item.description, 200),
      u: text(item.url, 300)
    });
    if (ads.length >= SERP_ADS_KEPT) break;
  }
  return ads;
}

export function unpackSerpAds(value) {
  return list(value)
    .filter((row) => row?.d)
    .slice(0, SERP_ADS_KEPT)
    .map((row) => ({ d: String(row.d), t: String(row.t || ""), s: String(row.s || ""), u: String(row.u || "") }));
}

const adsOf = (snapshot) => list(snapshot?.features?.ads);

export function adRivals(snapshots, own, limit = AD_RIVALS_SHOWN) {
  const checks = new Map();
  const rivals = new Map();
  for (const snapshot of list(snapshots)) {
    if (!snapshot?.features) continue;
    checks.set(snapshot.keyword, (checks.get(snapshot.keyword) || 0) + 1);
    for (const ad of adsOf(snapshot)) {
      if (!ad.d || ad.d === own) continue;
      const entry = rivals.get(ad.d) || { domain: ad.d, keywords: new Set(), sightings: 0, lastSeen: "", sample: null };
      entry.keywords.add(snapshot.keyword);
      entry.sightings += 1;
      if (snapshot.checkedAt > entry.lastSeen) {
        entry.lastSeen = snapshot.checkedAt;
        entry.sample = { title: ad.t, description: ad.s };
      }
      rivals.set(ad.d, entry);
    }
  }
  const totalChecks = [...checks.values()].reduce((sum, count) => sum + count, 0);
  return [...rivals.values()]
    .map((entry) => ({
      domain: entry.domain,
      keywords: [...entry.keywords].slice(0, 10),
      keywordCount: entry.keywords.size,
      share: totalChecks ? Math.round((entry.sightings / totalChecks) * 100) : 0,
      lastSeen: entry.lastSeen,
      sample: entry.sample
    }))
    .sort((a, b) => b.keywordCount - a.keywordCount || b.share - a.share || a.domain.localeCompare(b.domain))
    .slice(0, limit);
}

export function adCopyHistory(snapshots, domain, limit = 20) {
  const copies = new Map();
  for (const snapshot of list(snapshots)) {
    for (const ad of adsOf(snapshot)) {
      if (ad.d !== domain || !(ad.t || ad.s)) continue;
      const key = `${ad.t.toLowerCase()}\n${ad.s.toLowerCase()}`;
      const entry = copies.get(key) || {
        title: ad.t,
        description: ad.s,
        url: ad.u,
        keywords: new Set(),
        firstSeen: snapshot.checkedAt,
        lastSeen: snapshot.checkedAt,
        timesSeen: 0
      };
      entry.keywords.add(snapshot.keyword);
      entry.timesSeen += 1;
      if (snapshot.checkedAt < entry.firstSeen) entry.firstSeen = snapshot.checkedAt;
      if (snapshot.checkedAt > entry.lastSeen) {
        entry.lastSeen = snapshot.checkedAt;
        entry.url = ad.u || entry.url;
      }
      copies.set(key, entry);
    }
  }
  return [...copies.values()]
    .map((entry) => ({ ...entry, keywords: [...entry.keywords].slice(0, 10) }))
    .sort((a, b) => b.lastSeen.localeCompare(a.lastSeen) || b.timesSeen - a.timesSeen)
    .slice(0, limit);
}

function isoDay(value) {
  const day = String(value || "").match(/^(\d{4}-\d{2}-\d{2})/)?.[1] || "";
  return day && Number.isFinite(Date.parse(day)) ? day : "";
}

export function parseAdsTransparency(payload, now = Date.now()) {
  const result = payload?.tasks?.[0]?.result?.[0];
  const advertisers = new Map();
  const ads = [];
  for (const item of list(result?.items)) {
    const creativeId = text(item?.creative_id, 80);
    if (!creativeId) continue;
    const firstShown = isoDay(item.first_shown);
    const lastShown = isoDay(item.last_shown);
    const advertiserId = text(item.advertiser_id, 80);
    const advertiser = text(item.title, 120);
    if (advertiserId && !advertisers.has(advertiserId))
      advertisers.set(advertiserId, { id: advertiserId, name: advertiser, verified: Boolean(item.verified) });
    const format = String(item.format || "").toLowerCase();
    ads.push({
      creativeId,
      advertiserId,
      advertiser,
      format: FORMATS.has(format) ? format : "other",
      firstShown,
      lastShown,
      daysRunning:
        firstShown && lastShown
          ? Math.max(1, Math.round((Date.parse(lastShown) - Date.parse(firstShown)) / DAY_MS) + 1)
          : null,
      active: activeAt(lastShown, now),
      previewUrl: httpsUrl(item.preview_url),
      imageUrl: httpsUrl(item.preview_image?.url)
    });
  }
  ads.sort((a, b) => b.lastShown.localeCompare(a.lastShown) || (b.daysRunning || 0) - (a.daysRunning || 0));
  return { advertisers: [...advertisers.values()], ads };
}

export const refreshActive = (ads, now = Date.now()) =>
  list(ads).map((ad) => ({ ...ad, active: activeAt(ad.lastShown, now) }));

export function creativeSummary(ads, now = Date.now()) {
  const rows = list(ads);
  const byFormat = { text: 0, image: 0, video: 0, other: 0 };
  for (const ad of rows) byFormat[ad.format in byFormat ? ad.format : "other"] += 1;
  const longest = rows.reduce((best, ad) => ((ad.daysRunning || 0) > (best?.daysRunning || 0) ? ad : best), null);
  const since = new Date(now - 30 * DAY_MS).toISOString().slice(0, 10);
  return {
    total: rows.length,
    active: rows.filter((ad) => ad.active).length,
    newLast30Days: rows.filter((ad) => ad.firstShown && ad.firstShown >= since).length,
    byFormat,
    longestRunning: longest ? { creativeId: longest.creativeId, days: longest.daysRunning } : null
  };
}

export function adLibraryLinks(domain) {
  const name = String(domain || "").split(".")[0];
  const meta = new URL("https://www.facebook.com/ads/library/");
  for (const [key, value] of Object.entries({
    active_status: "active",
    ad_type: "all",
    country: "ALL",
    media_type: "all",
    search_type: "keyword_unordered",
    q: name
  }))
    meta.searchParams.set(key, value);
  const google = new URL("https://adstransparency.google.com/");
  google.searchParams.set("region", "anywhere");
  google.searchParams.set("domain", domain);
  return { meta: meta.toString(), google: google.toString() };
}
