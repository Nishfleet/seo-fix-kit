export const GRID_KEYWORD_CAPS = Object.freeze({
  founder: 5,
  agency_workspace: 3,
  proof_monitoring: 3,
  fix_pack: 1
});

export const MAPS_COST_USD = 0.003;
export const GRID_SIZE = 5;
export const GRID_SPACING_KM = 1;
export const GRID_SIZES = Object.freeze([3, 5, 7, 9, 11, 13]);
export const GRID_SPACINGS_KM = Object.freeze([0.25, 0.5, 1, 2, 3, 5, 10]);
export const NOT_FOUND_RANK = 21;
const KM_PER_DEGREE = 111.32;

/** @param {number} lat
 * @param {number} lng */
export function gridPoints(lat, lng, size = GRID_SIZE, spacingKm = GRID_SPACING_KM) {
  const half = (size - 1) / 2;
  const latStep = spacingKm / KM_PER_DEGREE;
  const lngStep = spacingKm / (KM_PER_DEGREE * Math.max(0.01, Math.cos((lat * Math.PI) / 180)));
  const points = [];
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      points.push({
        row,
        col,
        lat: Number((lat + (half - row) * latStep).toFixed(6)),
        lng: Number((lng + (col - half) * lngStep).toFixed(6))
      });
    }
  }
  return points;
}

/** @param {unknown} value */
const numberOf = (value) => (typeof value === "number" || typeof value === "string" ? Number(value) : NaN);

/** @param {unknown} size
 * @param {unknown} spacingKm */
export function gridSetting(size, spacingKm) {
  const wantedSize = numberOf(size);
  const wantedSpacing = numberOf(spacingKm);
  return {
    size: GRID_SIZES.includes(wantedSize) ? wantedSize : GRID_SIZE,
    spacingKm: GRID_SPACINGS_KM.includes(wantedSpacing) ? wantedSpacing : GRID_SPACING_KM
  };
}

/** @param {number} size
 * @param {number} keywords
 * @param {number} costPerCall */
export function gridCostUsd(size, keywords, costPerCall) {
  return Number((size * size * Math.max(0, keywords) * costPerCall + costPerCall).toFixed(4));
}

/** @param {number} cap
 * @param {number} size
 * @param {unknown} leftUsd
 * @param {number} costPerCall */
export function affordableKeywords(cap, size, leftUsd, costPerCall) {
  const perKeyword = size * size * costPerCall;
  const fits = Math.floor(Math.max(0, Number(leftUsd) - costPerCall + 1e-9) / perKeyword);
  return Math.max(0, Math.min(cap, fits || (Number(leftUsd) >= costPerCall * 2 ? 1 : 0)));
}

