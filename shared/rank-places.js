const TYPE_ORDER = Object.freeze({
  City: 0,
  "Postal Code": 1,
  Neighborhood: 2,
  Municipality: 3,
  Borough: 4,
  District: 5,
  County: 6
});

export const PLACE_KIND = "place";

const fold = (value) =>
  String(value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s*,\s*/g, ",")
    .replace(/\s+/g, " ")
    .trim();

export const cleanPlaceQuery = (value) =>
  String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);

export const placeMarket = (market, code) => `${market}:near${code}`;

export function placeCodeOfMarket(market) {
  const found = /:near(\d+)$/.exec(String(market || ""));
  return found ? Number(found[1]) : null;
}

export const placeShortName = (name) =>
  String(name || "")
    .split(",")[0]
    .trim();

export const placeLabel = (name) => `Google near ${placeShortName(name)}`;

const asPlace = (row) => ({
  code: Number(row.location_code),
  name: String(row.location_name),
  type: String(row.location_type)
});

const byType = (a, b) => TYPE_ORDER[a.type] - TYPE_ORDER[b.type] || a.name.localeCompare(b.name);

export function matchPlace(locations, query) {
  const wanted = fold(query);
  if (!wanted) return { place: null, suggestions: [] };
  const places = (Array.isArray(locations) ? locations : [])
    .filter((row) => row && row.location_code && row.location_name && row.location_type in TYPE_ORDER)
    .map(asPlace);
  const exact = places
    .filter((place) => {
      const full = fold(place.name);
      return (
        full === wanted ||
        fold(placeShortName(place.name)) === wanted ||
        full.startsWith(`${wanted},`) ||
        String(place.code) === wanted
      );
    })
    .sort(byType);
  if (exact.length === 1 || (exact.length > 1 && TYPE_ORDER[exact[0].type] < TYPE_ORDER[exact[1].type])) {
    return { place: exact[0], suggestions: [] };
  }
  const close = exact.length
    ? exact
    : places.filter((place) => fold(placeShortName(place.name)).startsWith(wanted)).sort(byType);
  return { place: null, suggestions: close.slice(0, 8).map((place) => place.name) };
}
