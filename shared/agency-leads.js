export const LEAD_LIMIT = 300;
export const LEAD_ATTRIBUTION =
  "Business data © OpenStreetMap contributors, available under the Open Database License.";

export const LEAD_CATEGORIES = [
  { key: "dentist", label: "Dentists", tags: [["amenity", "dentist"]] },
  {
    key: "doctor",
    label: "Doctors and clinics",
    tags: [
      ["amenity", "doctors"],
      ["amenity", "clinic"]
    ]
  },
  { key: "physio", label: "Physiotherapists", tags: [["healthcare", "physiotherapist"]] },
  { key: "vet", label: "Vets", tags: [["amenity", "veterinary"]] },
  { key: "pharmacy", label: "Pharmacies", tags: [["amenity", "pharmacy"]] },
  { key: "optician", label: "Opticians", tags: [["shop", "optician"]] },
  { key: "lawyer", label: "Lawyers", tags: [["office", "lawyer"]] },
  { key: "accountant", label: "Accountants", tags: [["office", "accountant"]] },
  { key: "estate-agent", label: "Estate agents", tags: [["office", "estate_agent"]] },
  { key: "insurance", label: "Insurance agents", tags: [["office", "insurance"]] },
  { key: "plumber", label: "Plumbers", tags: [["craft", "plumber"]] },
  { key: "electrician", label: "Electricians", tags: [["craft", "electrician"]] },
  { key: "roofer", label: "Roofers", tags: [["craft", "roofer"]] },
  { key: "hvac", label: "Heating and air conditioning", tags: [["craft", "hvac"]] },
  { key: "builder", label: "Builders", tags: [["craft", "builder"]] },
  { key: "car-repair", label: "Car repair", tags: [["shop", "car_repair"]] },
  { key: "car-dealer", label: "Car dealers", tags: [["shop", "car"]] },
  { key: "restaurant", label: "Restaurants", tags: [["amenity", "restaurant"]] },
  { key: "cafe", label: "Cafés", tags: [["amenity", "cafe"]] },
  {
    key: "bar",
    label: "Bars and pubs",
    tags: [
      ["amenity", "bar"],
      ["amenity", "pub"]
    ]
  },
  {
    key: "hotel",
    label: "Hotels and guest houses",
    tags: [
      ["tourism", "hotel"],
      ["tourism", "guest_house"]
    ]
  },
  { key: "hairdresser", label: "Hairdressers", tags: [["shop", "hairdresser"]] },
  { key: "beauty", label: "Beauty salons", tags: [["shop", "beauty"]] },
  { key: "gym", label: "Gyms", tags: [["leisure", "fitness_centre"]] },
  { key: "florist", label: "Florists", tags: [["shop", "florist"]] },
  { key: "bakery", label: "Bakeries", tags: [["shop", "bakery"]] },
  { key: "clothes", label: "Clothes shops", tags: [["shop", "clothes"]] },
  { key: "furniture", label: "Furniture shops", tags: [["shop", "furniture"]] },
  { key: "photographer", label: "Photographers", tags: [["craft", "photographer"]] },
  { key: "driving-school", label: "Driving schools", tags: [["amenity", "driving_school"]] }
];

/** @param {unknown} key */
export const leadCategory = (key) => LEAD_CATEGORIES.find((item) => item.key === key) || null;

/** @param {unknown} value */
export function cleanCity(value) {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f"\\[\]{}<>]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

/** @param {{ tags: string[][] }} category
 * @param {{ areaId?: number, radius?: number, lat?: number, lon?: number }} area
 * @param {number} [limit] */
export function overpassQuery(category, area, limit = LEAD_LIMIT) {
  const scope =
    area.areaId != null
      ? `(area.a)`
      : `(around:${Math.round(area.radius || 15000)},${Number(area.lat).toFixed(5)},${Number(area.lon).toFixed(5)})`;
  const head = area.areaId != null ? `area(id:${Number(area.areaId)})->.a;` : "";
  const parts = category.tags.map(([key, value]) => `nwr["${key}"="${value}"]["name"]${scope};`).join("");
  return `[out:json][timeout:25];${head}(${parts});out center tags ${limit};`;
}

/** @param {{ osm_id?: unknown, osm_type?: string, display_name?: string, name?: string, lat?: unknown, lon?: unknown } | null | undefined} place */
export function areaFromPlace(place) {
  if (!place) return null;
  const id = Number(place.osm_id);
  const name = String(place.display_name || place.name || "");
  if (place.osm_type === "relation" && id > 0) return { areaId: 3600000000 + id, name };
  if (place.osm_type === "way" && id > 0) return { areaId: 2400000000 + id, name };
  const lat = Number(place.lat);
  const lon = Number(place.lon);
  return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon, radius: 15000, name } : null;
}

/** @param {unknown} value */
export function cleanWebsite(value) {
  const text = String(value || "")
    .split(/[;\s]+/)[0]
    .trim();
  if (!text) return "";
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
    if (!/^https?:$/.test(url.protocol) || !/\.[a-z]{2,}$/i.test(url.hostname)) return "";
    url.hash = "";
    return url.href;
  } catch {
    return "";
  }
}

/** @param {Record<string, string>} tags */
function addressOf(tags) {
  const street = [tags["addr:housenumber"], tags["addr:street"]].filter(Boolean).join(" ");
  return [street, tags["addr:city"] || tags["addr:town"], tags["addr:postcode"]].filter(Boolean).join(", ");
}

/** @param {{ elements?: ({ type?: string, id?: number, tags?: Record<string, string> })[] } | null | undefined} payload @param {number} [limit] */
export function leadsFromOverpass(payload, limit = LEAD_LIMIT) {
  const seen = new Set();
  const leads = [];
  for (const element of Array.isArray(payload?.elements) ? payload.elements : []) {
    const tags =
      element?.tags ||
      /** @type {Record<string, string>} @description an element without tags has no name and is skipped */ ({});
    const name = String(tags.name || "").trim();
    if (!name) continue;
    const website = cleanWebsite(tags.website || tags["contact:website"] || tags.url);
    const key = website ? new URL(website).hostname.replace(/^www\./, "") : `${name.toLowerCase()}|${addressOf(tags)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    leads.push({
      name: name.slice(0, 160),
      website,
      phone: String(tags.phone || tags["contact:phone"] || "").slice(0, 60),
      email: String(tags.email || tags["contact:email"] || "").slice(0, 120),
      address: addressOf(tags).slice(0, 200),
      osmUrl: `https://www.openstreetmap.org/${element.type}/${element.id}`
    });
    if (leads.length >= limit) break;
  }
  return leads.sort((a, b) => Number(Boolean(b.website)) - Number(Boolean(a.website)) || a.name.localeCompare(b.name));
}

/** @param {{ name: string, website: string, phone: string, email: string, address: string, osmUrl: string }[]} [leads] */
export function leadRows(leads = []) {
  return [
    ["Business", "Website", "Phone", "Email", "Address", "OpenStreetMap"],
    ...leads.map((lead) => [lead.name, lead.website, lead.phone, lead.email, lead.address, lead.osmUrl])
  ];
}
