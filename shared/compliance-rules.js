import { hasNoindex } from "./robots-directives.js";
import { AD_PIXELS, APPOINTMENT_PATH } from "./vertical-rules.js";
import { inlineSchemaJson } from "./inline-markup.js";

/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {import("./vertical-rules.js").JsonNode} JsonNode */
/** @typedef {import("./vertical-rules.js").JsonValue} JsonValue */
/** @typedef {{ value: number, count: number | null }} RatingSummary */
/** @typedef {{ aggregate: RatingSummary, reviewRatings: number[] }} RatingPair */
/** @typedef {ReturnType<typeof complianceFacts>} ComplianceFacts */

const LIST = 4;
const RTL_LANGS = new Set(["ar", "he", "iw", "fa", "ur", "ps", "yi", "ckb", "sd", "ug", "dv"]);
const RTL_CHARS = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/g;
const LETTERS = /\p{L}/gu;
const AGE_GATE_TEXT =
  /\b(?:are you (?:over |at least )?(?:18|19|21)|you must be (?:at least )?(?:18|19|21)|(?:i am|i'm) (?:over |at least )?(?:18|19|21)|confirm (?:that )?you are (?:over |at least )?(?:18|19|21)|verify your age|age verification|enter your (?:date of birth|birth ?date)|of legal (?:drinking |smoking )?age)\b/i;
const AGE_GATE_VENDOR =
  /<script\b[^>]*src=["'][^"']*(?:yoti\.com|verifymy\.io|verifymy\.com|agechecked\.com|ageverif|agegate|age-gate|go\.cam)[^"']*["']/i;
const ADULT_RATING =
  /<meta\b(?=[^>]*name=["']?rating\b)(?=[^>]*content=["']?(?:adult|RTA-5042-1996-1400-1577-RTA))[^>]*>/i;
const ADULT_TERMS =
  /\b(?:porn\w*|xxx|nsfw|explicit (?:content|videos?|photos?)|adult (?:content|videos?|entertainment|site)|sex (?:videos?|cams?|chat)|escorts?|camgirls?|onlyfans|hentai)\b/i;
const FEE_NEAR_PRICE =
  /[$£€]\s?\d[\d,.]*[^.\n]{0,40}?(?:\+|plus)\s*(?:taxes\s*(?:and|&)\s*)?fees\b|\b(?:resort|service|booking|processing|facility|convenience|destination|cleaning|amenity|venue|handling|order) fees?\b[^.\n]{0,30}?[$£€]\s?\d[\d,.]*|[$£€]\s?\d[\d,.]*[^.\n]{0,30}?\b(?:resort|service|booking|processing|facility|convenience|destination|cleaning|amenity|venue|handling|order) fees?\b/gi;
const TOTAL_PRICE =
  /\btotal(?:\s+(?:price|cost|due|amount|to pay))?\s*:?\s*(?:[A-Z]{3}\s*)?[$£€]\s?(\d[\d,]*(?:\.\d{1,2})?)/i;
const PRICED_PATH =
  /\/(?:hotels?|rooms?|suites?|stays?|rentals?|lodging|accommodations?|book(?:ing)?|events?|tickets?|concerts?|shows?|festivals?)(?:\/|$|-)/i;
const PRICED_TYPE =
  /^(?:VacationRental|Hotel|HotelRoom|Suite|Motel|Resort|BedAndBreakfast|Hostel|LodgingBusiness|Campground|Event|\w+Event|Festival)$/;
const MEDICAL_TYPE =
  /^(?:MedicalWebPage|MedicalCondition|Drug|DrugClass|MedicalProcedure|MedicalTherapy|Physician|MedicalClinic|MedicalOrganization|Hospital|Dentist|Pharmacy|MedicalSpecialty|HealthTopicContent)$/;
const HEALTH_DETAIL_TYPE = /^(?:MedicalCondition|Drug|DrugClass|MedicalProcedure|MedicalTherapy|MedicalWebPage)$/;
const HEALTH_PATH =
  /\/(?:treatments?|conditions?|symptoms?|diseases?|medications?|medicines?|prescriptions?|drugs?|products?|shop|therapy|therapies|weight-loss|hair-loss|erectile-dysfunction|ed|mental-health|anxiety|depression|dermatology|acne|testosterone|hormones?|fertility|birth-control|contraception|glp-1|semaglutide|tirzepatide|std-testing|sti)(?:\/|$|-)/i;

/** @param {string | undefined} value */
const pathOf = (value) => {
  try {
    const url = new URL(/** @type {string} */ (value));
    return `${url.pathname}${url.search}`;
  } catch {
    return String(value || "");
  }
};

/** @param {string[]} items @param {number} [limit] */
const listed = (items, limit = LIST) =>
  items.length > limit ? `${items.slice(0, limit).join("; ")} and ${items.length - limit} more` : items.join("; ");

/** @param {unknown} value @returns {unknown[]} */
const asList = (value) => (Array.isArray(value) ? value : value == null ? [] : [value]);

/** @param {unknown} value */
const number = (value) => {
  const parsed = Number(String(value ?? "").replace(/[^\d.]/g, ""));
  return Number.isFinite(parsed) && String(value ?? "").trim() !== "" ? parsed : null;
};

/** @param {string} severity @param {string} title @param {string} why @param {string} evidence @param {string} fix @param {Record<string, unknown>} [extra] */
function finding(severity, title, why, evidence, fix, extra = {}) {
  return { type: "issue", severity, title, why, evidence, fix, confidence: "verified", effort: "15-45 min", ...extra };
}

/** @param {string} html */
function schemaFacts(html) {
  const texts = [
    ...[...String(html).matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)]
      .slice(0, 20)
      .map((match) => match[1]),
    ...inlineSchemaJson(html).map((entry) => entry.text)
  ];
  /** @type {{ types: Set<string>, offerPrices: number[], aggregate: RatingSummary | null, reviewRatings: number[] }} */
  const facts = { types: new Set(), offerPrices: [], aggregate: null, reviewRatings: [] };
  /** @param {unknown} rating */
  const scale = (rating) => {
    const node = /** @type {JsonNode | null | undefined} */ (rating);
    const raw = String(asList(node?.ratingValue)[0] ?? "").trim();
    const percent = /^(\d+(?:[.,]\d+)?)\s*%$/.exec(raw);
    if (percent) return (Number(percent[1].replace(",", ".")) / 100) * 5;
    const fraction = /^(\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)$/.exec(raw);
    if (fraction) {
      const outOf = Number(fraction[2].replace(",", "."));
      return outOf > 0 ? (Number(fraction[1].replace(",", ".")) / outOf) * 5 : null;
    }
    if (!/^\d+(?:[.,]\d+)?$/.test(raw)) return null;
    const value = Number(raw.replace(",", "."));
    const best = number(String(asList(node?.bestRating)[0] ?? "").replace(",", ".")) || 5;
    return best > 0 ? (value / best) * 5 : null;
  };
  /** @type {(RatingSummary & { hostTypes: string[] })[]} */
  const aggregates = [];
  /** @type {RatingPair[]} */
  const pairs = [];
  /** @param {number} value */
  const roundRating = (value) => Math.round(value * 100) / 100;
  /** @param {JsonValue} node @param {number} [depth] @param {string[]} [hostTypes] */
  const visit = (node, depth = 0, hostTypes = []) => {
    if (depth > 12 || !node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach((item) => visit(item, depth + 1, hostTypes));
    const types = asList(node["@type"]).map(String);
    for (const type of types) facts.types.add(type);
    if (types.some((type) => /^(?:Offer|AggregateOffer)$/.test(type))) {
      for (const key of ["price", "lowPrice"]) {
        const value = number(node[key]);
        if (value !== null && facts.offerPrices.length < 20) facts.offerPrices.push(value);
      }
    }
    if (types.includes("AggregateRating") && !types.includes("EmployerAggregateRating")) {
      const value = scale(node);
      if (value !== null)
        aggregates.push({
          value,
          count: number(node.reviewCount) ?? number(node.ratingCount) ?? null,
          hostTypes
        });
    }
    if (types.includes("Review") && facts.reviewRatings.length < 200) {
      const value = scale(node.reviewRating);
      if (value !== null) facts.reviewRatings.push(roundRating(value));
    }
    if (pairs.length < 20 && node.aggregateRating && node.review) {
      const aggregate = /** @type {JsonNode | null | undefined} */ (asList(node.aggregateRating)[0]);
      const value = scale(aggregate);
      const outOf = asList(aggregate?.bestRating)[0];
      if (value !== null)
        pairs.push({
          aggregate: { value, count: number(aggregate?.reviewCount) ?? number(aggregate?.ratingCount) ?? null },
          reviewRatings: /** @type {JsonNode[]} */ (
            asList(node.review)
              .map((review) => /** @type {JsonNode | null | undefined} */ (review)?.reviewRating)
              .filter((rating) => rating && typeof rating === "object")
          )
            .map((rating) =>
              scale(rating.bestRating === undefined && outOf !== undefined ? { ...rating, bestRating: outOf } : rating)
            )
            .filter((rating) => rating !== null)
            .slice(0, 200)
            .map(roundRating)
        });
    }
    for (const [key, value] of Object.entries(node))
      if (key !== "@context") visit(/** @type {JsonValue} */ (value), depth + 1, types.length ? types : hostTypes);
  };
  for (const text of texts) {
    try {
      visit(JSON.parse(text));
    } catch {
      continue;
    }
  }
  /** @param {RatingPair} pair */
  const skew = ({ aggregate, reviewRatings }) =>
    reviewRatings.length < 5
      ? -Infinity
      : reviewRatings.reduce((sum, value) => sum + value, 0) / reviewRatings.length - aggregate.value;
  const paired = pairs.reduce(
    (worst, pair) => (worst && skew(worst) >= skew(pair) ? worst : pair),
    /** @type {RatingPair | null} */ (null)
  );
  if (paired) {
    facts.aggregate = paired.aggregate;
    facts.reviewRatings = paired.reviewRatings;
  } else if (
    aggregates.length === 1 &&
    !aggregates[0].hostTypes.some((type) => /Organization|LocalBusiness|Brand|Store$/.test(type))
  ) {
    const [{ value, count }] = aggregates;
    facts.aggregate = { value, count };
  }
  return facts;
}

/** @param {unknown} [html] @param {unknown} [bodyText] */
export function complianceFacts(html = "", bodyText = "") {
  const source = String(html).slice(0, 1_500_000);
  const text = String(bodyText || "");
  const htmlTag = source.match(/<html\b[^>]*>/i)?.[0] || "";
  const lang = (htmlTag.match(/\blang\s*=\s*["']?([\w-]+)/i)?.[1] || "").toLowerCase();
  const dir = (htmlTag.match(/\bdir\s*=\s*["']?(\w+)/i)?.[1] || "").toLowerCase();
  const letters = (text.match(LETTERS) || []).length;
  const rtlChars = (text.match(RTL_CHARS) || []).length;
  const schema = schemaFacts(source);
  const types = [...schema.types];
  const fees = [...text.matchAll(FEE_NEAR_PRICE)].map((match) => match[0].replace(/\s+/g, " ").trim().slice(0, 80));
  const total = number(text.match(TOTAL_PRICE)?.[1]);
  return {
    lang,
    dir,
    cssRtl: /direction\s*:\s*rtl\b/i.test(source),
    rtlShare: letters >= 50 ? Math.round((rtlChars / letters) * 100) / 100 : 0,
    ageGate: AGE_GATE_TEXT.test(text) || AGE_GATE_VENDOR.test(source),
    ageGateVendor: AGE_GATE_VENDOR.test(source),
    adultRating: ADULT_RATING.test(source),
    adultContent: ADULT_TERMS.test(`${source.match(/<title[^>]*>([^<]*)/i)?.[1] || ""} ${text.slice(0, 5000)}`),
    priced: types.some((type) => PRICED_TYPE.test(type)),
    fees: [...new Set(fees)].slice(0, 3),
    offerPrices: schema.offerPrices,
    totalPrice: total,
    aggregate: schema.aggregate,
    reviewRatings: schema.reviewRatings,
    medical: types.some((type) => MEDICAL_TYPE.test(type)),
    healthDetail: types.some((type) => HEALTH_DETAIL_TYPE.test(type)),
    pixels: AD_PIXELS.filter(([, pattern]) => pattern.test(source)).map(([name]) => name)
  };
}

/** @param {AuditPage} page */
const factsOf = (page) => page.static?.hygiene?.compliance || null;
/** @param {AuditPage} page */
const noindexed = (page) => hasNoindex(page.static?.robots) || hasNoindex(page.rendered?.robots);
/** @param {AuditPage} page */
const words = (page) => page.rendered?.wordCount ?? page.static?.wordCount ?? 0;

/** @param {{ pages?: AuditPage[] }} [input] */
export function complianceFindings({ pages = [] } = {}) {
  /** @type {ReturnType<typeof finding>[]} */
  const findings = [];
  const rows = pages
    .filter((page) => page.isHtml !== false && factsOf(page))
    .map((page) => ({
      page,
      facts: /** @type {ComplianceFacts} */ (factsOf(page)),
      url: page.finalUrl || page.url,
      label: pathOf(page.finalUrl || page.url)
    }));
  if (!rows.length) return findings;

  const gated = rows.filter((row) => row.facts.ageGate);
  /** @type {Map<string, number>} */
  const landings = new Map();
  for (const row of gated) {
    const requested = pathOf(row.page.url);
    if (requested !== row.label) landings.set(row.label, (landings.get(row.label) || 0) + 1);
  }
  const funnel = [...landings].find(([, count]) => count >= 3);
  if (funnel)
    findings.push(
      finding(
        "critical",
        "An age gate redirects every page to one address",
        "When every URL redirects to the same verification page, search engines see one page instead of your site. Your pages drop out of search, and the gate itself can end up indexed in their place.",
        `${funnel[1]} crawled pages redirected to ${funnel[0]}.`,
        "Show the age check as an overlay on each page, keeping the page's own URL, HTML, title and links. If pages must stay fully gated, keep them out of search with noindex instead of redirecting. Serve search engines the same page visitors see after the check, never a different one.",
        {
          source: "https://developers.google.com/search/docs/specialty/explicit/guidelines",
          confidence: "needs-review"
        }
      )
    );
  const blank = gated.filter((row) => words(row.page) < 80 && !noindexed(row.page) && row.label !== funnel?.[0]);
  if (blank.length)
    findings.push(
      finding(
        "warning",
        "Age-gated pages show search engines only the gate",
        "These pages are indexable, but their HTML holds little more than the age check. Search engines index the gate text instead of the page, so the pages rank for nothing and can look like thin or duplicate content.",
        `${listed(blank.map((row) => `${row.label} (${words(row.page)} words)`))}.`,
        "Render the age check as an overlay on top of the real content so the page's text stays in the HTML, or add noindex to pages that must stay hidden until verification. Don't serve search engines a different page from verified visitors.",
        {
          source: "https://developers.google.com/search/docs/specialty/explicit/guidelines",
          confidence: "needs-review"
        }
      )
    );
  const unrated = rows.filter((row) => row.facts.adultContent && row.facts.ageGate && !row.facts.adultRating);
  if (unrated.length)
    findings.push(
      finding(
        "notice",
        "Adult pages don't carry the adult rating tag",
        "Google asks explicit sites to label adult pages so SafeSearch can filter them reliably. Without the tag, Google has to guess, and it may filter more of the site than it needs to or miss pages it should hide.",
        `${listed(unrated.map((row) => row.label))}.`,
        "Add the rating tag to the head of every adult page. Keep adult and general content on separate URLs or subdomains.",
        {
          source: "https://developers.google.com/search/docs/specialty/explicit/guidelines",
          snippet: '<meta name="rating" content="adult">',
          effort: "5-15 min"
        }
      )
    );

  const rtl = rows.filter(
    (row) => (RTL_LANGS.has(row.facts.lang.split("-")[0]) || row.facts.rtlShare >= 0.3) && row.facts.dir !== "rtl"
  );
  if (rtl.length) {
    const lang = rtl[0].facts.lang || "ar";
    findings.push(
      finding(
        "warning",
        'Right-to-left pages don\'t set dir="rtl" on the html element',
        'Arabic, Hebrew, Persian and Urdu text needs dir="rtl" in the markup. Setting direction only in CSS breaks when styles don\'t load, in reader modes and for screen readers, and punctuation and numbers can end up on the wrong side.',
        `${listed(rtl.map((row) => `${row.label} (${row.facts.lang ? `lang=${row.facts.lang}` : `${Math.round(row.facts.rtlShare * 100)}% right-to-left text`}${row.facts.cssRtl ? ", direction set only in CSS" : ""})`))}.`,
        'Add dir="rtl" to the html element of every right-to-left page, next to its lang attribute. Use dir="auto" or dir="ltr" on embedded blocks in other scripts.',
        {
          source: "https://www.w3.org/International/questions/qa-html-dir",
          snippet: `<html lang="${lang}" dir="rtl">`,
          effort: "5-15 min",
          workType: "code"
        }
      )
    );
  }

  const priced = rows.filter((row) => row.facts.priced || PRICED_PATH.test(row.label));
  const drip = priced
    .map((row) => {
      const reasons = [...row.facts.fees.map((fee) => `“${fee}”`)];
      const { offerPrices, totalPrice } = row.facts;
      if (
        totalPrice &&
        offerPrices.length &&
        !offerPrices.some((price) => Math.abs(price - totalPrice) < 0.01) &&
        Math.min(...offerPrices) < totalPrice
      )
        reasons.push(`markup price ${Math.min(...offerPrices)} but total shown ${totalPrice}`);
      return { row, reasons };
    })
    .filter((item) => item.reasons.length);
  if (drip.length)
    findings.push(
      finding(
        "warning",
        "Prices may leave out mandatory fees",
        "US law (the FTC's rule on unfair or deceptive fees, 16 CFR 464) requires hotels, vacation rentals and live-event ticket sellers to show the total price, including mandatory fees, up front. The UK has banned drip pricing under the DMCC Act. Markup prices that differ from the total also confuse rich results.",
        `${listed(drip.map((item) => `${item.row.label}: ${item.reasons.slice(0, 2).join(", ")}`))}.`,
        "Show the total price, including every mandatory fee, wherever a price appears, and display it more prominently than any breakdown. Taxes and optional extras can stay separate. Use that same total as the price in Offer markup.",
        {
          source:
            "https://www.ftc.gov/business-guidance/resources/rule-unfair-or-deceptive-fees-frequently-asked-questions",
          confidence: "needs-review",
          workType: "content",
          effort: "1-3 hours"
        }
      )
    );

  const skewed = /** @type {string[]} */ (
    rows
      .map((row) => {
        const ratings = row.facts.reviewRatings;
        if (ratings.length < 5) return null;
        const average = ratings.reduce((sum, value) => sum + value, 0) / ratings.length;
        const aggregate = row.facts.aggregate?.value;
        if (aggregate != null && average - aggregate > 0.8)
          return `${row.label}: the ${ratings.length} reviews shown average ${average.toFixed(1)}, the overall rating is ${aggregate.toFixed(1)}`;
        if (ratings.length > 20 && Math.min(...ratings) >= 4)
          return `${row.label}: none of the ${ratings.length} reviews shown is under 4 stars`;
        return null;
      })
      .filter(Boolean)
  );
  if (skewed.length)
    findings.push(
      finding(
        "notice",
        "The reviews shown look more positive than the overall rating",
        "The FTC's rule on consumer reviews (16 CFR 465.7) bans suppressing negative reviews, including showing only the good ones. A gap between the reviews on the page and the overall rating is often innocent, such as sorting by most helpful, but worth checking.",
        `${listed(skewed)}.`,
        "Show reviews in an order that doesn't hide low ratings, for example newest first, with a filter for every star level. Keep the reviews in markup in line with the ones visitors see.",
        {
          source:
            "https://www.ftc.gov/business-guidance/resources/consumer-reviews-testimonials-rule-questions-answers",
          confidence: "needs-review",
          workType: "content"
        }
      )
    );

  const medicalSite = rows.some((row) => row.facts.medical || row.page.verticalFacts?.medical);
  const healthPixels = medicalSite
    ? rows.filter(
        (row) =>
          row.facts.pixels.length &&
          !APPOINTMENT_PATH.test(row.label) &&
          (row.facts.healthDetail || HEALTH_PATH.test(row.label))
      )
    : [];
  if (healthPixels.length)
    findings.push(
      finding(
        "warning",
        "Ad pixels run on health treatment, condition or product pages",
        "On a health site, an ad pixel on a page about a condition, treatment or prescription product can tell ad networks what a visitor may be treated for. The FTC has sued a telehealth company over exactly this, not only on booking pages.",
        `${listed(healthPixels.map((row) => `${row.label} (${row.facts.pixels.join(", ")})`))}.`,
        "Remove ad pixels from condition, treatment and health product pages, or switch to consented, server-side conversion events that carry no page URL, title or health details.",
        {
          source: "https://iapp.org/news/a/a-view-from-dc-the-ftc-sues-hims-over-pixel-tracking",
          confidence: "needs-review",
          workType: "technical",
          effort: "1-3 hours"
        }
      )
    );
  return findings;
}