/** @param {unknown} value */
export function normalizeName(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/['’]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** @typedef {{ name?: string, cid?: unknown, placeId?: unknown }} GridBusiness */

/** @param {{ cid?: unknown, placeId?: unknown } | null | undefined} row */
function listingIds(row) {
  return [row?.cid, row?.placeId].map((value) => String(value || "")).filter(Boolean);
}

/** @param {{ title?: string, cid?: unknown, placeId?: unknown } | null | undefined} place
 * @param {GridBusiness} business */
export function sameBusiness(place, business) {
  if (!place) return false;
  const theirs = listingIds(place);
  const mine = listingIds(business);
  if (theirs.length && mine.length) return theirs.some((id) => mine.includes(id));
  const a = normalizeName(place.title);
  const b = normalizeName(business.name);
  return Boolean(a && b && (a === b || a.startsWith(`${b} `) || b.startsWith(`${a} `)));
}

/** @param {{ places?: Record<string, unknown>[] } | null | undefined} payload the Maps search answer */
export function parsePlaces(payload) {
  const rows = Array.isArray(payload?.places) ? payload.places : [];
  return rows
    .map((row, index) => ({
      position: Number(row?.position) || index + 1,
      title: String(row?.title || "").slice(0, 160),
      cid: String(row?.cid || row?.placeId || ""),
      placeId: String(row?.placeId || "").slice(0, 300),
      lat: Number(row?.latitude),
      lng: Number(row?.longitude),
      address: String(row?.address || "").slice(0, 260),
      rating: Number.isFinite(Number(row?.rating)) ? Number(row.rating) : null,
      ratingCount: Number.isFinite(Number(row?.ratingCount)) ? Number(row.ratingCount) : null,
      category: String(row?.type || row?.category || "").slice(0, 80),
      website: String(row?.website || "").slice(0, 300),
      phone: String(row?.phoneNumber || row?.phone || "").slice(0, 40)
    }))
    .filter((row) => row.title)
    .sort((a, b) => a.position - b.position)
    .slice(0, 20);
}

/** @typedef {ReturnType<typeof parsePlaces>[number]} GridPlace */

/** @param {unknown} value */
function phoneDigits(value) {
  return String(value || "")
    .replace(/\D/g, "")
    .slice(-9);
}

/** @param {GridPlace[]} places
 * @param {{ name?: string, phone?: string, address?: string }} business */
export function pickPin(places, { name, phone, address }) {
  const digits = phoneDigits(phone);
  const named = places.filter((place) => sameBusiness(place, { name }));
  const byPhone = digits.length === 9 ? places.filter((place) => phoneDigits(place.phone) === digits) : [];
  const pool = byPhone.length ? byPhone : named;
  const street = normalizeName(String(address || "").split(",")[0]);
  /** @param {GridPlace} place */
  const onStreet = (place) => street && normalizeName(place.address).includes(street);
  return pool.find(onStreet) || named.find(onStreet) || pool[0] || (address ? places[0] : null) || null;
}

/** @param {GridPlace[]} places
 * @param {GridBusiness} business */
export function rankAt(places, business) {
  const hit = places.find((place) => sameBusiness(place, business));
  return hit ? hit.position : 0;
}

/** @param {{ rank: number | null }[]} cells */
export function keywordGridSummary(cells) {
  const known = cells.filter(
    /** @returns {cell is { rank: number }} */
    (cell) => cell.rank !== null
  );
  const found = known.filter((cell) => cell.rank > 0);
  const average = known.length
    ? Number(
        (known.reduce((sum, cell) => sum + (cell.rank > 0 ? cell.rank : NOT_FOUND_RANK), 0) / known.length).toFixed(1)
      )
    : null;
  return {
    points: known.length,
    found: found.length,
    top3: found.filter((cell) => cell.rank <= 3).length,
    averageRank: average
  };
}

/** @param {{ rank?: unknown } | null | undefined} cell */
export function ownTopSpot(cell) {
  const rank = Number(cell?.rank);
  return rank >= 1 && rank <= 3 ? rank - 1 : -1;
}

/** @param {{ rank?: number | null, top3?: string[] }[]} cells
 * @param {GridBusiness} business */
export function topRivals(cells, business, limit = 5) {
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const cell of cells) {
    const own = ownTopSpot(cell);
    for (const [index, name] of (cell.top3 || []).entries()) {
      if (index === own) continue;
      counts.set(name, (counts.get(name) || 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([name, points]) => ({ name, points }));
}

/** @param {GridPlace[][]} answers
 * @param {GridBusiness} business */
export function rivalProfiles(answers, business, limit = 5) {
  /** @type {Map<string, GridPlace & { points: number }>} */
  const rivals = new Map();
  for (const places of answers) {
    for (const place of places.slice(0, 3)) {
      if (sameBusiness(place, business)) continue;
      const key = place.cid || normalizeName(place.title);
      const seen = rivals.get(key) || { ...place, points: 0 };
      seen.points += 1;
      rivals.set(key, seen);
    }
  }
  return [...rivals.values()]
    .sort((a, b) => b.points - a.points || (b.ratingCount || 0) - (a.ratingCount || 0))
    .slice(0, limit)
    .map(({ title, cid, rating, ratingCount, category, website, phone, address, points }) => ({
      name: title,
      cid,
      phone,
      address,
      rating,
      ratingCount,
      category,
      website,
      points
    }));
}

/** @param {{ status?: string, keywords: { summary: { points: number, top3: number } }[] } | null | undefined} grid */
export function localRankGridTeaser(grid) {
  if (grid?.status !== "ready") return null;
  const points = grid.keywords.reduce((sum, row) => sum + row.summary.points, 0);
  const top3 = grid.keywords.reduce((sum, row) => sum + row.summary.top3, 0);
  return { status: "locked", keywords: grid.keywords.length, points, top3 };
}
