import { primaryLanguage } from "./technical-rules.js";
/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {import("./vertical-rules.js").JsonNode} JsonNode */
/** @typedef {import("./vertical-rules.js").JsonValue} JsonValue */
const LIST = 4;
const MIN_WORDS_FOR_LANGUAGE = 150;
const STOP_WORDS = {
  en: "the and of to in is that for with you this are on your it be as from or",
  es: "el la de que y en los las por para con una del se es su como más",
  fr: "le la les de des et est en du une pour que dans qui sur pas vous avec",
  de: "der die und das ist nicht mit den für von auf sie ein eine zu dem des",
  it: "il la di che e per con non una sono del della le gli più come nel",
  pt: "o a de que e do da em para com não uma os as dos das no na",
  nl: "de het een en van is dat op te voor met zijn niet aan ook als",
  sv: "och att det som en är på för med av till inte den har jag om",
  pl: "i w na z się nie do to jest że o jak dla co po ale",
  id: "yang dan di untuk dengan dari ini itu tidak dalam akan ada pada"
};
const STOP_SETS = Object.fromEntries(
  Object.entries(STOP_WORDS).map(([lang, words]) => [lang, new Set(words.split(" "))])
);
/** @type {[string, RegExp][]} */
const ANALYTICS = [
  ["Google Analytics", /googletagmanager\.com\/gtag\/js|google-analytics\.com\/(analytics|ga)\.js/],
  ["Google Tag Manager", /googletagmanager\.com\/gtm\.js/],
  ["Cloudflare Web Analytics", /static\.cloudflareinsights\.com/],
  ["Plausible", /plausible\.io\/js/],
  ["Fathom", /cdn\.usefathom\.com/],
  ["Matomo", /matomo\.(js|php)|\/piwik\.js/],
  ["PostHog", /posthog/],
  ["Segment", /cdn\.segment\.com/],
  ["Microsoft Clarity", /clarity\.ms/],
  ["Umami", /umami/],
  ["Simple Analytics", /simpleanalyticscdn\.com/],
  ["Shopify analytics", /cdn\.shopify\.com\/shopifycloud\/(web-pixels|trekkie)/]
];

/** @param {string} [value] */
const pathOf = (value = "") => {
  try {
    const url = new URL(value);
    return `${url.pathname}${url.search}`.slice(0, 80) || "/";
  } catch {
    return String(value).slice(0, 80);
  }
};
/** @param {string[]} items */
const listed = (items) =>
  items.slice(0, LIST).join(", ") + (items.length > LIST ? ` and ${items.length - LIST} more` : "");
/** @param {unknown} value @returns {unknown[]} */
const asList = (value) => (Array.isArray(value) ? value : value == null ? [] : [value]);
/** @param {unknown} value */
const present = (value) => value !== undefined && value !== null && value !== "";

/** @param {unknown} [text] */
export function detectLanguage(text = "") {
  const words =
    String(text)
      .toLowerCase()
      .match(/\p{L}+/gu) || [];
  if (words.length < MIN_WORDS_FOR_LANGUAGE) return null;
  const scores = Object.entries(STOP_SETS)
    .map(
      ([lang, set]) =>
        /** @type {[string, number]} */ ([lang, words.filter((word) => set.has(word)).length / words.length])
    )
    .sort((a, b) => b[1] - a[1]);
  const [[best, top], [, second]] = scores;
  return top >= 0.08 && top >= second * 1.8 ? best : null;
}

/** @param {string[]} [jsonTexts] */
export function merchantListingGaps(jsonTexts = []) {
  /** @type {Set<string>} */
  const gaps = new Set();
  let products = 0;
  let orgReturnPolicy = false;
  /** @param {JsonValue} node @returns {void} */
  const visit = (node) => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node !== "object") return;
    const types = asList(node["@type"]).map(String);
    if (types.some((type) => /Organization|Store|OnlineStore/.test(type)) && present(node.hasMerchantReturnPolicy))
      orgReturnPolicy = true;
    if (types.includes("Product")) {
      products += 1;
      const offer = /** @type {JsonNode | null | undefined} */ (asList(node.offers)[0]);
      if (offer && typeof offer === "object") {
        if (!present(offer.priceCurrency) && !present(offer.priceSpecification)) gaps.add("offers.priceCurrency");
        if (!present(offer.availability)) gaps.add("offers.availability");
        if (!present(offer.shippingDetails)) gaps.add("offers.shippingDetails");
        if (!present(offer.hasMerchantReturnPolicy)) gaps.add("offers.hasMerchantReturnPolicy");
      }
    }
    for (const [key, value] of Object.entries(node)) if (key !== "@context") visit(/** @type {JsonValue} */ (value));
  };
  for (const text of jsonTexts) {
    try {
      visit(JSON.parse(text));
    } catch {
      continue;
    }
  }
  if (orgReturnPolicy) gaps.delete("offers.hasMerchantReturnPolicy");
  return products ? [...gaps] : [];
}

const ORGANIZATION_TYPE =
  /^(Organization|Corporation|LocalBusiness|OnlineStore|OnlineBusiness|NGO|NewsMediaOrganization)$|Store$/;

