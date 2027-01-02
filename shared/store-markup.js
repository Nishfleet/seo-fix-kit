import { cleanText } from "./text.js";
import { shortPath as pathOf } from "./url.js";
import { forCount } from "./for-count.js";

/** @typedef {import("./vertical-rules.js").JsonNode} JsonNode */
/** @typedef {import("./vertical-rules.js").JsonValue} JsonValue */
/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {import("./audit/types").GoogleListings} GoogleListings */
/** @typedef {import("./audit/types").MerchantProduct} MerchantProduct */
/** @typedef {NonNullable<ReturnType<typeof storeMarkupFacts>>} StoreFacts */
/** @typedef {NonNullable<ReturnType<typeof storeLegalFacts>>} StoreLegal */
/** @typedef {ReturnType<typeof siteStore>["products"][number]} StoreProduct */
/** @typedef {ReturnType<typeof siteStore>["org"]} StoreOrg */
/** @typedef {(page: AuditPage) => string} PageLabel */
/** @typedef {{ url?: string, page?: string, ok?: boolean, kind?: string, meta?: { width?: number, height?: number } | null } | null} ImageProbe */

const LIST = 4;
const MAX_PRODUCTS_PER_PAGE = 20;
const SHOPIFY_COLLECTION_PRODUCT = /\/collections\/[^/?#]+\/products\/([^/?#]+)/i;
const LOYALTY_WORDS =
  /\b(loyalty (program|scheme|club)|rewards? (program|club|points)|earn points|member(s|ship)? price|members save|vip club)\b/i;
const PROS_CONS_HEADINGS = /\bpros\b[\s\S]{0,4000}\bcons\b/i;
/** @type {Record<string, string>} */
const CURRENCY_COUNTRY = { USD: "US", GBP: "GB", CAD: "CA", AUD: "AU", NZD: "NZ", INR: "IN", JPY: "JP", SEK: "SE" };
const SOURCES = {
  shipping: "https://developers.google.com/search/docs/appearance/structured-data/shipping-policy",
  returns: "https://developers.google.com/search/docs/appearance/structured-data/return-policy",
  loyalty: "https://developers.google.com/search/docs/appearance/structured-data/loyalty-program",
  variants: "https://developers.google.com/search/docs/appearance/structured-data/product-variants",
  merchant: "https://developers.google.com/search/docs/appearance/structured-data/merchant-listing",
  review: "https://developers.google.com/search/docs/appearance/structured-data/review-snippet",
  proscons: "https://developers.google.com/search/docs/appearance/structured-data/product#pros-cons",
  chatgpt: "https://developers.openai.com/commerce/specs/file-upload/products",
  perplexity: "https://www.perplexity.ai/hub/blog/shop-like-a-pro",
  imageSize: "https://support.google.com/merchants/answer/12159030"
};

/** @param {unknown} value @returns {JsonNode[]} */
const asList = (value) =>
  /** @type {JsonNode[]} JSON-LD items are read field by field with optional reads, and a string or number item reads every field as undefined */ (
    Array.isArray(value) ? value : value == null ? [] : [value]
  );
/** @param {unknown} value */
const present = (value) =>
  value !== undefined && value !== null && value !== "" && !(Array.isArray(value) && !value.length);
/** @param {JsonNode | null | undefined} node */
const typesOf = (node) => asList(node?.["@type"]).map((type) => String(type).replace(/^https?:\/\/schema\.org\//, ""));
/** @param {JsonNode | null | undefined} node @param {RegExp} pattern */
const isType = (node, pattern) => typesOf(node).some((type) => pattern.test(type));
/** @param {unknown} value @param {number} [max] */
const text = (value, max = 300) => {
  const node = /** @type {JsonNode} */ (value);
  if (value && typeof value === "object") value = node.name ?? node["@id"] ?? node.url ?? "";
  return cleanText(String(value ?? ""), max);
};
/** @param {unknown} value */
const firstUrl = (value) => {
  for (const item of asList(value)) {
    const candidate = typeof item === "object" ? item?.url || item?.contentUrl || item?.["@id"] : item;
    if (candidate && /^https?:\/\//i.test(String(candidate))) return String(candidate);
  }
  return "";
};
/** @param {string[]} items */
const listed = (items) =>
  items.slice(0, LIST).join(", ") + (items.length > LIST ? ` and ${items.length - LIST} more` : "");
/** @param {number} count @param {string} word */
const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;
/** @param {string} [value] */
const urlKey = (value = "") => {
  try {
    const url = new URL(value);
    return `${url.hostname.replace(/^www\./, "").toLowerCase()}${url.pathname.replace(/\/+$/, "") || "/"}`;
  } catch {
    return "";
  }
};

/** @param {unknown} [value] */
export function normalizeAvailability(value = "") {
  const key = String(value || "")
    .replace(/^https?:\/\/schema\.org\//i, "")
    .replace(/[\s_-]+/g, "")
    .toLowerCase();
  if (!key) return "";
  if (/^(instock|instoreonly|onlineonly|limitedavailability)$/.test(key)) return "in_stock";
  if (/^(outofstock|soldout|discontinued)$/.test(key)) return "out_of_stock";
  if (/^(preorder|presale)$/.test(key)) return "pre_order";
  if (/^backorder$/.test(key)) return "backorder";
  return key;
}

/** @param {JsonNode} node */
function offerOf(node) {
  const offers = asList(node.offers).filter((offer) => offer && typeof offer === "object");
  const aggregate = offers.find((offer) => isType(offer, /^AggregateOffer$/));
  const offer = aggregate
    ? asList(aggregate.offers).find((item) => item && typeof item === "object") || aggregate
    : offers[0];
  const spec = asList(offer?.priceSpecification)[0] || {};
  return {
    count: aggregate ? Number(aggregate.offerCount || asList(aggregate.offers).length || 2) : offers.length,
    price: text(offer?.price ?? offer?.lowPrice ?? spec.price ?? "", 20),
    currency: text(offer?.priceCurrency ?? spec.priceCurrency ?? aggregate?.priceCurrency ?? "", 3).toUpperCase(),
    availability: normalizeAvailability(offer?.availability),
    stockState: /discontinued/i.test(String(offer?.availability || ""))
      ? "discontinued"
      : /soldout/i.test(String(offer?.availability || "").replace(/[\s_-]/g, ""))
        ? "sold"
        : "",
    priceValidUntil: text(offer?.priceValidUntil || "", 30),
    shipping: present(offer?.shippingDetails),
    returns: present(offer?.hasMerchantReturnPolicy),
    shipCountry: text(
      asList(asList(offer?.shippingDetails)[0]?.shippingDestination)[0]?.addressCountry || "",
      2
    ).toUpperCase(),
    memberPrice: asList(offer?.priceSpecification).some((item) => present(item?.validForMemberTier)),
    adultLabel: hasSexualContentLabel(offer?.hasAdultConsideration),
    url: firstUrl(offer?.url)
  };
}

/** @param {unknown} value */
const hasSexualContentLabel = (value) =>
  asList(value).some((item) =>
    /SexualContentConsideration/i.test(
      typeof item === "object" && item ? String(item["@id"] || item.name || "") : String(item)
    )
  );

/** @param {JsonNode} node @param {boolean} inGroup */
function productFacts(node, inGroup) {
  const offer = offerOf(node);
  const rating =
    node.aggregateRating && typeof node.aggregateRating === "object"
      ? /** @type {JsonNode} */ (node.aggregateRating)
      : null;
  const reviews = asList(node.review).filter((item) => item && typeof item === "object");
  const certifications = asList(node.hasCertification).filter((item) => item && typeof item === "object");
  return {
    name: text(node.name, 150),
    description: text(node.description, 600),
    sku: text(node.sku, 60),
    gtin: text(node.gtin || node.gtin13 || node.gtin12 || node.gtin14 || node.gtin8 || "", 20),
    mpn: text(node.mpn, 60),
    brand: text(node.brand, 80),
    image: firstUrl(node.image),
    url: firstUrl(node.url) || offer.url,
    price: offer.price,
    currency: offer.currency,
    availability: offer.availability,
    stockState: offer.stockState,
    priceValidUntil: offer.priceValidUntil,
    offerCount: offer.count,
    hasOffer: offer.count > 0,
    shipping: offer.shipping,
    returns: offer.returns,
    shipCountry: offer.shipCountry,
    memberPrice: offer.memberPrice,
    rated: Boolean(rating && (Number(rating.ratingCount) || Number(rating.reviewCount))),
    reviewCount: reviews.length,
    pros: reviews.some((review) => present(review.positiveNotes)) || present(node.positiveNotes),
    cons: reviews.some((review) => present(review.negativeNotes)) || present(node.negativeNotes),
    legacyEnergy: present(node.hasEnergyConsumptionDetails),
    certifications: certifications.length,
    badCertifications: certifications.filter((item) => !present(item.issuedBy) || !present(item.name)).length,
    category: text(
      asList(node.category)
        .map((item) => (typeof item === "object" ? item?.name : item))
        .join(" > "),
      200
    ),
    adultLabel: offer.adultLabel || hasSexualContentLabel(node.hasAdultConsideration),
    wear: {
      color: present(node.color),
      size: present(node.size),
      gender: asList(node.audience).some((item) => present(item?.suggestedGender)),
      age: asList(node.audience).some(
        (item) => present(item?.suggestedAge) || present(item?.suggestedMinAge) || present(item?.suggestedMaxAge)
      )
    },
    inGroup
  };
}

export const EBOOK_A11Y_FIELDS = ["accessibilityFeature", "accessMode", "accessibilitySummary", "accessibilityHazard"];

/** @param {JsonNode} node */
function ebookFacts(node) {
  return {
    name: text(node.name, 150),
    id: text(node["@id"] || "", 300),
    missingA11y: EBOOK_A11Y_FIELDS.filter((field) => !present(node[field]))
  };
}

/** @param {string[]} [jsonTexts] */
export function storeMarkupFacts(jsonTexts = []) {
  /** @type {ReturnType<typeof productFacts>[]} */
  const products = [];
  /** @type {{ name: string, variants: number, variesBy: string[], groupId: boolean }[]} */
  const groups = [];
  const org = { name: "", country: "", shipping: false, returns: false, memberProgram: false, tiers: 0, selfRated: "" };
  /** @type {ReturnType<typeof ebookFacts>[]} */
  const ebooks = [];
  let editorialReviews = 0;
  let editorialProsCons = false;
  let sawStoreNode = false;
  /** @param {JsonValue} node @param {boolean} [inGroup] @returns {void} */
  const visit = (node, inGroup = false) => {
    if (Array.isArray(node)) return node.forEach((item) => visit(item, inGroup));
    if (!node || typeof node !== "object") return;
    if (isType(node, /^ProductGroup$/)) {
      sawStoreNode = true;
      groups.push({
        name: text(node.name, 150),
        variants: asList(node.hasVariant).length,
        variesBy: asList(node.variesBy).map((value) => text(value, 60).replace(/^https?:\/\/schema\.org\//, "")),
        groupId: present(node.productGroupID)
      });
      for (const variant of asList(node.hasVariant)) visit(variant, true);
      for (const [key, value] of Object.entries(node))
        if (key !== "hasVariant" && key !== "@context") visit(/** @type {JsonValue} */ (value));
      return;
    }
    if (isType(node, /^Product$|^IndividualProduct$|^ProductModel$/)) {
      sawStoreNode = true;
      if (products.length < MAX_PRODUCTS_PER_PAGE)
        products.push(productFacts(node, inGroup || present(node.inProductGroupWithID) || present(node.isVariantOf)));
    }
    if (isType(node, /^Book$|^Product$/) && asList(node.bookFormat).some((value) => /EBook/i.test(String(value)))) {
      sawStoreNode = true;
      if (ebooks.length < MAX_PRODUCTS_PER_PAGE) ebooks.push(ebookFacts(node));
    }
    const itemReviewed = /** @type {JsonNode | undefined} */ (node.itemReviewed);
    if (
      isType(node, /^Review$/) &&
      itemReviewed &&
      isType(itemReviewed, /^Product$/) &&
      !present(itemReviewed.offers)
    ) {
      editorialReviews += 1;
      if (present(node.positiveNotes) || present(node.negativeNotes)) editorialProsCons = true;
    }
    if (isType(node, /Organization$|^OnlineStore$|^OnlineBusiness$|Store$|^LocalBusiness$|^Corporation$/)) {
      sawStoreNode = sawStoreNode || isType(node, /Store$|^OnlineBusiness$/);
      org.name ||= text(node.name, 100);
      org.country ||= text(asList(node.address)[0]?.addressCountry || "", 2).toUpperCase();
      if (present(node.hasShippingService)) org.shipping = true;
      if (present(node.hasMerchantReturnPolicy)) org.returns = true;
      if (present(node.hasMemberProgram)) {
        org.memberProgram = true;
        org.tiers = Math.max(
          org.tiers,
          ...asList(node.hasMemberProgram).map((program) => asList(program?.hasTiers).length)
        );
      }
      if (present(node.aggregateRating) || present(node.review)) org.selfRated ||= typesOf(node)[0] || "Organization";
    }
    for (const [key, value] of Object.entries(node))
      if (key !== "@context") visit(/** @type {JsonValue} */ (value), inGroup);
  };
  for (const json of jsonTexts) {
    try {
      visit(JSON.parse(json));
    } catch {
      continue;
    }
  }
  const orgUsed = org.name || org.shipping || org.returns || org.memberProgram || org.selfRated;
  if (!sawStoreNode && !products.length && !orgUsed && !editorialReviews) return null;
  return {
    products,
    ...(ebooks.length ? { ebooks } : {}),
    groups,
    org,
    editorialReviews,
    editorialProsCons
  };
}

/** @param {string} severity @param {string} title @param {string} why @param {string} evidence @param {string} fix @param {Record<string, unknown>} [extra] */
const finding = (severity, title, why, evidence, fix, extra = {}) => ({
  type: "issue",
  severity,
  title,
  why,
  evidence,
  fix,
  confidence: "verified",
  workType: "code",
  effort: "30-90 min",
  ...extra
});

/** @param {AuditPage[]} [pages] */
function siteStore(pages = []) {
  const rows = /** @type {(AuditPage & { storeFacts: StoreFacts })[]} */ (
    pages.filter((page) => page.isHtml !== false && page.storeFacts)
  );
  /** @param {AuditPage} page */
  const label = (page) => pathOf(page.finalUrl || page.url);
  const products = rows.flatMap((page) =>
    page.storeFacts.products.map((product) => ({ ...product, page: page.finalUrl || page.url, label: label(page) }))
  );
  const org = rows.reduce(
    (merged, page) => {
      const item = page.storeFacts.org;
      return {
        name: merged.name || item.name,
        country: merged.country || item.country,
        shipping: merged.shipping || item.shipping,
        returns: merged.returns || item.returns,
        memberProgram: merged.memberProgram || item.memberProgram,
        tiers: Math.max(merged.tiers, item.tiers),
        selfRated: merged.selfRated || (item.selfRated ? `${item.selfRated} on ${label(page)}` : "")
      };
    },
    { name: "", country: "", shipping: false, returns: false, memberProgram: false, tiers: 0, selfRated: "" }
  );
  return { rows, products, org, label };
}

/** @param {NonNullable<MerchantProduct["productAttributes"]>} [attributes] */
const merchantPrice = (attributes = {}) => {
  const price = attributes.price || {};
  if (price.amountMicros != null) return Number(price.amountMicros) / 1e6;
  if (price.value != null) return Number(price.value);
  return NaN;
};

/** @param {StoreProduct[]} [products] @param {MerchantProduct[]} [merchantProducts] */
export function merchantPageMismatches(products = [], merchantProducts = []) {
  /** @type {Map<string, StoreProduct>} */
  const byUrl = new Map();
  for (const product of products) {
    const key = urlKey(product.url || product.page);
    if (key && !byUrl.has(key)) byUrl.set(key, product);
    const pageKey = urlKey(product.page);
    if (pageKey && !byUrl.has(pageKey)) byUrl.set(pageKey, product);
  }
  /** @type {{ page: string | undefined, label: string, name: string, feedPrice: number | null, pagePrice: number | null, feedStock: string, pageStock: string }[]} */
  const rows = [];
  for (const item of merchantProducts) {
    const attributes = item?.productAttributes || {};
    const product = byUrl.get(urlKey(attributes.link || ""));
    if (!product) continue;
    const feedPrice = merchantPrice(attributes);
    const pagePrice = Number(String(product.price).replace(/[^\d.]/g, ""));
    const feedStock = normalizeAvailability(attributes.availability);
    const priceOff =
      Number.isFinite(feedPrice) && feedPrice > 0 && pagePrice > 0 && Math.abs(feedPrice - pagePrice) > 0.005;
    const stockOff = feedStock && product.availability && feedStock !== product.availability;
    if (priceOff || stockOff)
      rows.push({
        page: product.page,
        label: product.label,
        name: product.name || text(attributes.title, 120),
        feedPrice: priceOff ? feedPrice : null,
        pagePrice: priceOff ? pagePrice : null,
        feedStock: stockOff ? feedStock : "",
        pageStock: stockOff ? product.availability : ""
      });
  }
  return rows;
}

export const PRODUCT_IMAGE_MIN_PX = 500;

/** @param {ImageProbe[] | null} [imageProbes] */
export function smallProductImages(imageProbes = []) {
  return /** @type {(NonNullable<ImageProbe> & { meta: { width: number, height: number } })[]} */ (
    (imageProbes || []).filter(
      (probe) =>
        probe?.ok &&
        probe.kind === "product" &&
        Number(probe.meta?.width) > 0 &&
        Number(probe.meta?.height) > 0 &&
        Math.min(Number(probe.meta?.width), Number(probe.meta?.height)) < PRODUCT_IMAGE_MIN_PX
    )
  );
}

/** @param {{ pages?: AuditPage[], googleListings?: GoogleListings | null, imageProbes?: ImageProbe[] | null, priceHistory?: PriceRow[] | null, now?: number }} [input] */
export function storeMarkupFindings({
  pages = [],
  googleListings = null,
  imageProbes = [],
  priceHistory = [],
  now = Date.now()
} = {}) {
  /** @type {import("./audit/types").AuditFinding[]} */
  const findings = [];
  const { rows, products, org, label } = siteStore(pages);
  const offered = products.filter((product) => product.hasOffer);
  const isStore = offered.length > 0;

  const small = isStore ? smallProductImages(imageProbes) : [];
  if (small.length) {
    const checked = (imageProbes || []).filter((probe) => probe?.ok && probe.kind === "product" && probe.meta?.width);
    findings.push(
      finding(
        now >= Date.UTC(2027, 0, 31) ? "warning" : "notice",
        "Product images are smaller than Google Shopping's new 500 x 500 minimum",
        "From 31 January 2027 Google Merchant Center rejects product images under 500 x 500 pixels, so those products stop showing in Shopping ads and free listings. Google recommends 1500 x 1500 or larger.",
        `${small.length} of ${plural(checked.length, "product image")} checked ${forCount(small.length, "is", "are")} too small: ${listed(
          small.map(
            (probe) => `${pathOf(probe.url)} (${probe.meta.width} x ${probe.meta.height}) on ${pathOf(probe.page)}`
          )
        )}.`,
        "Upload product photos at 1500 x 1500 pixels or larger and point the Product image (and your feed's image_link) at the full-size file, not a thumbnail.",
        { source: SOURCES.imageSize }
      )
    );
  }

  if (isStore && !org.shipping && !offered.some((product) => product.shipping))
    findings.push(
      finding(
        "notice",
        "No shipping policy in your store markup",
        "Google and AI shopping assistants show delivery cost and time next to your products when they can read your shipping policy. One ShippingService block on your Organization covers every product.",
        `${plural(offered.length, "product")} on ${listed([...new Set(offered.map((product) => product.label))])} ${forCount(offered.length, "has", "have")} no shippingDetails, and no page has an Organization with hasShippingService.`,
        "Add hasShippingService to your Organization JSON-LD with each shipping rate, destination and handling and transit times.",
        {
          snippet:
            '"hasShippingService": { "@type": "ShippingService", "shippingConditions": { "@type": "ShippingConditions", "shippingDestination": { "@type": "DefinedRegion", "addressCountry": "US" }, "shippingRate": { "@type": "MonetaryAmount", "value": 0, "currency": "USD" }, "transitTime": { "@type": "ServicePeriod", "duration": { "@type": "QuantitativeValue", "minValue": 2, "maxValue": 5, "unitCode": "d" } } } }',
          source: SOURCES.shipping
        }
      )
    );
  if (isStore && !org.returns && !offered.some((product) => product.returns))
    findings.push(
      finding(
        "notice",
        "No return policy in your store markup",
        "Shoppers compare return windows before they buy. A MerchantReturnPolicy on your Organization lets Google show your returns terms on every product without touching each page.",
        forCount(
          offered.length,
          "No crawled page has a MerchantReturnPolicy on the Organization or on the one product's offers.",
          `No crawled page has a MerchantReturnPolicy on the Organization or on any of ${offered.length} products' offers.`
        ),
        "Add hasMerchantReturnPolicy to your Organization JSON-LD with the countries, return window, method and fees.",
        {
          snippet:
            '"hasMerchantReturnPolicy": { "@type": "MerchantReturnPolicy", "applicableCountry": "US", "returnPolicyCategory": "https://schema.org/MerchantReturnFiniteReturnWindow", "merchantReturnDays": 30, "returnMethod": "https://schema.org/ReturnByMail", "returnFees": "https://schema.org/FreeReturn" }',
          source: SOURCES.returns
        }
      )
    );

  const loyaltyPages = pages.filter((page) =>
    LOYALTY_WORDS.test(page.rendered?.bodyText || page.rendered?.bodySample || "")
  );
  if (isStore && !org.memberProgram && loyaltyPages.length)
    findings.push(
      finding(
        "notice",
        "Loyalty program is not marked up",
        "Google can show member prices and points in Shopping results when your loyalty program is marked up. Without it, shoppers only see the full price.",
        `${listed(loyaltyPages.map(label))} mention${loyaltyPages.length === 1 ? "s" : ""} a loyalty or rewards program, but no page has MemberProgram markup.`,
        "Add hasMemberProgram to your Organization with each tier, then add member prices to offers with validForMemberTier.",
        {
          snippet:
            '"hasMemberProgram": { "@type": "MemberProgram", "name": "Rewards", "url": "https://example.com/rewards", "hasTiers": [{ "@type": "MemberProgramTier", "@id": "#tier-gold", "name": "Gold", "hasTierBenefit": "https://schema.org/TierBenefitLoyaltyPrice" }] }',
          source: SOURCES.loyalty,
          confidence: "needs-review"
        }
      )
    );
  if (org.memberProgram && !org.tiers)
    findings.push(
      finding(
        "warning",
        "Loyalty program markup has no tiers",
        "Google needs at least one MemberProgramTier with its benefit to show member prices or points.",
        "A MemberProgram block was found without hasTiers.",
        "Add hasTiers with each tier's name, @id and hasTierBenefit (points, loyalty price or both).",
        { source: SOURCES.loyalty, effort: "15-30 min" }
      )
    );

  const groupRows = rows.flatMap((page) => page.storeFacts.groups.map((group) => ({ ...group, label: label(page) })));
  const thinGroups = groupRows.filter((group) => !group.variants || !group.variesBy.length || !group.groupId);
  if (thinGroups.length)
    findings.push(
      finding(
        "warning",
        "Product variants are only partly marked up",
        "Google reads ProductGroup to show every size and colour of a product as one listing. A group without its variants, variesBy or productGroupID is ignored.",
        `${listed(thinGroups.map((group) => `${group.label} (${[!group.variants && "no hasVariant", !group.variesBy.length && "no variesBy", !group.groupId && "no productGroupID"].filter(Boolean).join(", ")})`))}.`,
        "Give each ProductGroup a productGroupID, the variesBy properties (size, color, material) and every variant Product under hasVariant.",
        { source: SOURCES.variants }
      )
    );
  const flatVariants = products.filter((product) => product.offerCount > 1 && !product.inGroup);
  if (flatVariants.length && !groupRows.length)
    findings.push(
      finding(
        "notice",
        "Variants are listed as offers instead of a ProductGroup",
        "When sizes or colours are packed into several offers on one Product, Google can't show which variant has which price and stock.",
        `${listed([...new Set(flatVariants.map((product) => `${product.label} (${product.offerCount} ${forCount(product.offerCount, "offer", "offers")})`))])}.`,
        "Wrap the variants in a ProductGroup with variesBy and one Product per variant, each with its own sku, price and availability.",
        { source: SOURCES.variants, confidence: "needs-review", effort: "1-3 hours" }
      )
    );

  const today = new Date(now).toISOString().slice(0, 10);
  const expired = offered.filter(
    (product) => /^\d{4}-\d{2}-\d{2}/.test(product.priceValidUntil) && product.priceValidUntil.slice(0, 10) < today
  );
  if (expired.length)
    findings.push(
      finding(
        "warning",
        "Product prices have expired in the markup",
        "Google drops price rich results when priceValidUntil is in the past, so these products lose their price in search.",
        `${listed(expired.map((product) => `${product.label} (until ${product.priceValidUntil.slice(0, 10)})`))}.`,
        "Remove priceValidUntil when a price has no end date, or update it from your store so it never sits in the past.",
        { source: SOURCES.merchant, effort: "15-30 min" }
      )
    );
  const legacy = products.filter((product) => product.legacyEnergy);
  const badCert = products.filter((product) => product.badCertifications);
  if (legacy.length || badCert.length)
    findings.push(
      finding(
        "warning",
        "Product certification markup is outdated or incomplete",
        "Google replaced EnergyConsumptionDetails with Certification for energy labels and other certifications. Old or incomplete markup no longer shows the label in Shopping results.",
        [
          legacy.length && `hasEnergyConsumptionDetails on ${listed(legacy.map((product) => product.label))}`,
          badCert.length &&
            `Certification without issuedBy or name on ${listed(badCert.map((product) => product.label))}`
        ]
          .filter(Boolean)
          .join("; ") + ".",
        "Use hasCertification with a Certification that has name, issuedBy (the certifying body) and certificationIdentification or certificationRating.",
        {
          snippet:
            '"hasCertification": { "@type": "Certification", "name": "EPREL", "issuedBy": { "@type": "Organization", "name": "European Commission" }, "certificationIdentification": "123456" }',
          source: SOURCES.merchant,
          effort: "15-60 min"
        }
      )
    );

  if (org.selfRated)
    findings.push(
      finding(
        "warning",
        "Star ratings about your own business won't show",
        "Google ignores review and rating markup that a business writes about itself (self-serving reviews) on Organization and LocalBusiness. It can also count as spammy structured data.",
        `aggregateRating or review is set on the ${org.selfRated}.`,
        "Remove ratings from your Organization or LocalBusiness block. Keep product ratings on each Product, and collect business reviews on your Google Business Profile.",
        { source: SOURCES.review, effort: "15-30 min" }
      )
    );

  const merchantProsCons = offered.filter((product) => product.pros || product.cons);
  if (merchantProsCons.length)
    findings.push(
      finding(
        "notice",
        "Pros and cons markup on product pages won't show",
        "Google shows pros and cons only for editorial product reviews, not for shop product pages or customer reviews.",
        `positiveNotes or negativeNotes on ${listed([...new Set(merchantProsCons.map((product) => product.label))])}.`,
        "Keep the visible pros and cons for shoppers, and put pros and cons markup on your review or buying-guide articles instead.",
        { source: SOURCES.proscons, confidence: "needs-review", effort: "15-30 min" }
      )
    );
  const reviewNoNotes = rows.filter(
    (page) =>
      page.storeFacts.editorialReviews &&
      !page.storeFacts.editorialProsCons &&
      PROS_CONS_HEADINGS.test(page.rendered?.bodyText || page.rendered?.bodySample || "")
  );
  if (reviewNoNotes.length)
    findings.push(
      finding(
        "notice",
        "Review pages list pros and cons without markup",
        "Editorial product reviews can show a pros and cons list in Google results, which lifts clicks. These pages already have the list on the page.",
        `${listed(reviewNoNotes.map(label))} ${forCount(reviewNoNotes.length, "shows", "show")} pros and cons, but the Review markup has no positiveNotes or negativeNotes.`,
        "Add positiveNotes and negativeNotes (each an ItemList of ListItem names) to the Review, matching the visible list.",
        { source: SOURCES.proscons, effort: "15-30 min" }
      )
    );

  /** @type {Map<string, string>} */
  const collectionLinks = new Map();
  for (const page of pages) {
    for (const link of [...(page.rendered?.links || []), ...(page.rendered?.internalLinks || [])]) {
      const href = typeof link === "string" ? link : link?.href || "";
      if (SHOPIFY_COLLECTION_PRODUCT.test(href) && !collectionLinks.has(pathOf(href)))
        collectionLinks.set(pathOf(href), label(page));
    }
  }
  const badCanonicals = pages.filter((page) => {
    const url = page.finalUrl || page.url || "";
    if (!SHOPIFY_COLLECTION_PRODUCT.test(url)) return false;
    const canonical = page.rendered?.canonical || page.static?.canonical || "";
    return !canonical || SHOPIFY_COLLECTION_PRODUCT.test(canonical);
  });
  if (collectionLinks.size >= 2 || badCanonicals.length)
    findings.push(
      finding(
        badCanonicals.length ? "warning" : "notice",
        "Collection product URLs duplicate your product pages",
        "Shopify serves every product at /products/name and again at /collections/any/products/name. Linking to the collection version spreads link value over copies and wastes crawl budget.",
        [
          collectionLinks.size &&
            `${plural(collectionLinks.size, "internal link")} ${forCount(collectionLinks.size, "points", "point")} at collection product URLs, such as ${listed([...collectionLinks.keys()])}`,
          badCanonicals.length &&
            `${listed(badCanonicals.map(label))} ${badCanonicals.length === 1 ? "has" : "have"} no canonical to /products/`
        ]
          .filter(Boolean)
          .join("; ") + ".",
        "In your theme's product card, link with {{ product.url }} instead of {{ product.url | within: collection }}, and keep the canonical on /products/name.",
        { source: "https://shopify.dev/docs/api/liquid/filters/within", effort: "15-30 min" }
      )
    );

  const merchant = googleListings?.merchant;
  if (merchant?.checked && products.length) {
    const mismatches = merchantPageMismatches(products, merchant.products || []);
    if (mismatches.length)
      findings.push(
        finding(
          "critical",
          "Merchant Center price or stock differs from the page",
          "Google disapproves products and can suspend your Merchant Center account when the feed price or stock doesn't match the product page. AI shopping assistants that read both lose trust in your listings.",
          `${listed(
            mismatches.map((row) =>
              [
                row.label,
                row.feedPrice != null ? `feed ${row.feedPrice} vs page ${row.pagePrice}` : "",
                row.feedStock
                  ? `feed ${row.feedStock.replace("_", " ")} vs page ${row.pageStock.replace("_", " ")}`
                  : ""
              ]
                .filter(Boolean)
                .join(": ")
            )
          )}.`,
          "Update the feed from the same source as the page (or turn on automatic item updates in Merchant Center), then fetch the feed again.",
          { source: "https://support.google.com/merchants/answer/6324371", effort: "30-60 min", workType: "technical" }
        )
      );
  }
  findings.push(
    ...adultLabelFindings(products, googleListings),
    ...freeListingFindings(googleListings),
    ...expiredItemFindings(products),
    ...saleClaimFindings(pages, priceHistory, now, label),
    ...reviewVerificationFindings(pages, label),
    ...ebookAccessibilityFindings(pages, label),
    ...model3dFindings(pages, label),
    ...apparelFindings(pages, label),
    ...localePriceFindings(pages, label),
    ...markupPriceFindings(pages, label),
    ...leftoverCodeFindings(pages, label)
  );
  return findings;
}

const APPAREL_CATEGORY = /\b(apparel|clothing|clothes|shoes|footwear)\b/i;
const APPAREL_NAME =
  /\b(t-?shirts?|tees?|shirts?|blouses?|dress(?:es)?|jeans|trousers|pants|shorts|skirts?|leggings|jackets?|coats?|hoodies?|sweaters?|jumpers?|cardigans?|sweatshirts?|socks|shoes|sneakers|trainers|boots|sandals|heels|loafers|swimsuits?|bikinis?|bras?|underwear)\b/i;
/** @type {ReadonlyArray<readonly ["color" | "size" | "gender" | "age", string]>} */
const WEAR_FIELDS = Object.freeze([
  ["color", "color"],
  ["size", "size"],
  ["gender", "audience with suggestedGender"],
  ["age", "audience with an age"]
]);

/** @param {{ name?: string, category?: string }} product @returns {boolean} */
export function looksLikeApparel(product = {}) {
  return APPAREL_CATEGORY.test(product.category || "") || APPAREL_NAME.test(product.name || "");
}

/** @param {AuditPage[]} pages @param {PageLabel} label */
function apparelFindings(pages, label) {
  /** @type {Map<string, string[]>} */
  const missing = new Map(WEAR_FIELDS.map(([key]) => [key, []]));
  let checked = 0;
  for (const page of pages) {
    const products = (page.storeFacts?.products || []).filter((product) => product.hasOffer || product.inGroup);
    if (!products.some(looksLikeApparel)) continue;
    checked += 1;
    const variesBy = (page.storeFacts?.groups || []).flatMap((group) => group.variesBy || []).join(" ");
    for (const [key] of WEAR_FIELDS) {
      const inGroup = (key === "color" && /color/i.test(variesBy)) || (key === "size" && /size/i.test(variesBy));
      if (!inGroup && !products.some((product) => product.wear?.[key])) missing.get(key)?.push(label(page));
    }
  }
  const gaps = WEAR_FIELDS.filter(([key]) => missing.get(key)?.length);
  if (!checked || !gaps.length) return [];
  return [
    finding(
      "notice",
      "Clothing products leave out size, colour or who they're for",
      "Google's Shopping results, virtual try-on and AI shopping answers filter clothes and shoes by size, colour, gender and age group. Merchant Center needs these attributes for apparel in many countries, and product markup is where Google can read them from the page.",
      `${gaps
        .map(([key, field]) => `${field} missing on ${plural(missing.get(key)?.length || 0, "clothing page")}`)
        .join("; ")}, such as ${listed([...new Set(gaps.flatMap(([key]) => missing.get(key) || []))])}.`,
      "Add color and size to each Product (or to each variant in a ProductGroup, with variesBy), and an audience of type PeopleAudience with suggestedGender and suggestedAge (or suggestedMinAge) on the product or its group.",
      {
        source: "https://developers.google.com/search/docs/appearance/structured-data/merchant-listing",
        effort: "30-90 min"
      }
    )
  ];
}

const ADULT_PRODUCT =
  /\b(sex ?toys?|adult ?toys?|vibrators?|dildos?|butt ?plugs?|anal (beads|plugs?|toys?)|cock ?rings?|strap-?ons?|masturbat\w*|fleshlights?|bdsm|bondage|fetish|erotic\w*|sexual wellness|sexual pleasure|adult novelt\w*|adult (films?|dvds?|videos?|magazines?)|porn\w*|lingerie,? sexy|sexy lingerie|crotchless)\b/i;
const ADULT_CATEGORY = /(^|>|\/)\s*(adult|mature|sex(ual)? (toys|wellness))\b/i;

/** @param {{ name?: string, category?: string }} [product] */
export function looksAdultProduct(product = {}) {
  return ADULT_CATEGORY.test(product.category || "") || ADULT_PRODUCT.test(`${product.name} ${product.category}`);
}

/** @param {StoreProduct[]} products @param {GoogleListings | null} googleListings */
function adultLabelFindings(products, googleListings) {
  const adultInFeed = new Set(
    (googleListings?.merchant?.checked ? googleListings.merchant.products || [] : [])
      .filter((item) => item?.productAttributes?.adult === true)
      .map((item) => urlKey(item.productAttributes?.link || ""))
      .filter(Boolean)
  );
  const missing = products.filter(
    (product) =>
      product.hasOffer &&
      !product.adultLabel &&
      (adultInFeed.has(urlKey(product.url || product.page)) ||
        adultInFeed.has(urlKey(product.page)) ||
        looksAdultProduct(product))
  );
  if (!missing.length) return [];
  const fromFeed = missing.filter(
    (product) => adultInFeed.has(urlKey(product.url || product.page)) || adultInFeed.has(urlKey(product.page))
  ).length;
  return [
    finding(
      "warning",
      "Adult products aren't labelled in markup",
      "Google asks stores to mark sexually suggestive or adult products with hasAdultConsideration in Product markup and the adult attribute in Merchant Center. Unlabelled adult products can be disapproved or shown to the wrong audience in Shopping results.",
      `${listed([...new Set(missing.map((product) => product.label))])} ${missing.length === 1 ? "looks" : "look"} adult-only but ${missing.length === 1 ? "has" : "have"} no hasAdultConsideration${fromFeed ? ` (${fromFeed} marked adult in your Merchant Center feed)` : ""}.`,
      "Add hasAdultConsideration with SexualContentConsideration to the Offer of each adult product, and set adult to yes in Merchant Center (or on the whole account if most of the store is adult). If a product isn't adult, ignore this.",
      {
        snippet:
          '"offers": { "@type": "Offer", "hasAdultConsideration": "https://schema.org/SexualContentConsideration" }',
        source: SOURCES.merchant,
        effort: "15-30 min",
        confidence: "likely"
      }
    )
  ];
}

const NAME_WORD = /[\p{L}\p{N}]{4,}/gu;
/** @param {string} [value] */
const parentPath = (value = "") => {
  try {
    const url = new URL(value);
    const parts = url.pathname.replace(/\/+$/, "").split("/").filter(Boolean);
    if (parts.length < 2 || /^products?$/i.test(parts[parts.length - 2])) return "";
    return `${url.origin}/${parts.slice(0, -1).join("/")}`;
  } catch {
    return "";
  }
};

/** @param {StoreProduct[]} [products] */
export function expiredItemPlan(products = []) {
  const live = products.filter((product) => product.hasOffer && product.availability === "in_stock");
  /** @param {StoreProduct} product */
  const words = (product) =>
    new Set((product.name.toLowerCase().match(NAME_WORD) || []).filter((word) => !/^\d+$/.test(word)));
  return products
    .filter((product) => product.hasOffer && (product.availability === "out_of_stock" || product.stockState))
    .map((product) => {
      const own = words(product);
      const parent = parentPath(product.page);
      const alternatives = live
        .map((item) => ({ item, shared: [...words(item)].filter((word) => own.has(word)).length }))
        .filter(
          ({ item, shared }) =>
            item.page !== product.page && (shared > 0 || (parent && parentPath(item.page) === parent))
        )
        .sort((a, b) => b.shared - a.shared)
        .slice(0, 3)
        .map(({ item }) => item.url || item.page);
      const state = product.stockState || "out_of_stock";
      const action =
        state === "discontinued"
          ? alternatives.length || parent
            ? "301 redirect"
            : "410 gone"
          : state === "sold"
            ? "Keep 30 days, then 301"
            : "Keep live with alternatives";
      return {
        name: product.name,
        page: product.page,
        label: product.label,
        state,
        action,
        redirectTo: action.includes("301") ? alternatives[0] || parent : "",
        alternatives
      };
    });
}

/** @param {StoreProduct[]} products */
function expiredItemFindings(products) {
  const plan = expiredItemPlan(products);
  if (!plan.length) return [];
  return [
    finding(
      "notice",
      "Out-of-stock, sold and discontinued items need a plan",
      "Removing unavailable products returns 404s that lose their links and rankings, while leaving dead pages up frustrates shoppers. Each item needs the right choice: keep it with alternatives, redirect it, or mark it gone.",
      `${listed(plan.map((row) => `${row.label} (${row.state.replace("_", " ")}: ${row.action.toLowerCase()})`))}.`,
      "Keep items that will come back in search with an OutOfStock offer, in-stock alternatives and a back-in-stock signup. Redirect discontinued items to the closest product or their category, and answer 410 only when nothing is close. The Fix Pack lists each item with its target.",
      { source: "https://www.botify.com/blog/expired-content-seo", workType: "review", confidence: "needs-review" }
    )
  ];
}

/** @type {[RegExp, string[]][]} */
const CURRENCY_SYMBOLS = [
  [/(?:US\$|USD)\s?\d/g, ["USD"]],
  [/(?:C\$|CA\$|CAD)\s?\d/g, ["CAD"]],
  [/(?:A\$|AU\$|AUD)\s?\d/g, ["AUD"]],
  [/(?:£|GBP)\s?\d|\d\s?(?:£|GBP)\b/g, ["GBP"]],
  [/(?:€|EUR)\s?\d|\d\s?(?:€|EUR)\b/g, ["EUR"]],
  [/(?:₹|INR|Rs\.?)\s?\d/g, ["INR"]],
  [/(?:¥|JPY|CNY|RMB)\s?\d/g, ["JPY", "CNY"]],
  [/(?:^|[^A-Z$])\$\s?\d/g, ["USD", "CAD", "AUD", "NZD", "SGD", "HKD", "MXN"]]
];

/** @param {unknown} [text] */
export function visibleCurrencies(text = "") {
  const counts = CURRENCY_SYMBOLS.map(([pattern, codes]) => ({
    codes,
    count: (String(text).match(pattern) || []).length
  }))
    .filter((row) => row.count)
    .sort((a, b) => b.count - a.count);
  return counts.length ? counts[0].codes : [];
}

/** @param {AuditPage[]} pages @param {PageLabel} label */
function localePriceFindings(pages, label) {
  /** @type {string[]} */
  const mismatched = [];
  for (const page of pages) {
    const products = page.storeFacts?.products?.filter((product) => product.currency) || [];
    if (!products.length) continue;
    const shown = visibleCurrencies(page.rendered?.bodyText || "");
    if (!shown.length) continue;
    const wrong = products.find((product) => !shown.includes(product.currency));
    if (wrong)
      mismatched.push(`${label(page)} (markup ${wrong.currency}, page shows ${shown.length > 1 ? "$" : shown[0]})`);
  }
  if (!mismatched.length) return [];
  return [
    finding(
      "warning",
      "Product markup currency doesn't match the price shown",
      "Google and AI shopping assistants compare the markup price with the page. When a country or language version shows one currency but the markup says another, Google drops the price or disapproves the product, and shoppers see the wrong price.",
      `${listed(mismatched)}.`,
      "Output priceCurrency and price from the same currency and price the visitor sees on each country or language URL, not from the store's base currency.",
      {
        source: "https://developers.google.com/search/docs/appearance/structured-data/merchant-listing",
        effort: "30-90 min"
      }
    )
  ];
}

/** @type {Readonly<Record<string, string>>} */
const PRICE_SYMBOLS = Object.freeze({
  USD: "US\\$|USD|\\$",
  CAD: "C\\$|CA\\$|CAD|\\$",
  AUD: "A\\$|AU\\$|AUD|\\$",
  NZD: "NZ\\$|NZD|\\$",
  GBP: "£|GBP",
  EUR: "€|EUR",
  INR: "₹|INR|Rs\\.?",
  JPY: "¥|JPY|円"
});

/** @param {string} raw @returns {number} "1,299.00", "1.299,00", "12,99" or "29" as a number */
export function priceNumber(raw) {
  const value = String(raw || "").trim();
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(value)) return Number(value.replace(/,/g, ""));
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(value)) return Number(value.replace(/\./g, "").replace(",", "."));
  if (/^\d+,\d{1,2}$/.test(value)) return Number(value.replace(",", "."));
  return Number(value.replace(/,/g, ""));
}

/** @param {string} text the page's visible text @param {string} currency an ISO code from the markup
 * @returns {number[]} the amounts shown next to that currency's symbol or code */
export function shownPrices(text, currency) {
  const symbol = PRICE_SYMBOLS[currency];
  if (!symbol) return [];
  const amount = "(\\d[\\d.,]*\\d|\\d)";
  const pattern = new RegExp(`(?:${symbol})\\s?${amount}|${amount}\\s?(?:${symbol})(?![A-Za-z])`, "g");
  /** @type {number[]} */
  const out = [];
  for (const match of String(text || "").matchAll(pattern)) {
    const value = priceNumber(match[1] || match[2]);
    if (Number.isFinite(value) && value > 0) out.push(value);
  }
  return out;
}

/** @param {AuditPage[]} pages @param {PageLabel} label */
function markupPriceFindings(pages, label) {
  /** @type {string[]} */
  const mismatched = [];
  for (const page of pages) {
    const products = page.storeFacts?.products?.filter((product) => product.hasOffer) || [];
    if (products.length !== 1) continue;
    const [product] = products;
    if (product.inGroup || product.offerCount > 1 || !product.currency) continue;
    const price = Number(String(product.price).replace(/[^\d.]/g, ""));
    if (!(price > 0)) continue;
    const shown = shownPrices(page.rendered?.bodyText || "", product.currency);
    if (shown.length < 1 || shown.some((value) => Math.abs(value - price) < 0.01)) continue;
    mismatched.push(
      `${label(page)} (markup ${product.currency} ${price}, page shows ${shown.slice(0, 2).join(" and ")})`
    );
  }
  if (!mismatched.length) return [];
  return [
    finding(
      "warning",
      "Product markup price doesn't match the price shown",
      "Google reads the price in Product markup for rich results, price-drop alerts and Shopping, and checks it against the page. When the markup says one price and the page shows another, Google drops the price or flags the product, and price alerts go out with the wrong number.",
      `${listed(mismatched)}.`,
      "Output the Offer price from the same value the page shows, including any sale price, so both change together. Check it after a sale starts or ends.",
      {
        source: "https://developers.google.com/search/docs/appearance/structured-data/merchant-listing",
        effort: "30-60 min"
      }
    )
  ];
}

export const APP_ASSET =
  /\/wp-content\/plugins\/|cdn\.shopify\.com\/(s\/files\/[^?#]*\/assets\/|extensions\/)|\/apps\/|\/cdn\/shop\/t\/\d+\/assets\//i;
const LIQUID_MISSING = /Liquid error[^:]*:\s*(?:Could not find asset\s+)?(?:snippets\/)?([\w.-]+\.liquid)?/gi;

/** @param {import("./audit/types").RenderedPageFacts} [rendered] */
export function leftoverAppCode(rendered = {}) {
  const missingAssets = (rendered.assetHeaders || [])
    .filter(
      (asset) =>
        Number(asset.status) >= 400 && ["script", "stylesheet"].includes(asset.type) && APP_ASSET.test(asset.url || "")
    )
    .map((asset) => cleanText(String(asset.url), 200))
    .slice(0, 6);
  const liquidErrors = [...String(rendered.bodyText || "").matchAll(LIQUID_MISSING)]
    .map((match) => match[1] || "Liquid error")
    .slice(0, 6);
  return missingAssets.length || liquidErrors.length
    ? { missingAssets, liquidErrors: [...new Set(liquidErrors)] }
    : null;
}

/** @param {AuditPage[]} pages @param {PageLabel} label */
function leftoverCodeFindings(pages, label) {
  const hits = /** @type {(AuditPage & { leftoverCode: NonNullable<ReturnType<typeof leftoverAppCode>> })[]} */ (
    pages.filter((page) => page.leftoverCode)
  );
  if (!hits.length) return [];
  const assets = [...new Set(hits.flatMap((page) => page.leftoverCode.missingAssets))];
  const liquid = [...new Set(hits.flatMap((page) => page.leftoverCode.liquidErrors))];
  return [
    finding(
      "warning",
      "Leftover code from removed apps or plugins",
      "Apps and plugins often leave snippets in the theme after they are removed. The page still asks for their files, which fail, slow every page and can print errors that shoppers and Google see.",
      [
        assets.length && `Missing app files: ${listed(assets.map((url) => pathOf(url)))}`,
        liquid.length && `Liquid errors shown on the page: ${listed(liquid)}`,
        `on ${listed(hits.map(label))}`
      ]
        .filter(Boolean)
        .join("; ") + ".",
      "Remove the include or render tag for each missing snippet from theme.liquid and your section files (or the enqueue call in your WordPress theme), then delete the leftover snippet files.",
      { effort: "15-60 min", workType: "code" }
    )
  ];
}

/** @typedef {{ pages?: AuditPage[], url?: string, origin?: string, crawlerAccess?: { ai?: { agent?: string, allowed?: boolean }[] } | null }} StoreReport */

/** @param {StoreReport} [report] */
export function expiredItemsCsvRows(report = {}) {
  const plan = expiredItemPlan(siteStore(report.pages || []).products);
  if (!plan.length) return [];
  return [
    ["Item", "Page", "Status", "Action", "Redirect to", "In-stock alternatives"],
    ...plan.map((row) => [
      row.name,
      row.page,
      row.state.replace("_", " "),
      row.action,
      row.redirectTo,
      row.alternatives.join(" ")
    ])
  ];
}

/** @param {StoreProduct} product @param {StoreOrg} org */
function feedCountry(product, org) {
  return product.shipCountry || org.country || CURRENCY_COUNTRY[product.currency] || "";
}

/** @param {StoreReport} [report] */
function feedProducts(report = {}) {
  const { products, org } = siteStore(report.pages || []);
  const seen = new Set();
  return {
    org,
    products: products.filter((product) => {
      const key = product.sku || product.gtin || urlKey(product.url || product.page) + product.name;
      if (!product.hasOffer || !product.name || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
  };
}

/** @param {StoreReport} [report] */
export function storeProducts(report = {}) {
  return feedProducts(report).products;
}

/** @param {unknown[][]} rows */
const tsv = (rows) =>
  `${rows
    .map((row) =>
      row
        .map((cell) =>
          String(cell ?? "")
            .replace(/[\t\r\n]+/g, " ")
            .replace(/\p{Cs}/gu, "")
        )
        .join("\t")
    )
    .join("\n")}\n`;
/** @param {StoreProduct} product */
const priceCell = (product) => {
  const digits = String(product.price || "").replace(/[^\d.,]/g, "");
  const amount = !digits || /^\d+(\.\d{1,2})?$/.test(digits) ? digits : priceNumber(digits) || "";
  return amount ? `${amount}${product.currency ? ` ${product.currency}` : ""}` : "";
};
/** @param {string} value */
const feedStockOf = (value) => {
  if (!value) return "in_stock";
  if (["in_stock", "out_of_stock", "pre_order", "backorder"].includes(value)) return value;
  return value === "madetoorder" ? "backorder" : "out_of_stock";
};
/** @type {Record<string, string>} */
const GOOGLE_STOCK = { in_stock: "in stock", out_of_stock: "out of stock", pre_order: "preorder" };
/** @param {string | undefined} value */
const hostOf = (value) => {
  try {
    return new URL(String(value)).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

/** @param {StoreReport} [report] */
export function storeFeedFiles(report = {}) {
  const { products, org } = feedProducts(report);
  if (!products.length) return [];
  const seller = org.name || hostOf(report.url || report.origin);
  /** @param {StoreProduct} product @param {number} index */
  const id = (product, index) => product.sku || product.gtin || `item-${index + 1}`;
  const chatgpt = tsv([
    [
      "item_id",
      "title",
      "description",
      "url",
      "brand",
      "price",
      "availability",
      "image_url",
      "seller_name",
      "target_countries",
      "store_country",
      "gtin",
      "mpn",
      "is_eligible_search",
      "is_eligible_checkout"
    ],
    ...products.map((product, index) => [
      id(product, index),
      product.name.slice(0, 150),
      product.description || product.name,
      product.url || product.page,
      product.brand || seller,
      priceCell(product),
      feedStockOf(product.availability),
      product.image,
      seller,
      feedCountry(product, org),
      org.country || feedCountry(product, org),
      product.gtin,
      product.mpn,
      "true",
      "false"
    ])
  ]);
  const google = tsv([
    ["id", "title", "description", "link", "image_link", "availability", "price", "brand", "gtin", "mpn", "condition"],
    ...products.map((product, index) => [
      id(product, index),
      product.name.slice(0, 150),
      product.description || product.name,
      product.url || product.page,
      product.image,
      GOOGLE_STOCK[feedStockOf(product.availability)] || feedStockOf(product.availability),
      priceCell(product),
      product.brand || seller,
      product.gtin,
      product.mpn,
      "new"
    ])
  ]);
  return [
    { path: "feeds/chatgpt-products.tsv", content: chatgpt },
    { path: "feeds/perplexity-products.tsv", content: google }
  ];
}

export const STORE_FEED_DESCRIPTIONS = {
  "feeds/chatgpt-products.tsv": `Product feed in the ChatGPT merchant format (${SOURCES.chatgpt}), made from the products on your pages. Check the countries column, then claim your business in ChatGPT Business Hub (https://chatgpt.com/business-hub) and connect this feed there.`,
  "expired-items.csv":
    "Each out-of-stock, sold or discontinued product with what to do (keep, redirect or 410), where to redirect it and in-stock alternatives to show.",
  "feeds/perplexity-products.tsv":
    "The same products in the Google Shopping format that the Perplexity merchant program and Merchant Center accept."
};

export const FREE_LISTING_UNCLICKED_IMPRESSIONS = 100;

/** @param {GoogleListings | null} [googleListings] */
export function freeListingSummary(googleListings = null) {
  const report = googleListings?.merchant?.freeListings;
  if (!report?.checked) return null;
  const links = new Map(
    (googleListings?.merchant?.products || [])
      .filter((item) => item?.offerId)
      .map((item) => [String(item.offerId).toLowerCase(), item.productAttributes?.link || ""])
  );
  const rows = (report.products || []).map((row) => {
    const link = links.get(String(row.offerId).toLowerCase()) || "";
    return {
      offerId: row.offerId,
      title: row.title || row.offerId,
      link,
      label: link ? pathOf(link) : row.offerId,
      clicks: Number(row.clicks) || 0,
      impressions: Number(row.impressions) || 0,
      ctr: row.impressions ? Math.round((Number(row.clicks) / Number(row.impressions)) * 1000) / 10 : 0
    };
  });
  const clicks = rows.reduce((sum, row) => sum + row.clicks, 0);
  const impressions = rows.reduce((sum, row) => sum + row.impressions, 0);
  return {
    days: report.days || 28,
    products: rows.length,
    clicks,
    impressions,
    ctr: impressions ? Math.round((clicks / impressions) * 1000) / 10 : 0,
    top: rows.filter((row) => row.clicks > 0).slice(0, 8),
    unclicked: rows
      .filter((row) => !row.clicks && row.impressions >= FREE_LISTING_UNCLICKED_IMPRESSIONS)
      .sort((a, b) => b.impressions - a.impressions)
      .slice(0, 8)
  };
}

/** @param {GoogleListings | null} googleListings */
function freeListingFindings(googleListings) {
  const summary = freeListingSummary(googleListings);
  if (!summary?.unclicked.length) return [];
  return [
    finding(
      "notice",
      "Free Shopping listings are seen but never clicked",
      `Google showed these products in free Shopping listings for the last ${summary.days} ${forCount(summary.days, "day", "days")} and nobody clicked. The title, main image or price usually loses the click to the listings around it.`,
      `${listed(summary.unclicked.map((row) => `${row.title} (${row.impressions} ${forCount(row.impressions, "impression", "impressions")}, 0 clicks)`))}.`,
      "Put the product type and the detail buyers compare (size, material, model) at the start of the title, use a clean main image on a plain background, and check the price and shipping against the listings next to yours.",
      {
        ...(summary.unclicked[0].link ? { pageUrl: summary.unclicked[0].link } : {}),
        source: "https://support.google.com/merchants/answer/9199328",
        effort: "30-60 min",
        workType: "content"
      }
    )
  ];
}

/** @param {StoreReport} [report] @param {{ googleListings?: GoogleListings | null }} [options] */
export function buildStoreMarkupAudit(report = {}, { googleListings = null } = {}) {
  const pages = report.pages || [];
  const { products, org } = siteStore(pages);
  const offered = products.filter((product) => product.hasOffer);
  const freeListings = freeListingSummary(googleListings);
  if (!offered.length) return freeListings ? { status: "listings", freeListings } : { status: "skipped" };
  /** @param {number} count */
  const share = (count) => count / offered.length;
  const productPages = pages.filter((page) => /\/products?\//i.test(page.finalUrl || page.url || ""));
  const productPagesWithSchema = productPages.filter((page) => page.storeFacts?.products?.length).length;
  const access = report.crawlerAccess?.ai || [];
  const shoppingBots = access.filter((bot) =>
    /OAI-SearchBot|ChatGPT-User|PerplexityBot|Google-Extended|Googlebot/i.test(bot.agent || "")
  );
  const groups = pages.flatMap((page) => page.storeFacts?.groups || []);
  const needsGroups = offered.some((product) => product.offerCount > 1 && !product.inGroup);
  const mismatches = googleListings?.merchant?.checked
    ? merchantPageMismatches(products, googleListings.merchant.products || []).length
    : null;
  const parts = [
    {
      id: "schema",
      label: "Product markup on product pages",
      max: 20,
      value: productPages.length ? productPagesWithSchema / productPages.length : 1
    },
    {
      id: "offer",
      label: "Price, currency and stock",
      max: 20,
      value: share(offered.filter((product) => product.price && product.currency && product.availability).length)
    },
    {
      id: "identifiers",
      label: "GTIN or brand and MPN",
      max: 15,
      value: share(offered.filter((product) => product.gtin || (product.brand && product.mpn)).length)
    },
    {
      id: "content",
      label: "Image and description",
      max: 10,
      value: share(offered.filter((product) => product.image && product.description.length >= 50).length)
    },
    {
      id: "policies",
      label: "Shipping and returns",
      max: 10,
      value:
        ((org.shipping || offered.some((product) => product.shipping) ? 1 : 0) +
          (org.returns || offered.some((product) => product.returns) ? 1 : 0)) /
        2
    },
    {
      id: "ratings",
      label: "Product ratings",
      max: 5,
      value: share(offered.filter((product) => product.rated).length)
    },
    {
      id: "variants",
      label: "Variants as ProductGroup",
      max: 5,
      value: needsGroups
        ? 0
        : groups.length
          ? groups.filter((group) => group.variants && group.variesBy.length).length / groups.length
          : 1
    },
    {
      id: "crawlers",
      label: "AI shopping crawlers allowed",
      max: 10,
      value: shoppingBots.length ? shoppingBots.filter((bot) => bot.allowed).length / shoppingBots.length : 1
    },
    { id: "feed", label: "Merchant feed matches pages", max: 5, value: mismatches == null ? 0.5 : mismatches ? 0 : 1 }
  ].map((part) => ({ ...part, points: Math.round(Math.min(1, Math.max(0, part.value)) * part.max) }));
  const score = parts.reduce((total, part) => total + part.points, 0);
  return {
    status: "ready",
    score,
    grade: score >= 85 ? "Ready" : score >= 60 ? "Partly ready" : "Not ready",
    products: offered.length,
    feedProducts: feedProducts(report).products.length,
    merchantChecked: mismatches != null,
    parts: parts.map(({ id, label, max, points }) => ({ id, label, max, points })),
    ...(freeListings ? { freeListings } : {})
  };
}

const EU_REGIONS = new Set(
  "AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE".split(" ")
);
const EU_LANGUAGES = new Set("de fr it es nl pl pt sv da fi cs sk hu ro bg el hr sl et lv lt mt ga lb".split(" "));
const STRUCK_PRICE =
  /<(s|del|strike)\b[^>]*>([\s\S]{0,240}?)<\/\1>|<[a-z]+\b[^>]*class=["'][^"']*\b(?:compare[-_]?at|was[-_]?price|old[-_]?price|price--compare|original[-_]?price|price[-_]?was)\b[^"']*["'][^>]*>([\s\S]{0,240}?)<\//gi;
const PERCENT_OFF =
  /(?:^|[\s(])[-−–]\s?\d{1,2}\s?%|\b\d{1,2}\s?%\s?(?:off|rabatt|de descuento|de réduction|de remise|korting|sconto|zniżki|desconto|rabat)\b/i;
const LOWEST_PRICE_TEXT =
  /lowest price|lowest.{0,40}30|niedrigste[rn]?\s+(?:gesamt)?preis|tiefstpreis|prix le plus bas|precio más bajo|prezzo più basso|laagste prijs|najniższa cena|preço mais baixo|lägsta pris|laveste pris|alhaisin hinta|nejnižší cena|najnižšia cena|legalacsonyabb ár|cel mai mic preț|(?:price|preis|prix|precio|prezzo|prijs|cena|preço|pris|hinta)[^.\n]{0,40}30[- ](?:days|tage[n]?|jours|días|giorni|dagen|dni|dias|dagar|dage|päivän|dní)|30[- ](?:days|tage[n]?|jours|días|giorni|dagen|dni|dias|dagar|dage|päivän|dní)[^.\n]{0,40}(?:price|preis|prix|precio|prezzo|prijs|cena|preço|pris|hinta)/i;
const REFERENCE_PRICE_LABEL =
  /\b(?:UVP|RRP|MSRP|PVP|SRP)\b|unverbindliche|empfohlene[rn]? (?:Verkaufs)?preis|prix (?:de vente )?conseillé|precio (?:de venta )?recomendado|prezzo (?:di vendita )?consigliato|adviesprijs|list price|recommended retail/i;
/** @type {[string, RegExp][]} */
const REVIEW_WIDGETS = [
  ["Judge.me", /cdn\.judge\.me|class=["'][^"']*\bjdgm-|id=["']judgeme_/i],
  ["Yotpo", /(?:cdn-widgetsrepository|staticw2)\.yotpo\.com|class=["'][^"']*\byotpo[-_ ]/i],
  ["Trustpilot", /widget\.trustpilot\.com|class=["'][^"']*\btrustpilot-widget\b/i],
  ["Okendo", /(?:cdn-static|d3hw6dc1ow8pp2)\.okendo\.io|data-oke-|class=["'][^"']*\boke-w/i],
  ["Reviews.io", /widget\.reviews\.io|class=["'][^"']*\breviewsio/i],
  [
    "Stamped",
    /cdn\d?\.stamped\.io|id=["']stamped-main-widget|class=["'][^"']*\bstamped-(?:main-widget|product-reviews)/i
  ],
  ["Loox", /loox\.io\/widget|id=["']looxReviews/i]
];
const REVIEW_VERIFICATION =
  /verified (?:buyer|purchase|purchaser|customer|owner|review)|reviews? (?:are|is) (?:checked|verified|moderated|collected)|how (?:we|reviews are) (?:verif|check|collect|moderat)|review (?:policy|guidelines)|verifizierte?[rns]? (?:kauf|käufer|bewertung)|avis vérifiés?|achat vérifié|compra verificada|acquisto verificato|geverifieerde|zweryfikowan/i;

/** @param {unknown} [value] */
const moneyAmount = (value = "") => {
  const match = String(value)
    .replace(/<[^>]+>/g, " ")
    .match(/\d{1,3}(?:[.,\s]\d{3})*(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?/);
  if (!match) return null;
  let raw = match[0].replace(/\s/g, "");
  const decimal = raw.match(/[.,](\d{1,2})$/);
  raw = decimal ? `${raw.slice(0, -decimal[0].length).replace(/[.,]/g, "")}.${decimal[1]}` : raw.replace(/[.,]/g, "");
  const amount = Number(raw);
  return Number.isFinite(amount) && amount > 0 ? amount : null;
};

/** @param {string} [lang] @param {string} [currency] */
export function isEuOrUkLocale(lang = "", currency = "") {
  const region = String(lang || "").split(/[-_]/)[1] || "";
  return isEuLocale(lang, currency) || region.toUpperCase() === "GB" || String(currency).toUpperCase() === "GBP";
}

/** @param {string} [lang] @param {string} [currency] */
export function isEuLocale(lang = "", currency = "") {
  const [primary = "", region = ""] = String(lang || "")
    .toLowerCase()
    .split(/[-_]/);
  if (region) return EU_REGIONS.has(region.toUpperCase());
  return EU_LANGUAGES.has(primary) || String(currency).toUpperCase() === "EUR";
}

const MODEL_3D = /<model-viewer\b|"@type"\s*:\s*"3DModel"|\.(?:glb|gltf|usdz)(?:["'?#\s])/i;
const SHOWN_IN_3D =
  /\b(sofas?|couch(?:es)?|armchairs?|chairs?|tables?|desks?|beds?|mattress(?:es)?|wardrobes?|dressers?|bookcases?|shelv(?:es|ing)|cabinets?|lamps?|rugs?|stools?|sideboards?|sneakers|trainers|shoes|boots|sandals|heels|loafers)\b/i;
const SHOWN_IN_3D_CATEGORY = /\b(furniture|home (?:&|and) garden|shoes|footwear)\b/i;

/** @param {AuditPage[]} pages @param {PageLabel} label */
function model3dFindings(pages, label) {
  const candidates = pages.filter((page) =>
    (page.storeFacts?.products || []).some(
      (product) =>
        product.hasOffer && (SHOWN_IN_3D.test(product.name || "") || SHOWN_IN_3D_CATEGORY.test(product.category || ""))
    )
  );
  if (candidates.length < 3 || pages.some((page) => page.storeLegal?.model3d)) return [];
  return [
    finding(
      "notice",
      "Furniture and shoes have no 3D model to show in Google",
      "Google can show home goods and shoes in 3D in Search and Shopping, in some countries (the US first), from a 3D model linked in Merchant Center. That needs a GLB or glTF model of the product, and none of these pages has one.",
      `${plural(candidates.length, "product page")} for furniture or shoes, such as ${listed(candidates.map(label))}, and no 3D model (model-viewer, a .glb or .usdz file, or 3DModel markup) on any page.`,
      "Start with your best sellers: get a GLB model (under 15 MB) from your supplier or a 3D scanning app, add its URL as the 3D model link [virtual_model_link] in your Merchant Center feed, and show it on the product page with the model-viewer element. Google reviews each model before it shows, which can take up to two weeks.",
      {
        source: "https://support.google.com/merchants/answer/13674896",
        effort: "2-4 hours"
      }
    )
  ];
}

/** @param {{ html?: string, bodyText?: string, lang?: string, links?: ({ href?: string } | null)[] }} [page] */
export function storeLegalFacts({ html = "", bodyText = "", lang = "", links = [] } = {}) {
  const source = String(html || "").slice(0, 1_500_000);
  /** @type {number[]} */
  const struck = [];
  for (const match of source.matchAll(STRUCK_PRICE)) {
    const inner = match[2] ?? match[3] ?? "";
    const around = `${source.slice(Math.max(0, match.index - 120), match.index)}${match[0]}${source.slice(
      match.index + match[0].length,
      match.index + match[0].length + 120
    )}`.replace(/<[^>]+>/g, " ");
    if (REFERENCE_PRICE_LABEL.test(around)) continue;
    if (!/\d/.test(inner) || !/[$€£¥]|\b(?:EUR|USD|GBP|SEK|DKK|PLN|CZK|HUF|RON|kr|zł)\b|\d[.,]\d{2}\b/i.test(inner))
      continue;
    const amount = moneyAmount(inner);
    if (amount) struck.push(amount);
    if (struck.length >= 5) break;
  }
  const textValue = String(bodyText || "");
  const percentOff = PERCENT_OFF.test(textValue);
  const reviewWidgets = REVIEW_WIDGETS.filter(([, pattern]) => pattern.test(source)).map(([name]) => name);
  const epubLinks = (links || []).filter((link) => /\.epub(?:$|[?#])/i.test(String(link?.href || ""))).length;
  const facts = {
    lang: String(lang || "").slice(0, 20),
    ...(struck.length || percentOff
      ? { sale: { struck, percentOff, lowestPriceText: LOWEST_PRICE_TEXT.test(textValue) } }
      : {}),
    ...(reviewWidgets.length ? { reviewWidgets } : {}),
    ...(REVIEW_VERIFICATION.test(
      `${textValue} ${source.match(/<a\b[^>]*>[^<]{0,80}review[^<]{0,80}<\/a>/gi)?.join(" ") || ""}`
    )
      ? { reviewVerification: true }
      : {}),
    ...(epubLinks ? { epubLinks } : {}),
    ...(MODEL_3D.test(source) ? { model3d: true } : {})
  };
  return Object.keys(facts).length > 1 ? facts : null;
}

/** @typedef {{ url?: string, price?: unknown, at?: string } | null} PriceRow */

/** @param {AuditPage[]} pages @param {PriceRow[] | null} priceHistory @param {number} now @param {PageLabel} label */
function saleClaimFindings(pages, priceHistory, now, label) {
  /** @type {import("./audit/types").AuditFinding[]} */
  const findings = [];
  const saleRows =
    /** @type {(AuditPage & { storeLegal: StoreLegal & { sale: NonNullable<StoreLegal["sale"]> } })[]} */ (
      pages.filter((page) => page.storeLegal?.sale)
    )
      .map((page) => {
        const product = page.storeFacts?.products?.find((item) => item.hasOffer) || null;
        return { page, product, sale: page.storeLegal.sale };
      })
      .filter(({ product, sale }) => product || (sale.struck.length && sale.percentOff));
  const euMissing = saleRows.filter(
    ({ page, product, sale }) => !sale.lowestPriceText && isEuLocale(page.storeLegal.lang, product?.currency)
  );
  if (euMissing.length)
    findings.push(
      finding(
        "warning",
        "Sale prices don't show the lowest price of the last 30 days",
        "EU price rules (the Omnibus Directive) say a struck-through or percentage discount must be based on the lowest price in the 30 days before the sale, and that price must be shown. Missing it can lead to fines and to takedowns of sale ads.",
        `${listed(euMissing.map(({ page }) => label(page)))} ${euMissing.length === 1 ? "shows" : "show"} a sale price or % off badge with no "lowest price in the last 30 days" text.`,
        'Next to each sale price, show the lowest price from the 30 days before the sale (for example "Lowest price in the last 30 days: €49.99"), and work out the discount from that price. Most store apps and themes have a setting or an app for this.',
        { source: "https://eur-lex.europa.eu/eli/dir/2019/2161/oj", effort: "30-90 min", workType: "content" }
      )
    );
  const cutoff = now - 30 * 86_400_000;
  /** @type {Map<string, number[]>} */
  const history = new Map();
  for (const row of priceHistory || []) {
    const key = urlKey(row?.url || "");
    const price = Number(row?.price);
    if (!key || !(price > 0) || !(Date.parse(String(row?.at)) >= cutoff)) continue;
    if (!history.has(key)) history.set(key, []);
    history.get(key)?.push(price);
  }
  /** @type {{ page: AuditPage, reference: number, lowest: number, currency: string }[]} */
  const inflated = [];
  for (const { page, product, sale } of saleRows) {
    const current = Number(String(product?.price || "").replace(/[^\d.]/g, ""));
    if (!(current > 0)) continue;
    const above = sale.struck.filter((price) => price > current);
    if (!above.length) continue;
    const reference = Math.min(...above);
    const seen = (history.get(urlKey(page.finalUrl || page.url)) || []).filter((price) => price > current + 0.005);
    if (!seen.length) continue;
    const lowest = Math.min(...seen);
    if (lowest < reference - 0.005) inflated.push({ page, reference, lowest, currency: product?.currency || "" });
  }
  if (inflated.length)
    findings.push(
      finding(
        "warning",
        "Struck-through prices are higher than your recent prices",
        "The was price on a sale must be the lowest price of the last 30 days in the EU, and the UK's price rules (DMCC Act) ban reference prices that mislead. Our earlier crawls saw these products at a lower price than the was price now shown.",
        `${listed(inflated.map(({ page, reference, lowest, currency }) => `${label(page)} (was ${currency ? `${currency} ` : ""}${reference} shown, ${currency ? `${currency} ` : ""}${lowest} seen in the last 30 days)`))}.`,
        "Set the struck-through price to the lowest price of the 30 days before the sale, or remove it and show only the sale price.",
        { source: "https://eur-lex.europa.eu/eli/dir/2019/2161/oj", effort: "15-30 min", workType: "content" }
      )
    );
  return findings;
}

export const REVIEW_POLICY_DRAFT = `How we check reviews
Every review on this site comes from a customer who bought the product from us. We send a review request only after an order is delivered, and each review is linked to that order.
We publish all reviews, good and bad, unless they break our rules: abuse, personal data, spam or content unrelated to the product. We never pay for reviews or offer discounts for good ones.
Reviews marked "Verified buyer" are tied to an order. Reviews that were imported from another site or received as part of a free sample say so.
To report a review, email us at [your email].`;

/** @param {AuditPage[]} pages */
const sellsProducts = (pages) => pages.some((page) => page.storeFacts?.products?.some((product) => product.hasOffer));

/** @param {AuditPage[]} pages @param {PageLabel} label */
function reviewVerificationFindings(pages, label) {
  if (!sellsProducts(pages)) return [];
  const withReviews = pages.filter(
    (page) =>
      isEuOrUkLocale(
        page.storeLegal?.lang || "",
        page.storeFacts?.products?.find((product) => product.currency)?.currency || ""
      ) &&
      (page.storeLegal?.reviewWidgets?.length ||
        page.storeFacts?.products?.some((product) => product.rated || product.reviewCount))
  );
  if (!withReviews.length || pages.some((page) => page.storeLegal?.reviewVerification)) return [];
  const widgets = [...new Set(withReviews.flatMap((page) => page.storeLegal?.reviewWidgets || []))];
  return [
    finding(
      "warning",
      "Reviews don't say how they are verified",
      "EU rules (the Omnibus Directive) require shops that show customer reviews to say whether and how they check that reviews come from real customers. The UK DMCC Act bans fake reviews and expects reasonable steps to stop them.",
      `${listed(withReviews.map((page) => label(page)))} ${withReviews.length === 1 ? "shows" : "show"} customer reviews${widgets.length ? ` (${widgets.join(", ")})` : ""}, but no page says how reviews are checked.`,
      'Publish a short review policy page, link it next to your reviews, and turn on the "Verified buyer" badge in your review app. A draft you can edit is below.',
      {
        snippet: REVIEW_POLICY_DRAFT,
        source: "https://eur-lex.europa.eu/eli/dir/2019/2161/oj",
        effort: "15-30 min",
        workType: "content"
      }
    )
  ];
}

/** @param {unknown} json */
const jsonLdScript = (json) =>
  `<script type="application/ld+json">\n${JSON.stringify(json, null, 2).replace(/</g, "\\u003c")}\n</script>`;

/** @param {AuditPage[]} pages @param {PageLabel} label */
function ebookAccessibilityFindings(pages, label) {
  /** @type {{ page: AuditPage, url: string | undefined, book: { name: string, id?: string }, fields: string[] }[]} */
  const rows = [];
  for (const page of pages) {
    const url = page.finalUrl || page.url;
    const ebooks = page.storeFacts?.ebooks || [];
    const missing = ebooks.filter((book) => book.missingA11y.length);
    if (missing.length) rows.push({ page, url, book: missing[0], fields: missing[0].missingA11y });
    else if (!ebooks.length && page.storeLegal?.epubLinks && sellsProducts(pages))
      rows.push({
        page,
        url,
        book: { name: page.rendered?.title || page.static?.title || "" },
        fields: EBOOK_A11Y_FIELDS
      });
  }
  return rows.slice(0, 25).map(({ page, url, book, fields }) =>
    finding(
      "warning",
      "E-book has no accessibility information",
      "The European Accessibility Act (in force since June 2025) covers e-books sold in the EU. Stores are expected to show each e-book's accessibility features, and schema.org accessibility markup is how search engines and reading apps read them.",
      `${book.name ? `"${book.name}" on ` : ""}${label(page)} has no ${fields.join(", ")} in its markup.`,
      "Add the accessibility properties to the e-book's markup with values that match the file (check them against the EPUB's own accessibility metadata), and show the same summary on the page. The block below can be applied as is once the values are right.",
      {
        pageUrl: url,
        snippet: jsonLdScript({
          "@context": "https://schema.org",
          "@type": "Book",
          "@id": book.id || `${String(url).split("#")[0]}#ebook`,
          ...(book.name ? { name: book.name } : {}),
          bookFormat: "https://schema.org/EBook",
          accessMode: ["textual", "visual"],
          accessModeSufficient: ["textual"],
          accessibilityFeature: ["structuralNavigation", "tableOfContents", "readingOrder", "alternativeText"],
          accessibilityHazard: ["none"],
          accessibilitySummary:
            "This e-book has a table of contents, headings for navigation, a logical reading order and text descriptions for images."
        }),
        source: "https://www.w3.org/community/reports/publishingcg/CG-FINAL-crosswalk-20260128/",
        effort: "15-30 min"
      }
    )
  );
}
