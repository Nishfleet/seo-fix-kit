/** @typedef {import("./vertical-rules.js").JsonNode} JsonNode */
/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {ReturnType<typeof carouselFacts>} CarouselFacts */

const LIST = 4;
const MIN_LINKED = 3;

const ENTITY =
  /^(?:localbusiness|lodgingbusiness|hotel|motel|hostel|resort|bedandbreakfast|campground|vacationrental|apartment|house|restaurant|cafeorcoffeeshop|bakery|barorpub|foodestablishment|store|touristattraction|touristdestination|touristtrip|trip|flight|busTrip|traintrip|boattrip|event|musicevent|sportsevent|theaterevent|festival|exhibitionevent|product|productgroup|car)$/i;
const VERTICAL = {
  lodging: /^(?:lodgingbusiness|hotel|motel|hostel|resort|bedandbreakfast|campground|vacationrental|apartment|house)$/i,
  travel: /^(?:touristattraction|touristdestination|touristtrip|trip|flight|bustrip|traintrip|boattrip)$/i,
  events: /event$|^festival$/i,
  shopping: /^(?:product|productgroup|car)$/i,
  local: /^(?:localbusiness|restaurant|cafeorcoffeeshop|bakery|barorpub|foodestablishment|store)$/i
};
const EEA = new Set(
  "at be bg hr cy cz dk ee fi fr de gr hu ie it lv lt lu mt nl pl pt ro sk si es se is li no tr za".split(" ")
);
/** @type {Record<string, string>} */
const CCTLD = { el: "gr", uk: "", eu: "eu" };