/** @param {string[]} [jsonTexts] */
export function organizationSameAs(jsonTexts = []) {
  /** @type {Set<string>} */
  const valid = new Set();
  /** @type {Set<string>} */
  const invalid = new Set();
  let declared = false;
  /** @param {JsonValue} node @returns {void} */
  const visit = (node) => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node !== "object") return;
    const types = asList(node["@type"]).map(String);
    if (types.some((type) => ORGANIZATION_TYPE.test(type)) && present(node.sameAs)) {
      declared = true;
      for (const value of asList(node.sameAs)) {
        const text = String(value ?? "").trim();
        try {
          const url = new URL(text);
          if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("scheme");
          valid.add(
            `${url.hostname.replace(/^www\./, "").toLowerCase()}${url.pathname.replace(/\/+$/, "").toLowerCase()}`
          );
        } catch {
          invalid.add(text.slice(0, 80) || "(empty)");
        }
      }
    }
    for (const [key, value] of Object.entries(node)) if (key !== "@context") visit(/** @type {JsonValue} */ (value));
  };
  for (const text of jsonTexts) {
    try {
      visit(JSON.parse(text));
    } catch {
      continue;
    }
  }
  return declared ? { profiles: [...valid].sort(), invalid: [...invalid] } : null;
}

/** @param {import("./audit/types").RenderedPageFacts} [rendered] */
export function analyticsTagsOf(rendered = {}) {
  const sources = (rendered.scripts || []).map((script) => /** @type {{ src?: string }} */ (script).src || "");
  return ANALYTICS.filter(([, pattern]) => sources.some((src) => pattern.test(src))).map(([name]) => name);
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
  workType: "technical",
  effort: "15-60 min",
  ...extra
});

export const BUSINESS_SIZES = {
  micro: "Fewer than 10 people and under €2 million a year",
  larger: "10 or more people, or over €2 million a year",
  "no-eu": "We don't sell to people in the EU"
};

/** @param {{ pages?: AuditPage[], home?: AuditPage | null, businessSize?: string }} [input] */
export function coverageFindings({ pages = [], home: siteHome = null, businessSize = "" } = {}) {
  /** @type {import("./audit/types").AuditFinding[]} */
  const findings = [];
  const rendered = pages.filter((page) => page.renderMode === "rendered" && page.isHtml !== false);
  if (!rendered.length) return findings;
  /** @param {AuditPage} page */
  const label = (page) => pathOf(page.finalUrl || page.url);

  const merchant = rendered.filter((page) => page.merchantGaps?.length);
  if (merchant.length) {
    const fields = [...new Set(merchant.flatMap((page) => page.merchantGaps))];
    findings.push(
      finding(
        "warning",
        "Product schema lacks merchant listing details",
        "Google uses price currency, availability, shipping and returns from Product schema to show prices, stock and delivery in Shopping results and free listings. Missing fields make those richer results less likely.",
        `Missing ${fields.join(", ")} on ${listed(merchant.map(label))}.`,
        "Add the missing fields to each product's Offer. Shipping and returns can instead be set once in Merchant Center or as a MerchantReturnPolicy on your Organization.",
        {
          snippet:
            '"offers": { "@type": "Offer", "price": "49.00", "priceCurrency": "USD", "availability": "https://schema.org/InStock", "shippingDetails": { "@type": "OfferShippingDetails", "shippingRate": { "@type": "MonetaryAmount", "value": "0", "currency": "USD" }, "shippingDestination": { "@type": "DefinedRegion", "addressCountry": "US" } }, "hasMerchantReturnPolicy": { "@type": "MerchantReturnPolicy", "applicableCountry": "US", "returnPolicyCategory": "https://schema.org/MerchantReturnFiniteReturnWindow", "merchantReturnDays": 30 } }',
          source: "https://developers.google.com/search/docs/appearance/structured-data/merchant-listing",
          workType: "code",
          effort: "30-90 min"
        }
      )
    );
  }

  const sameAsPages = /** @type {(AuditPage & { orgSameAs: NonNullable<AuditPage["orgSameAs"]> })[]} */ (
    rendered.filter((page) => page.orgSameAs)
  );
  const badSameAs = sameAsPages.filter((page) => page.orgSameAs.invalid?.length);
  if (badSameAs.length)
    findings.push(
      finding(
        "warning",
        "Organization sameAs entries are not full URLs",
        "Google and AI assistants use sameAs to confirm which social profiles and listings belong to your organisation. An entry that is not a full https:// address is ignored.",
        `${listed([...new Set(badSameAs.flatMap((page) => page.orgSameAs.invalid))].map((value) => `"${value}"`))} on ${listed(badSameAs.map(label))}.`,
        "Write each sameAs entry as the full profile address, such as https://www.linkedin.com/company/your-company.",
        {
          source: "https://developers.google.com/search/docs/appearance/structured-data/organization",
          workType: "code"
        }
      )
    );
  /** @type {Map<string, string[]>} */
  const profileSets = new Map();
  for (const page of sameAsPages) {
    const key = page.orgSameAs.profiles.join(" ");
    if (!profileSets.has(key)) profileSets.set(key, []);
    profileSets.get(key)?.push(label(page));
  }
  if (profileSets.size > 1) {
    const variants = [...profileSets.entries()].sort((a, b) => b[1].length - a[1].length);
    findings.push(
      finding(
        "notice",
        "Organization profiles differ between pages",
        "When pages list different sameAs profiles for the same organisation, search engines and AI assistants get mixed signals about which accounts are really yours.",
        variants
          .slice(0, 3)
          .map(
            ([profiles, pages]) => `${listed(pages)}: ${profiles ? listed(profiles.split(" ")) : "no valid profiles"}`
          )
          .join("; ") + ".",
        "Output one Organization block, with the same complete sameAs list, from a shared template on every page, or only on the homepage.",
        {
          source: "https://developers.google.com/search/docs/appearance/structured-data/organization",
          workType: "code",
          confidence: "needs-review"
        }
      )
    );
  }

  const mismatched = /** @type {string[]} */ (
    rendered
      .map((page) => {
        const declared = primaryLanguage(page.rendered?.lang || "");
        if (!(declared in STOP_WORDS)) return null;
        const detected = detectLanguage(page.rendered?.bodyText || "");
        return detected && declared !== detected
          ? `${label(page)} (lang="${page.rendered?.lang}", text reads as ${detected})`
          : null;
      })
      .filter(Boolean)
  );
  if (mismatched.length)
    findings.push(
      finding(
        "warning",
        "Page language doesn't match the lang attribute",
        "Search engines, translation prompts and screen readers trust the lang attribute. When it names the wrong language, pages can show to the wrong country and screen readers mispronounce every word.",
        `${listed(mismatched)}.`,
        "Set <html lang> on each page to the language its text is written in, and keep hreflang values in step.",
        {
          source: "https://developers.google.com/search/docs/specialty/international/managing-multi-regional-sites",
          effort: "15-30 min"
        }
      )
    );

  const home = siteHome || rendered[0];
  const homeTags = analyticsTagsOf(home.rendered);
  const homeIsRoot = pathOf(home.finalUrl || home.url) === "/";
  if (!homeTags.length && (siteHome || home === pages[0]))
    findings.push(
      finding(
        "notice",
        "No analytics tag found",
        "Without analytics you can't see which pages bring visitors, sign-ups or sales, so you can't tell whether SEO fixes paid off.",
        `${homeIsRoot ? "The rendered homepage" : `The rendered page ${label(home)}`} loads no known analytics script (Google Analytics, Tag Manager, Cloudflare, Plausible, Fathom, Matomo, PostHog and others were checked). A server-side setup would not show here.`,
        "Add one analytics tool to every page. Google Analytics 4 is free and works with Search Console; Cloudflare Web Analytics and Plausible need no cookie banner.",
        { confidence: "needs-review", effort: "15-30 min" }
      )
    );
  if (homeTags.length) {
    const missing = rendered.filter((page) => page !== home && !analyticsTagsOf(page.rendered).length);
    if (missing.length)
      findings.push(
        finding(
          "warning",
          "Analytics tag is missing on some pages",
          "Pages without the tag are invisible in your reports, so their traffic and conversions are undercounted.",
          `${homeIsRoot ? "The homepage" : label(home)} loads ${homeTags.join(", ")}, but ${listed(missing.map(label))} load${missing.length === 1 ? "s" : ""} no analytics script.`,
          "Add the same tag to the shared layout or theme header so every page includes it.",
          { effort: "15-30 min" }
        )
      );
  }

  const store = merchant.length || rendered.some((page) => page.rendered?.schemaTypes?.includes?.("Product"));
  const exempt = businessSize === "micro" || businessSize === "no-eu";
  if (store && !exempt && !rendered.some((page) => page.rendered?.accessibility?.statementLink)) {
    const fix =
      "Publish an accessibility page that names the standard you aim for (WCAG 2.2 AA), known gaps, and a contact for problems, and link it from the footer.";
    if (businessSize === "larger")
      findings.push(
        finding(
          "warning",
          "No accessibility statement",
          "Since June 2025 the European Accessibility Act requires online shops selling to EU consumers to publish an accessibility statement and meet WCAG 2.2 AA. You told us the business has 10 or more people or over €2 million a year, so the micro-enterprise exemption doesn't apply.",
          "No crawled page links to an accessibility page or statement.",
          fix,
          { workType: "content", effort: "30-60 min" }
        )
      );
    else
      findings.push(
        finding(
          "notice",
          "No accessibility statement",
          "Since June 2025 the European Accessibility Act requires online shops selling to EU consumers to publish an accessibility statement. Micro-enterprises (fewer than 10 people and under €2 million turnover or balance sheet) are exempt. Tell us the business size and we'll say whether it applies to you.",
          "No crawled page links to an accessibility page or statement.",
          fix,
          { confidence: "needs-review", workType: "content", effort: "30-60 min", question: "eaa-business-size" }
        )
      );
  }
  return findings;
}