/** @param {unknown} value @returns {string} */
const text = (value) => {
  const node = /** @type {JsonNode} */ (value);
  return typeof value === "string"
    ? value.trim()
    : value && typeof value === "object"
      ? text(node.name || node.url || node["@id"])
      : "";
};
/** @param {unknown} value @returns {unknown} */
const imageOf = (value) => {
  const node = /** @type {JsonNode | null | undefined} */ (value);
  return Array.isArray(value)
    ? imageOf(value[0])
    : typeof value === "string"
      ? value
      : node?.url || node?.contentUrl || "";
};
/** @param {unknown} value @returns {unknown[]} */
const asList = (value) => (Array.isArray(value) ? value : value == null ? [] : [value]);
/** @param {unknown} node */
const typesOf = (node) =>
  asList(/** @type {JsonNode | null | undefined} */ (node)?.["@type"]).map((type) =>
    String(type).replace(/^https?:\/\/schema\.org\//i, "")
  );

/** @param {string | undefined} value */
const pathOf = (value) => {
  try {
    const url = new URL(String(value));
    return `${url.pathname}${url.search}`;
  } catch {
    return String(value || "");
  }
};
/** @param {string[]} items @param {number} [limit] */
const listed = (items, limit = LIST) =>
  items.length > limit ? `${items.slice(0, limit).join("; ")} and ${items.length - limit} more` : items.join("; ");
/** @param {string | undefined} value */
const keyOf = (value) => {
  try {
    const url = new URL(String(value));
    return `${url.host.replace(/^www\./, "")}${url.pathname.replace(/\/+$/, "")}`.toLowerCase();
  } catch {
    return String(value || "").toLowerCase();
  }
};

/** @param {import("./aeo-signals.js").SchemaNode[] | null} [nodes] */
export function carouselFacts(nodes = []) {
  /** @type {{ listItem: boolean, position: boolean, type: string, url: string, name: boolean, image: boolean }[][]} */
  const lists = [];
  /** @type {Set<string>} */
  const entities = new Set();
  for (const { types, node } of nodes || []) {
    for (const type of types) if (ENTITY.test(type)) entities.add(type);
    if (!types.includes("itemlist") || lists.length >= 5) continue;
    const items = asList(node.itemListElement)
      .slice(0, 60)
      .map((value) => {
        const element = /** @type {JsonNode | null | undefined} */ (value);
        const item = /** @type {JsonNode | null | undefined} */ (
          element?.item && typeof element.item === "object" ? element.item : element
        );
        const itemTypes = typesOf(item);
        return {
          listItem: typesOf(element).some((type) => /^ListItem$/i.test(type)),
          position: element?.position != null,
          type: itemTypes.find((type) => ENTITY.test(type)) || itemTypes[0] || "",
          url: text(item?.url) || (typeof element?.item === "string" ? element.item : text(element?.url)),
          name: Boolean(text(item?.name)),
          image: Boolean(imageOf(item?.image))
        };
      });
    if (items.length) lists.push(items);
  }
  return { lists, entities: [...entities].slice(0, 10) };
}

/** @param {string} [value] */
const regionOfLang = (value = "") => String(value).toLowerCase().split(/[-_]/)[1] || "";

/** @param {AuditPage[]} [pages] */
export function carouselRegion(pages = []) {
  const home = pages[0];
  if (!home) return "";
  try {
    const tld = /** @type {string} */ (
      new URL(String(home.finalUrl || home.url)).hostname.split(".").pop()
    ).toLowerCase();
    const mapped = tld in CCTLD ? CCTLD[tld] : tld;
    if (mapped === "eu" || EEA.has(mapped)) return mapped;
  } catch {
    return "";
  }
  for (const page of pages.slice(0, 20)) {
    const region = regionOfLang(page.rendered?.lang || page.static?.lang);
    if (EEA.has(region)) return region;
    for (const alt of page.static?.hreflangs || []) {
      const hreflangRegion = regionOfLang(alt.hreflang);
      if (EEA.has(hreflangRegion)) return hreflangRegion;
    }
  }
  return "";
}

/** @param {string} type */
const verticalOf = (type) => Object.entries(VERTICAL).find(([, pattern]) => pattern.test(type))?.[0] || "";

/** @param {{ pages?: AuditPage[] }} [input] */
export function carouselFindings({ pages = [] } = {}) {
  const region = carouselRegion(pages);
  if (!region) return [];
  const html = /** @type {(AuditPage & { carouselFacts: CarouselFacts })[]} */ (
    pages.filter((page) => page.isHtml !== false && page.carouselFacts)
  );
  if (!html.length) return [];
  const host = (() => {
    try {
      return new URL(String(html[0].finalUrl || html[0].url)).hostname.replace(/^www\./, "");
    } catch {
      return "";
    }
  })();
  /** @param {string} url */
  const sameHost = (url) => {
    try {
      return new URL(url).hostname.replace(/^www\./, "") === host;
    } catch {
      return false;
    }
  };

  /** @type {{ page: AuditPage, faults: string[] }[]} */
  const problems = [];
  for (const page of html) {
    for (const items of page.carouselFacts.lists) {
      const entityItems = items.filter((item) => ENTITY.test(item.type));
      if (!entityItems.length) continue;
      /** @type {string[]} */
      const faults = [];
      const urls = entityItems.map((item) => item.url).filter(Boolean);
      if (urls.length < entityItems.length) faults.push("items without a url");
      if (urls.some((url) => !sameHost(url))) faults.push("items that link to another domain");
      if (new Set(urls.map(keyOf)).size < urls.length) faults.push("several items with the same url");
      if (entityItems.some((item) => !item.name)) faults.push("items without a name");
      if (entityItems.some((item) => !item.image)) faults.push("items without an image");
      if (items.some((item) => !item.position)) faults.push("list items without a position");
      if (faults.length) problems.push({ page, faults });
    }
  }

  /** @type {Map<string, string>} */
  const detail = new Map();
  for (const page of html)
    for (const type of page.carouselFacts.entities) {
      const vertical = verticalOf(type);
      if (vertical) detail.set(keyOf(page.finalUrl || page.url), vertical);
    }
  const missing = html
    .filter((page) => !page.carouselFacts.lists.length)
    .map((page) => {
      const linked = new Set(
        (page.rendered?.internalLinks || page.static?.internalLinks || [])
          .map((link) => keyOf(link.href))
          .filter((key) => key !== keyOf(page.finalUrl || page.url) && detail.has(key))
      );
      return { page, linked: [...linked] };
    })
    .filter((row) => row.linked.length >= MIN_LINKED);

  if (!problems.length && !missing.length) return [];
  const verticals = [...new Set([...detail.values()])];
  /** @type {string[]} */
  const evidence = [];
  if (problems.length)
    evidence.push(
      `ItemList problems: ${listed(problems.map(({ page, faults }) => `${pathOf(page.finalUrl || page.url)} (${faults.join(", ")})`))}.`
    );
  if (missing.length)
    evidence.push(
      `List pages with no ItemList: ${listed(missing.map(({ page, linked }) => `${pathOf(page.finalUrl || page.url)} (links to ${linked.length} ${verticals.join("/") || "detail"} pages)`))}.`
    );
  return [
    {
      type: "issue",
      severity: "notice",
      title: "Category pages aren't ready for Google's carousels in Europe",
      why: `Your site targets ${region === "eu" ? "the EU" : region.toUpperCase()}. In the EEA, Türkiye and South Africa, Google can show a carousel of hotels, rentals, trips, local businesses, events or products, built from an ItemList on one category page. It only works when every item points to a different page on your own domain and carries a name and an image.`,
      evidence: evidence.join(" "),
      fix: "On each category or list page, add one ItemList in JSON-LD. Give each ListItem a position and an item of the right type (for example LodgingBusiness, Event or Product) with a url on your domain, a name and an image, plus a price and a rating where you have them. Paginated pages each need their own list. Then fill in Google's interest form for the beta.",
      acceptance:
        "Each listed page has an ItemList whose items all have a position, a same-domain url, a name and an image, and the Rich Results Test shows no errors.",
      source: "https://developers.google.com/search/docs/appearance/structured-data/carousels-beta",
      confidence: "needs-review",
      effort: "1-3 hours",
      workType: "technical"
    }
  ];
}
