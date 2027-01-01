import { isAffiliateLink } from "./technical-rules.js";
import { imageDimensions } from "./image-size.js";
import { cleanText } from "./text.js";
import { shortPath as pathOf } from "./url.js";
import { forCount } from "./for-count.js";

/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {import("./audit/types").AuditFinding} AuditFinding */
/** @typedef {{ [key: string]: unknown }} JsonNode */
/** @typedef {string | number | boolean | null | undefined | JsonNode | JsonValue[]} JsonValue */
/** @typedef {ReturnType<typeof articleFacts>} ArticleFacts */
/** @typedef {ReturnType<typeof jobFacts>} JobFacts */
/** @typedef {ReturnType<typeof eventFacts>} EventFacts */
/** @typedef {ReturnType<typeof recipeFacts>} RecipeFacts */
/** @typedef {ReturnType<typeof videoFacts>} VideoFacts */
/** @typedef {ReturnType<typeof lodgingFacts>} LodgingFacts */
/** @typedef {ReturnType<typeof menuFacts>} MenuFacts */
/** @typedef {ReturnType<typeof restaurantFacts>} RestaurantFacts */
/** @typedef {ReturnType<typeof imageFacts>} ImageFacts */
/** @typedef {ReturnType<typeof forumFacts>} ForumFacts */
/** @typedef {{ articles: ArticleFacts[], jobs: JobFacts[], events: EventFacts[], recipes: RecipeFacts[], videos: VideoFacts[], lodging: LodgingFacts[], restaurants: RestaurantFacts[], menus: MenuFacts[], images: ImageFacts[], forum: ForumFacts[], recipeList: number, medical: boolean, healthContent?: boolean, finance: boolean, legal: boolean, webSiteName: string, pageReviewedBy: string[], pageLastReviewed: string, pageDateModified: string }} NodeFacts */
/** @typedef {import("./audit/types").VerticalFacts} VerticalFacts */
/** @typedef {NonNullable<ReturnType<typeof parseNewsSitemapBlock>>} NewsEntry */
/** @typedef {{ url?: string, news?: NewsEntry | null }} InventoryUrl */
/** @typedef {{ url?: string, newsCount?: number }} NewsSitemap */
/** @typedef {ReturnType<typeof readImageMetadata>} ImageMetadata */
/** @typedef {{ url: string, kind: string, page?: string, ok?: boolean, meta?: ImageMetadata }} ImageProbe */
/** @typedef {ImageProbe & { meta: ImageMetadata }} ReadImageProbe */
/** @typedef {ReturnType<typeof verticalPages>[number]} VerticalRow */
/** @typedef {ReturnType<typeof siteVerticals>} VerticalKinds */
/** @typedef {{ url: string | undefined, dateModified: VerticalFacts["dateModified"], fingerprint: VerticalFacts["fingerprint"] }} VerticalPageMemory */
/** @typedef {{ keys?: string[], clicks?: number, impressions?: number }} SurfaceRow */
/** @typedef {{ current?: SurfaceRow[], previous?: SurfaceRow[] }} SurfaceData */
/** @typedef {{ discover?: SurfaceData | null, googleNews?: SurfaceData | null, range?: unknown }} DiscoverNewsFeed */
/** @typedef {NonNullable<ReturnType<typeof summarizeDiscoverNews>>} DiscoverNewsSummary */
/** @typedef {NonNullable<DiscoverNewsSummary["discover"]>} SurfaceSummary */

const LIST = 4;
const MAX_NODES = 12;
const DAY = 86_400_000;
const NEWS_SITEMAP_DAYS = 2;
const NEWS_SITEMAP_MAX = 1000;
const STALE_NEWS_DAYS = 30;
const REVIEW_MAX_DAYS = 365;
const OLD_JOB_DAYS = 60;
const KEY_MOMENTS_SECONDS = 300;
const WATCH_PAGE_WORDS = 800;
const VACATION_IMAGES = 8;
const IMAGE_PROBES = 6;
const PRODUCT_IMAGE_PROBES = 8;
export const IMAGE_PROBE_BYTES = 131_072;
export const INDEXING_DAILY_LIMIT = 200;

const SOURCES = {
  newsSitemap: "https://developers.google.com/search/docs/crawling-indexing/sitemaps/news-sitemap",
  article: "https://developers.google.com/search/docs/appearance/structured-data/article",
  publisherCenter: "https://support.google.com/news/publisher-center/answer/15898024",
  ugcFreshData: "https://developers.google.com/search/updates",
  favicon: "https://developers.google.com/search/docs/appearance/favicon-in-search",
  siteName: "https://developers.google.com/search/docs/appearance/site-names",
  paywall: "https://developers.google.com/search/docs/appearance/structured-data/paywalled-content",
  preferred: "https://developers.google.com/search/docs/appearance/preferred-sources",
  dates: "https://developers.google.com/search/docs/appearance/publication-dates",
  discover: "https://developers.google.com/search/docs/appearance/google-discover",
  job: "https://developers.google.com/search/docs/appearance/structured-data/job-posting",
  jobPolicy: "https://developers.google.com/search/docs/appearance/structured-data/job-posting#content-policies",
  indexing: "https://developers.google.com/search/apis/indexing-api/v3/quickstart",
  event: "https://developers.google.com/search/docs/appearance/structured-data/event",
  recipe: "https://developers.google.com/search/docs/appearance/structured-data/recipe",
  video: "https://developers.google.com/search/docs/appearance/structured-data/video",
  videoIndexing: "https://support.google.com/webmasters/answer/9495631",
  vacation: "https://developers.google.com/search/docs/appearance/structured-data/vacation-rental",
  hotel: "https://developers.google.com/hotels/hotel-prices/structured-data/hotel-structured-data",
  eeat: "https://developers.google.com/search/docs/fundamentals/creating-helpful-content",
  ftc: "https://www.ftc.gov/business-guidance/resources/ftcs-endorsement-guides-what-people-are-asking",
  hhs: "https://www.hhs.gov/hipaa/for-professionals/privacy/guidance/hipaa-online-tracking/index.html",
  aba: "https://www.americanbar.org/groups/professional_responsibility/publications/model_rules_of_professional_conduct/rule_7_3_solicitation_of_clients/",
  imageRights: "https://developers.google.com/search/docs/appearance/structured-data/image-license-metadata",
  imageAi: "https://developers.google.com/search/docs/appearance/ai-generated-content",
  iptc: "https://iptc.org/standards/photo-metadata/iptc-standard/",
  restaurant: "https://developers.google.com/search/docs/appearance/structured-data/local-business",
  menu: "https://schema.org/Menu"
};

const ARTICLE =
  /^(NewsArticle|ReportageNewsArticle|AnalysisNewsArticle|OpinionNewsArticle|BackgroundNewsArticle|ReviewNewsArticle|AskPublicNewsArticle|Article|BlogPosting|LiveBlogPosting)$/;
const NEWS = /NewsArticle$/;
const EVENT = /^(Event|\w+Event|Festival)$/;
const NOT_EVENT = /^(BroadcastEvent|PublicationEvent|OnDemandEvent)$/;
const LODGING = /^(VacationRental|Hotel|Motel|Resort|BedAndBreakfast|Hostel|LodgingBusiness|Campground)$/;
const MEDICAL =
  /^(MedicalWebPage|MedicalCondition|Drug|DrugClass|MedicalProcedure|MedicalTherapy|Physician|MedicalClinic|MedicalOrganization|Hospital|Dentist|Pharmacy|MedicalSpecialty|HealthTopicContent)$/;
const FINANCE =
  /^(FinancialProduct|LoanOrCredit|MortgageLoan|BankAccount|DepositAccount|InvestmentOrDeposit|InvestmentFund|CreditCard|PaymentCard|BankOrCreditUnion|FinancialService|InsuranceAgency|AccountingService)$/;
const LEGAL = /^(LegalService|Attorney|Notary)$/;
const HEALTH_CONTENT =
  /^(MedicalWebPage|MedicalCondition|Drug|DrugClass|MedicalProcedure|MedicalTherapy|HealthTopicContent)$/;
const HEALTH_TOPIC =
  /\b(symptoms?|treatments?|disease|conditions?|diagnos\w*|medications?|medicines?|therap(y|ies)|infections?|surgery|cancer|diabetes|pregnan\w*|vaccin\w*|side effects|dosage|pain)\b/i;
const RESTAURANT =
  /^(FoodEstablishment|Restaurant|FastFoodRestaurant|CafeOrCoffeeShop|Bakery|BarOrPub|Brewery|Distillery|Winery|IceCreamShop)$/;
const MENU_LINK = /<a\b[^>]*href=["']([^"']*(?:menu|carte|speisekarte|menú)[^"']*)["']/i;
const MENU_ITEMS_CHECKED = 200;
const STATUS_SCHEDULED = /(^|\/)EventScheduled$/i;
const ISO_DURATION =
  /^P(?!$)(\d+(?:\.\d+)?Y)?(\d+(?:\.\d+)?M)?(\d+(?:\.\d+)?W)?(\d+(?:\.\d+)?D)?(T(?=\d)(\d+(?:\.\d+)?H)?(\d+(?:\.\d+)?M)?(\d+(?:\.\d+)?S)?)?$/;
const GENERIC_REVIEWERS =
  /^(admin|administrator|anonymous|user|guest|customer|reader|visitor|test|a? ?happy customer|verified (buyer|customer))$/i;
const PAYWALL_TEXT =
  /\b(subscribe (now )?to (continue|keep) reading|subscribers? only|already a subscriber\?|this (article|story|content) is (for|available to) (paid )?subscribers|create a free account to (continue|keep) reading|you('ve| have) reached your (free )?(article )?limit)\b/i;
const JOB_FEES =
  /\b(application fee|registration fee|processing fee|training fee|pay (a |an )?(small )?fee to (apply|register|start)|deposit (is )?required to (apply|start))\b/i;
const ATS_HOSTS =
  /(greenhouse\.io|lever\.co|myworkdayjobs\.com|workday\.com|smartrecruiters\.com|icims\.com|bamboohr\.com|jobvite\.com|ashbyhq\.com|recruitee\.com|workable\.com|teamtailor\.com|personio\.(de|com)|successfactors\.com|taleo\.net)/i;
const AFFILIATE_DISCLOSURE =
  /\b(affiliate[- ](link|links|commission|partner|disclosure|program|programme)|(we|i) (may |might |will )?(earn|receive|get) (a )?(small )?(commission|compensation)|affiliate-?links?|provision(en)? erhalten|werbelinks?|\*?werbung\b|anzeige\b|liens? (d'affiliation|affiliés?)|enlaces? de afiliados?|link (di )?affiliazione|affiliate ?links? bevat|ontvangen (wij|we|ik) een (kleine )?commissie|commission(s)? (from|on) (qualifying )?purchases|as an amazon associate|paid (link|links|partnership)|sponsored (link|links|post)|we may receive (a )?(compensation|commission))\b/i;
const ATTORNEY_ADVERTISING =
  /\b(attorney advertising|lawyer advertising|advertising material|prior results do not guarantee)\b/i;
const RATE_WORDS =
  /\b(\d{1,2}(\.\d{1,3})?\s?%\s?(apr|apy|interest|fixed|variable|rate))\b|\b(apr|apy|interest rate)s?\s(of|from|at|as low as)\s\d{1,2}(\.\d{1,3})?\s?%/i;
const AS_OF_DATE =
  /\b(as of|rates? (updated|effective|accurate as of|current as of)|updated( on)?|effective( from)?)\s+(\w+\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+\w+\s+\d{4}|\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{2,4}|today)\b/i;
export const APPOINTMENT_PATH =
  /\/(book(ing)?(-(an-)?appointment)?|appointments?|schedule(-an)?(-appointment)?|request-appointment|patient-portal|new-patients?|intake|telehealth|consult(ation)?)(\/|$|\?)/i;
/** @type {[string, RegExp][]} */
export const AD_PIXELS = [
  ["Meta Pixel", /connect\.facebook\.net\/[^"']*\/fbevents\.js|fbq\(\s*['"]init/i],
  ["TikTok Pixel", /analytics\.tiktok\.com\/i18n\/pixel/i],
  ["Google Ads tag", /googleadservices\.com\/pagead\/conversion|gtag\(\s*['"]config['"]\s*,\s*['"]AW-/i],
  ["LinkedIn Insight", /snap\.licdn\.com\/li\.lms-analytics/i],
  ["Microsoft UET", /bat\.bing\.com\/bat\.js/i],
  ["Pinterest tag", /s\.pinimg\.com\/ct\/core\.js/i],
  ["X pixel", /static\.ads-twitter\.com\/uwt\.js/i]
];
const VIDEO_FACADE =
  /<lite-(youtube|vimeo)\b|<div[^>]+class=["'][^"']*\b(youtube-(facade|lazy|player-placeholder)|video-facade|lyt-|ytp-facade|lazy-video|rll-youtube-player)\b|data-(youtube|yt|video)-id=["'][\w-]{6,}/i;
const MONTHS =
  /\b(mins? read|mins?|jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sep(t(ember)?)?|oct(ober)?|nov(ember)?|dec(ember)?|mon(day)?|tue(sday)?|wed(nesday)?|thu(rsday)?|fri(day)?|sat(urday)?|sun(day)?|today|yesterday|ago|updated|minutes?|hours?|days?)\b/g;

/** @param {unknown} value @returns {unknown[]} */
const asList = (value) => (Array.isArray(value) ? value : value == null ? [] : [value]);
/** @param {unknown} value @returns {boolean} */
const present = (value) =>
  value !== undefined &&
  value !== null &&
  value !== "" &&
  !(Array.isArray(value) && !value.some(present)) &&
  !(typeof value === "object" && !Array.isArray(value) && !Object.keys(value).length);
/** @param {unknown} node */
const typesOf = (node) =>
  asList(/** @type {JsonNode | null | undefined} */ (node)?.["@type"]).map((type) =>
    String(type).replace(/^https?:\/\/schema\.org\//, "")
  );
/** @param {unknown} node @param {RegExp} pattern */
const isType = (node, pattern) => typesOf(node).some((type) => pattern.test(type));
/** @param {unknown} value @param {number} [max] */
const text = (value, max = 200) => {
  if (Array.isArray(value)) value = value[0];
  if (value && typeof value === "object") {
    const node = /** @type {JsonNode} */ (value);
    value = node.name ?? node["@id"] ?? node.url ?? node.text ?? "";
  }
  return cleanText(String(value ?? ""), max);
};
/** @param {unknown} value */
const names = (value) =>
  asList(value)
    .map((item) => text(item, 80))
    .filter(Boolean);
/** @param {unknown} value */
const firstUrl = (value) => {
  for (const item of asList(value)) {
    const node = /** @type {JsonNode | null} */ (item);
    const candidate = typeof item === "object" ? node?.contentUrl || node?.url || node?.["@id"] : item;
    if (candidate && /^https?:\/\//i.test(String(candidate))) return String(candidate);
  }
  return "";
};
/** @param {string[]} items */
const listed = (items) =>
  items.slice(0, LIST).join(", ") + (items.length > LIST ? ` and ${items.length - LIST} more` : "");
/** @param {number} count @param {string} word @param {string} [many] */
const plural = (count, word, many = `${word}s`) => `${count} ${count === 1 ? word : many}`;
/** @param {string} [value] */
const urlKey = (value = "") => {
  try {
    const url = new URL(value);
    return `${url.hostname.replace(/^www\./, "").toLowerCase()}${url.pathname.replace(/\/+$/, "") || "/"}${url.search}`;
  } catch {
    return String(value);
  }
};
/** @param {unknown} value */
const dayOf = (value) => {
  const time = Date.parse(String(value || ""));
  return Number.isFinite(time) ? time : NaN;
};
/** @param {unknown} value */
const enumName = (value) =>
  text(value, 80)
    .replace(/^https?:\/\/schema\.org\//i, "")
    .replace(/^schema:/i, "");

/** @param {unknown} value */
export function isIsoDuration(value) {
  return ISO_DURATION.test(String(value || "").trim());
}

/** @param {unknown} value */
export function durationSeconds(value) {
  const match = String(value || "")
    .trim()
    .match(ISO_DURATION);
  if (!match) return NaN;
  /** @param {number} index */
  const part = (index) => parseFloat(match[index] || "0") || 0;
  return (
    part(1) * 31_536_000 +
    part(2) * 2_592_000 +
    part(3) * 604_800 +
    part(4) * 86_400 +
    part(6) * 3600 +
    part(7) * 60 +
    part(8)
  );
}

/** @param {unknown} [bodyText] */
export function contentFingerprint(bodyText = "") {
  const normal = String(bodyText || "")
    .toLowerCase()
    .replace(/\d+/g, " ")
    .replace(MONTHS, " ")
    .replace(/[^\p{L}]+/gu, " ")
    .trim();
  if (normal.length < 200) return "";
  let hash = 0x811c9dc5;
  for (let index = 0; index < normal.length; index += 1) {
    hash ^= normal.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${normal.length.toString(36)}-${hash.toString(36)}`;
}

/** @param {unknown} [hostname] */
export function preferredSourceUrl(hostname = "") {
  const host = String(hostname || "")
    .toLowerCase()
    .replace(/^www\./, "");
  return `https://www.google.com/preferences/favorites?q=${encodeURIComponent(host)}`;
}

/** @param {unknown} [hostname] */
export function preferredSourceSnippet(hostname = "") {
  const url = preferredSourceUrl(hostname);
  return `<a href="${url}" target="_blank" rel="noopener" style="display:inline-flex;align-items:center;gap:8px;padding:10px 16px;border:1px solid #dadce0;border-radius:999px;font:500 14px/1.2 system-ui,sans-serif;color:#1f1f1f;text-decoration:none;background:#fff"><img src="https://www.google.com/favicon.ico" width="16" height="16" alt="">Add us to your favorites on Google</a>`;
}

/** @param {string} html @param {string} selector */
function selectorFound(html, selector) {
  const value = String(selector || "").trim();
  const simple = value.match(/^([a-z][\w-]*)?([.#])([\w-]+)$/i);
  if (!simple) return { checked: false, found: false, chars: 0 };
  const [, tag, kind, name] = simple;
  const attrName = kind === "." ? "class" : "id";
  const pattern = new RegExp(
    `<(${tag || "[a-z][\\w-]*"})\\b[^>]*\\b${attrName}=["']${kind === "." ? `[^"']*(?<![\\w-])${name}(?![\\w-])[^"']*` : name}["'][^>]*>`,
    "i"
  );
  const match = pattern.exec(html);
  if (!match) return { checked: true, found: false, chars: 0 };
  const after = html.slice(match.index + match[0].length, match.index + match[0].length + 40_000);
  const chars = after
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/(script|style)[^>]*>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim().length;
  return { checked: true, found: true, chars };
}

/** @param {JsonNode} node @param {string} html */
function articleFacts(node, html) {
  const parts = /** @type {JsonNode[]} */ (asList(node.hasPart).filter((part) => part && typeof part === "object"));
  const gated = parts.filter(
    (part) => part.isAccessibleForFree === false || /^false$/i.test(String(part.isAccessibleForFree))
  );
  const selectors = gated.map((part) => text(part.cssSelector, 120)).filter(Boolean);
  const free = node.isAccessibleForFree;
  const author = /** @type {JsonNode | undefined} */ (asList(node.author)[0]);
  const reviewer = /** @type {JsonNode | undefined} */ (asList(node.reviewedBy)[0]);
  return {
    type: typesOf(node).find((type) => ARTICLE.test(type)) || "Article",
    headline: text(node.headline || node.name, 160),
    datePublished: text(node.datePublished, 40),
    dateModified: text(node.dateModified, 40),
    authors: names(node.author),
    authorUrl: Boolean(author && typeof author === "object" && (author.url || author.sameAs)),
    publisher: text(node.publisher, 100),
    image: Boolean(firstUrl(node.image)),
    paywalled: free === false || /^false$/i.test(String(free ?? "")),
    gatedParts: gated.length,
    selectors: selectors.slice(0, 3).map((selector) => ({ selector, ...selectorFound(html, selector) })),
    reviewedBy: names(node.reviewedBy).slice(0, 3),
    reviewerCredential: Boolean(
      reviewer &&
      typeof reviewer === "object" &&
      (present(reviewer.hasCredential) || present(reviewer.jobTitle) || present(reviewer.honorificSuffix))
    ),
    lastReviewed: text(node.lastReviewed, 40)
  };
}

/** @param {JsonNode} node */
function jobFacts(node) {
  const types = asList(node.jobLocationType).map((value) => String(value).toUpperCase());
  return {
    title: text(node.title, 120),
    datePosted: text(node.datePosted, 40),
    validThrough: text(node.validThrough, 40),
    directApply: node.directApply === true || /^true$/i.test(String(node.directApply ?? "")),
    salary: present(node.baseSalary) || present(node.estimatedSalary),
    remote: types.includes("TELECOMMUTE"),
    applicantLocation: present(node.applicantLocationRequirements),
    identifier: present(node.identifier),
    employmentType: present(node.employmentType)
  };
}

/** @param {JsonNode} node */
function eventFacts(node) {
  const locations = asList(node.location).filter(Boolean);
  const locationTypes = locations.map((location) =>
    typeof location === "string" ? "Text" : isType(location, /VirtualLocation/) ? "VirtualLocation" : "Place"
  );
  const offer = /** @type {JsonNode | undefined} */ (
    asList(node.offers).find((item) => item && typeof item === "object")
  );
  return {
    name: text(node.name, 120),
    startDate: text(node.startDate, 40),
    endDate: text(node.endDate, 40),
    status: enumName(node.eventStatus),
    mode: enumName(node.eventAttendanceMode),
    locationTypes,
    previousStartDate: present(node.previousStartDate),
    offers: Boolean(offer),
    offerMissing: offer
      ? ["price", "priceCurrency", "availability", "url", "validFrom"].filter((field) => !present(offer[field]))
      : [],
    organizer: present(node.organizer),
    image: Boolean(firstUrl(node.image))
  };
}

/** @param {JsonNode} node */
function recipeFacts(node) {
  const steps = asList(node.recipeInstructions);
  const kind = !steps.length
    ? "none"
    : steps.every((step) => step && typeof step === "object" && isType(step, /^HowTo(Step|Section)$/))
      ? "steps"
      : steps.length === 1 && typeof steps[0] === "string"
        ? "text"
        : steps.every((step) => typeof step === "string")
          ? "strings"
          : "mixed";
  const durations = ["totalTime", "cookTime", "prepTime"]
    .filter((field) => present(node[field]))
    .map((field) => ({ field, value: text(node[field], 40) }));
  const reviews = /** @type {JsonNode[]} */ (
    asList(node.review).filter((review) => review && typeof review === "object")
  );
  const authors = reviews.map((review) => text(review.author, 60));
  const bodies = reviews.map((review) => text(review.reviewBody, 200).toLowerCase()).filter(Boolean);
  return {
    name: text(node.name, 120),
    instructions: kind,
    badDurations: durations.filter((item) => !isIsoDuration(item.value)).map((item) => `${item.field} "${item.value}"`),
    missing: /** @type {string[]} */ (
      [
        !firstUrl(node.image) && "image",
        !present(node.recipeIngredient) && "recipeIngredient",
        kind === "none" && "recipeInstructions",
        !present(node.totalTime) && !present(node.cookTime) && "totalTime",
        !present(node.recipeYield) && "recipeYield",
        !present(/** @type {JsonNode | null | undefined} */ (node.nutrition)?.calories) && "nutrition.calories",
        !present(node.aggregateRating) && "aggregateRating",
        !present(node.recipeCategory) && !present(node.recipeCuisine) && !present(node.keywords) && "recipeCategory",
        !present(node.video) && "video"
      ].filter(Boolean)
    ),
    reviews: reviews.length,
    genericReviewers: authors.filter((name) => !name || GENERIC_REVIEWERS.test(name)).length,
    sameReviewer: authors.length >= 3 && new Set(authors).size === 1,
    copiedReviews: bodies.length >= 3 && new Set(bodies).size < bodies.length
  };
}

/** @param {JsonNode} node */
function videoFacts(node) {
  const publication = /** @type {JsonNode | undefined} */ (
    asList(node.publication).find((item) => item && typeof item === "object")
  );
  const clips = /** @type {JsonNode[]} */ (
    asList(node.hasPart).filter((part) => part && typeof part === "object" && isType(part, /^Clip$/))
  );
  const live = Boolean(
    publication && (publication.isLiveBroadcast === true || /^true$/i.test(String(publication.isLiveBroadcast ?? "")))
  );
  return {
    name: text(node.name, 120),
    duration: durationSeconds(node.duration),
    clips: clips.length,
    badClips: clips.filter((clip) => {
      const start = Number(clip.startOffset);
      const end = Number(clip.endOffset);
      return !Number.isFinite(start) || !present(clip.url) || (Number.isFinite(end) && end <= start);
    }).length,
    seekTo: asList(node.potentialAction).some(
      (action) => action && typeof action === "object" && isType(action, /SeekToAction/)
    ),
    live,
    liveStart: live ? text(publication?.startDate, 40) : "",
    liveEnd: live ? text(publication?.endDate, 40) : "",
    playable: present(node.contentUrl) || present(node.embedUrl)
  };
}

/** @param {JsonNode} node */
function lodgingFacts(node) {
  const vacation = isType(node, /^VacationRental$/);
  const place = /** @type {JsonNode | undefined} */ (
    asList(node.containsPlace).find((item) => item && typeof item === "object")
  );
  const geo = node.geo && typeof node.geo === "object" ? /** @type {JsonNode} */ (node.geo) : null;
  const hasGeo = Boolean(
    (geo && present(geo.latitude) && present(geo.longitude)) || (present(node.latitude) && present(node.longitude))
  );
  const images = asList(node.image).filter(Boolean).length;
  const required = /** @type {string[]} */ (
    vacation
      ? [
          !present(node.name) && "name",
          !present(node.identifier) && "identifier",
          !images && "image",
          !hasGeo && "latitude and longitude",
          !place && "containsPlace",
          place && !present(place.occupancy) && "containsPlace.occupancy"
        ].filter(Boolean)
      : [!present(node.name) && "name", !present(node.address) && "address"].filter(Boolean)
  );
  const recommended = /** @type {string[]} */ (
    vacation
      ? [
          images > 0 && images < VACATION_IMAGES && `${VACATION_IMAGES}+ images (has ${images})`,
          !present(node.address) && "address",
          !present(node.checkinTime) && "checkinTime",
          !present(node.checkoutTime) && "checkoutTime",
          !present(node.aggregateRating) && "aggregateRating",
          !present(node.description) && "description",
          place && !present(place.amenityFeature) && "amenityFeature",
          place && !present(place.numberOfBedrooms) && !present(place.numberOfRooms) && "numberOfBedrooms",
          place && !present(place.bed) && "bed"
        ].filter(Boolean)
      : [
          !hasGeo && "geo",
          !images && "image",
          !present(node.checkinTime) && "checkinTime",
          !present(node.checkoutTime) && "checkoutTime",
          !present(node.priceRange) && "priceRange",
          !present(node.starRating) && "starRating",
          !present(node.amenityFeature) && "amenityFeature",
          !present(node.telephone) && "telephone"
        ].filter(Boolean)
  );
  return {
    type: typesOf(node).find((type) => LODGING.test(type)) || "LodgingBusiness",
    name: text(node.name, 120),
    vacation,
    required,
    recommended
  };
}

/** @param {JsonNode} node */
function menuFacts(node) {
  /** @type {JsonNode[]} */
  const sections = [];
  /** @param {unknown} item @param {number} [depth] */
  const collect = (item, depth = 0) => {
    if (!item || typeof item !== "object" || depth > 4) return;
    const menu = /** @type {JsonNode} */ (item);
    for (const section of asList(menu.hasMenuSection)) collect(section, depth + 1);
    for (const entry of asList(menu.hasMenuItem))
      if (entry && typeof entry === "object") sections.push(/** @type {JsonNode} */ (entry));
  };
  collect(node);
  const items = sections.slice(0, MENU_ITEMS_CHECKED);
  /** @param {JsonNode} item */
  const price = (item) => asList(item.offers).some((offer) => offer && present(/** @type {JsonNode} */ (offer).price));
  return {
    name: text(node.name, 120),
    items: sections.length,
    unnamed: items.filter((item) => !present(item.name)).length,
    unpriced: items.filter((item) => !price(item)).length
  };
}

/** @param {JsonNode} node @param {string} markup */
function restaurantFacts(node, markup) {
  const menus = [...asList(node.hasMenu), ...asList(node.menu)].filter(present);
  const menuUrl =
    menus
      .map((item) =>
        typeof item === "string"
          ? item
          : /** @type {JsonNode} */ (item).url || /** @type {JsonNode} */ (item)["@id"] || ""
      )
      .find(present) || "";
  return {
    type: typesOf(node).find((type) => RESTAURANT.test(type)) || "Restaurant",
    name: text(node.name, 120),
    menu: menus.length > 0,
    menuUrl: text(menuUrl, 300),
    menuPdf: /\.pdf(\?|#|$)/i.test(String(menuUrl)),
    menuLink: menus.length ? "" : text(markup.match(MENU_LINK)?.[1] || "", 300),
    missing: /** @type {string[]} */ (
      [
        !present(node.servesCuisine) && "servesCuisine",
        !present(node.acceptsReservations) && "acceptsReservations",
        !present(node.priceRange) && "priceRange",
        !present(node.openingHoursSpecification) && !present(node.openingHours) && "openingHoursSpecification",
        !present(node.address) && "address",
        !present(node.telephone) && "telephone"
      ].filter(Boolean)
    )
  };
}

/** @param {JsonNode} node */
function imageFacts(node) {
  return {
    url: firstUrl(node.contentUrl) || firstUrl(node.url),
    license: present(node.license),
    acquire: present(node.acquireLicensePage),
    creator: present(node.creator),
    credit: present(node.creditText),
    copyright: present(node.copyrightNotice),
    aiSource: /trainedAlgorithmic|algorithmicMedia/i.test(String(node.digitalSourceType || ""))
  };
}

/** @param {string} [html] */
function htmlSignals(html = "") {
  const head = html.slice(0, Math.max(html.search(/<\/head>/i), 0) || 200_000);
  const iconSizes = [...head.matchAll(/<link\b[^>]*rel=["'][^"']*\bicon\b[^"']*["'][^>]*>/gi)]
    .map((match) => match[0].match(/sizes=["']([^"']+)["']/i)?.[1] || "")
    .filter(Boolean);
  const affiliate = [...html.matchAll(/<a\b[^>]*href=["'](https?:\/\/[^"']+)["']/gi)].filter((match) =>
    isAffiliateLink(match[1].replace(/&amp;/g, "&"))
  ).length;
  const sponsored = (html.match(/<a\b[^>]*rel=["'][^"']*\bsponsored\b/gi) || []).length;
  return {
    feeds: (head.match(/<link\b[^>]*type=["']application\/(rss|atom)\+xml["']/gi) || []).length,
    preferredSource: /(?:^|[^a-z0-9.-])(?:www\.)?google\.com\/preferences\/(?:source|favorites)\?q=/i.test(html),
    facade: VIDEO_FACADE.test(html),
    videoTag: /<video\b/i.test(html),
    embeds: (
      html.match(
        /<iframe\b[^>]*src=["']https?:\/\/(www\.)?(youtube(-nocookie)?\.com\/embed|player\.vimeo\.com|fast\.wistia|player\.cloudinary|iframe\.mediadelivery|customer-[\w]+\.cloudflarestream)/gi
      ) || []
    ).length,
    videoBlocked:
      /<meta\b[^>]*name=["'](robots|googlebot)["'][^>]*content=["'][^"']*(nosnippet|max-video-preview:\s*0)/i.test(
        head
      ) ||
      /<meta\b[^>]*content=["'][^"']*(nosnippet|max-video-preview:\s*0)[^"']*["'][^>]*name=["'](robots|googlebot)["']/i.test(
        head
      ),
    iconSizes,
    affiliate: affiliate + sponsored,
    pixels: AD_PIXELS.filter(([, pattern]) => pattern.test(html)).map(([name]) => name),
    form: /<form\b/i.test(html),
    atsLinks: [...html.matchAll(/<a\b[^>]*href=["']([^"']+)["']/gi)].some((match) => ATS_HOSTS.test(match[1])),
    paywallMarkup:
      /class=["'][^"']*\b(paywall|paywalled|piano-paywall|tp-modal|metered-content|subscriber-only|premium-content)\b/i.test(
        html
      )
  };
}

const FORUM = /^(DiscussionForumPosting|SocialMediaPosting|QAPage)$/;
const FORUM_PAGES = 2;
/** @param {unknown} value */
const counted = (value) => asList(value).some((item) => item !== "" && item !== null && Number.isFinite(Number(item)));
/** @param {JsonNode | null | undefined} node */
const interactionCount = (node) =>
  counted(node?.upvoteCount) ||
  counted(node?.commentCount) ||
  asList(node?.interactionStatistic).some((item) =>
    counted(/** @type {JsonNode | null | undefined} */ (item)?.userInteractionCount)
  );

/** @param {JsonNode} node */
function forumFacts(node) {
  const qa = isType(node, /^QAPage$/);
  const post = qa
    ? /** @type {JsonNode} */ (asList(node.mainEntity).find((item) => item && typeof item === "object") || {})
    : node;
  const answers = /** @type {JsonNode[]} */ (
    [...asList(post.acceptedAnswer), ...asList(post.suggestedAnswer)].filter((item) => item && typeof item === "object")
  );
  return {
    type: qa ? "QAPage" : typesOf(node).find((type) => FORUM.test(type)) || "DiscussionForumPosting",
    author: names(post.author).length > 0,
    created: Boolean(text(post.dateCreated || post.datePublished, 40)),
    modified: Boolean(text(post.dateModified, 40)),
    answerCount: !qa || counted(post.answerCount),
    votes: qa ? interactionCount(post) || answers.some(interactionCount) : interactionCount(post)
  };
}

/** @param {string[]} [jsonTexts] the page's JSON-LD blocks @param {{ html?: string, bodyText?: string }} [page] */
export function verticalFacts(jsonTexts = [], { html = "", bodyText = "" } = {}) {
  /** @type {NodeFacts} */
  const facts = {
    articles: [],
    jobs: [],
    events: [],
    recipes: [],
    videos: [],
    lodging: [],
    restaurants: [],
    menus: [],
    images: [],
    forum: [],
    recipeList: 0,
    medical: false,
    finance: false,
    legal: false,
    webSiteName: "",
    pageReviewedBy: [],
    pageLastReviewed: "",
    pageDateModified: ""
  };
  /** @template T @param {T[]} list @param {T} item */
  const push = (list, item) => list.length < MAX_NODES && list.push(item);
  const counts = { jobs: 0, events: 0, recipes: 0, videos: 0 };
  const markup = String(html || "").slice(0, 1_200_000);
  /** @param {JsonValue} node @param {number} [depth] */
  const visit = (node, depth = 0) => {
    if (depth > 12) return;
    if (Array.isArray(node)) return node.forEach((item) => visit(item, depth + 1));
    if (!node || typeof node !== "object") return;
    if (isType(node, ARTICLE)) push(facts.articles, articleFacts(node, markup));
    if (isType(node, /^JobPosting$/)) {
      counts.jobs += 1;
      push(facts.jobs, jobFacts(node));
    }
    if (isType(node, EVENT) && !isType(node, NOT_EVENT)) {
      counts.events += 1;
      push(facts.events, eventFacts(node));
    }
    if (isType(node, /^Recipe$/)) {
      counts.recipes += 1;
      push(facts.recipes, recipeFacts(node));
    }
    if (isType(node, /^VideoObject$/)) {
      counts.videos += 1;
      push(facts.videos, videoFacts(node));
    }
    if (isType(node, FORUM)) push(facts.forum, forumFacts(node));
    if (isType(node, LODGING)) push(facts.lodging, lodgingFacts(node));
    if (isType(node, RESTAURANT)) push(facts.restaurants, restaurantFacts(node, markup));
    else if (isType(node, /^Menu$/)) push(facts.menus, menuFacts(node));
    if (
      isType(node, /^ImageObject$/) &&
      (present(node.license) || present(node.acquireLicensePage) || present(node.digitalSourceType))
    )
      push(facts.images, imageFacts(node));
    if (isType(node, /^ItemList$/))
      facts.recipeList = Math.max(
        facts.recipeList,
        asList(node.itemListElement).filter(
          (item) =>
            item &&
            (typeof item === "string" || /** @type {JsonNode} */ (item).url || /** @type {JsonNode} */ (item).item)
        ).length
      );
    if (isType(node, MEDICAL)) facts.medical = true;
    if (isType(node, HEALTH_CONTENT)) facts.healthContent = true;
    if (isType(node, FINANCE)) facts.finance = true;
    if (isType(node, LEGAL)) facts.legal = true;
    if (isType(node, /^WebSite$/)) facts.webSiteName ||= text(node.name || node.alternateName, 100);
    if (isType(node, /WebPage$/)) {
      if (present(node.reviewedBy)) facts.pageReviewedBy = names(node.reviewedBy).slice(0, 3);
      facts.pageLastReviewed ||= text(node.lastReviewed, 40);
      facts.pageDateModified ||= text(node.dateModified, 40);
    }
    for (const [key, value] of Object.entries(node))
      if (key !== "@context") visit(/** @type {JsonValue} */ (value), depth + 1);
  };
  for (const json of jsonTexts) {
    try {
      visit(JSON.parse(json));
    } catch {
      continue;
    }
  }
  const signals = htmlSignals(markup);
  const schemaHit =
    facts.articles.length ||
    counts.jobs ||
    counts.events ||
    counts.recipes ||
    counts.videos ||
    facts.lodging.length ||
    facts.restaurants.length ||
    facts.menus.length ||
    facts.images.length ||
    facts.forum.length ||
    facts.medical ||
    facts.finance ||
    facts.legal;
  const htmlHit = signals.facade || signals.affiliate || signals.paywallMarkup || PAYWALL_TEXT.test(bodyText);
  if (!schemaHit && !htmlHit) return null;
  const dateModified = facts.articles.find((article) => article.dateModified)?.dateModified || facts.pageDateModified;
  return {
    ...facts,
    counts,
    signals,
    dateModified,
    fingerprint: dateModified ? contentFingerprint(bodyText) : ""
  };
}

/** @param {unknown} [block] one <url> entry of a sitemap */
export function parseNewsSitemapBlock(block = "") {
  const news = String(block).match(/<news:news\b[\s\S]*?<\/news:news>/i)?.[0];
  if (!news) return null;
  /** @param {string} name */
  const tag = (name) =>
    cleanText(
      (news.match(new RegExp(`<news:${name}[^>]*>([\\s\\S]*?)<\\/news:${name}>`, "i"))?.[1] || "").replace(
        /<!\[CDATA\[([\s\S]*?)\]\]>/g,
        "$1"
      ),
      160
    );
  return { name: tag("name"), language: tag("language"), date: tag("publication_date"), title: tag("title") };
}

/** @param {Uint8Array | ArrayBuffer | ArrayLike<number> | null | undefined} bytes the first bytes of an image file */
export function readImageMetadata(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  const size = imageDimensions(view);
  let raw = "";
  for (let index = 0; index < view.length; index += 8192)
    raw += String.fromCharCode.apply(
      null,
      /** @type {number[]} */ (/** @type {unknown} */ (view.subarray(index, Math.min(index + 8192, view.length))))
    );
  const rights =
    /xmpRights:(WebStatement|UsageTerms|Marked)|plus:Licensor|Iptc4xmpCore:|photoshop:(Credit|Source)|dc:rights|Photoshop 3\.0\u0000[\s\S]{0,400}8BIM\u0004\u0004/.test(
      raw
    );
  const ai =
    raw.match(
      /digitalsourcetype\/(trainedAlgorithmicMedia|compositeWithTrainedAlgorithmicMedia|algorithmicMedia|compositeSynthetic)/i
    )?.[1] || "";
  const c2pa = /jumb[\s\S]{0,64}c2pa|c2pa\.(claim|assertions|signature)|caBX/.test(raw);
  const stock =
    raw.match(
      /\b(Shutterstock|Getty Images|iStock|Adobe Stock|Depositphotos|Dreamstime|123RF|Alamy|Pexels|Unsplash|Freepik|Pixabay|Bigstock)\b/i
    )?.[1] || "";
  return {
    rights,
    ai,
    c2pa,
    stock,
    width: size?.width || 0,
    height: size?.height || 0,
    any: rights || Boolean(ai) || c2pa || /<x:xmpmeta|http:\/\/ns\.adobe\.com\/xap\/1\.0\//.test(raw)
  };
}

/** @description Whether an image probe is one imageProbeTargets sampled for the image rights checks. The same probe list also carries product images (Merchant checks), author photos (quality audit) and the site logo (site name checks), which must not switch on the image rights vertical or its findings.
 * @param {{ ok?: boolean, kind?: string } | null | undefined} probe
 */
const isVerticalImageProbe = (probe) => Boolean(probe?.ok) && (probe?.kind === "licensed" || probe?.kind === "article");

/** @param {AuditPage[]} [pages] */
export function imageProbeTargets(pages = []) {
  /** @type {{ url: string, kind: string, page: string | undefined }[]} */
  const targets = [];
  const seen = new Set();
  /** @param {string} url @param {string} kind @param {AuditPage} page */
  const add = (url, kind, page) => {
    if (!url || seen.has(url) || targets.length >= IMAGE_PROBES || !/^https?:\/\//i.test(url)) return;
    seen.add(url);
    targets.push({ url, kind, page: page.finalUrl || page.url });
  };
  for (const page of pages) for (const image of page.verticalFacts?.images || []) add(image.url, "licensed", page);
  for (const page of pages)
    if (page.verticalFacts?.articles?.length)
      add(page.rendered?.openGraph?.image || page.static?.openGraph?.image || "", "article", page);
  const limit = targets.length + PRODUCT_IMAGE_PROBES;
  for (const page of pages)
    for (const product of page.storeFacts?.products || []) {
      if (targets.length >= limit || !product.hasOffer || !product.image) continue;
      let url;
      try {
        url = new URL(product.image, page.finalUrl || page.url).href;
      } catch {
        continue;
      }
      if (seen.has(url) || !/^https?:\/\//i.test(url)) continue;
      seen.add(url);
      targets.push({ url, kind: "product", page: page.finalUrl || page.url });
    }
  return targets;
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
  category: "verticals",
  ...extra
});

/** @typedef {ReturnType<typeof finding>} VerticalFinding */

/** @param {AuditPage[]} [pages] */
function verticalPages(pages = []) {
  return pages
    .filter((page) => page.isHtml !== false && page.verticalFacts)
    .map((page) => ({
      page,
      facts: /** @type {VerticalFacts} */ (page.verticalFacts),
      url: page.finalUrl || page.url,
      label: pathOf(page.finalUrl || page.url),
      body: page.rendered?.bodyText || page.static?.bodyText || "",
      lang: String(page.rendered?.lang || page.static?.lang || "").replace("_", "-"),
      words: Number(page.rendered?.wordCount || page.static?.wordCount || 0),
      ok: !page.status || (page.status >= 200 && page.status < 300)
    }));
}

/** @param {AuditPage[]} [pages] @param {{ newsEntries?: number }} [options] */
export function siteVerticals(pages = [], { newsEntries = 0 } = {}) {
  const rows = verticalPages(pages);
  /** @param {(row: VerticalRow) => unknown} pick */
  const count = (pick) => rows.filter(pick).length;
  const newsPages = count((row) => row.facts.articles.some((article) => NEWS.test(article.type)));
  const articlePages = count((row) => row.facts.articles.length > 0);
  return {
    news: newsPages > 0 || newsEntries > 0,
    newsSite: newsPages > 0 || newsEntries > 0,
    publisher: newsPages > 0 || newsEntries > 0 || articlePages >= 3,
    jobs: count((row) => row.facts.counts.jobs > 0) > 0,
    events: count((row) => row.facts.counts.events > 0) > 0,
    recipes: count((row) => row.facts.counts.recipes > 0) > 0,
    video: count((row) => row.facts.counts.videos > 0 || row.facts.signals.facade) > 0,
    lodging: count((row) => row.facts.lodging.length > 0) > 0,
    restaurants: count((row) => (row.facts.restaurants || []).length > 0) > 0,
    ymyl: count((row) => row.facts.medical || row.facts.finance || row.facts.legal) > 0,
    images: count((row) => row.facts.images.length > 0) > 0,
    forum: count((row) => (row.facts.forum || []).length > 0) >= FORUM_PAGES
  };
}

/** @param {{ rows: VerticalRow[], inventoryUrls: InventoryUrl[], sitemaps: NewsSitemap[], home: AuditPage | undefined, now: number, kinds: VerticalKinds }} input */
function newsChecks({ rows, inventoryUrls, sitemaps, home, now, kinds }) {
  /** @type {VerticalFinding[]} */
  /** @type {VerticalFinding[]} */
  const findings = [];
  const entries = /** @type {(InventoryUrl & { news: NewsEntry })[]} */ (inventoryUrls.filter((item) => item.news));
  if (entries.length) {
    const cutoff = now - NEWS_SITEMAP_DAYS * DAY;
    const old = entries.filter((item) => dayOf(item.news.date) < cutoff);
    const undated = entries.filter((item) => !Number.isFinite(dayOf(item.news.date)));
    const incomplete = entries.filter((item) => !item.news.name || !item.news.language || !item.news.title);
    const big = sitemaps.filter((sitemap) => Number(sitemap.newsCount || 0) > NEWS_SITEMAP_MAX);
    const nameSet = [...new Set(entries.map((item) => item.news.name).filter(Boolean))];
    const problems = [
      old.length &&
        `${plural(old.length, "article")} older than 2 days, such as ${listed(old.map((item) => pathOf(item.url)))}`,
      undated.length && `${plural(undated.length, "entry", "entries")} without a valid publication_date`,
      incomplete.length &&
        `${plural(incomplete.length, "entry", "entries")} missing news:name, news:language or news:title`,
      big.length &&
        `${listed(big.map((sitemap) => `${pathOf(sitemap.url)} (${sitemap.newsCount} ${forCount(sitemap.newsCount, "URL", "URLs")})`))} over the 1,000 URL limit`,
      nameSet.length > 1 && `more than one publication name (${listed(nameSet)})`
    ].filter(Boolean);
    if (problems.length)
      findings.push(
        finding(
          old.length && !undated.length && !incomplete.length && !big.length ? "notice" : "warning",
          "Google News sitemap breaks the news rules",
          "A news sitemap should only list articles from the last 2 days, at most 1,000 URLs, each with the same publication name and its language. Google ignores entries that break these rules and may crawl new stories later.",
          `${problems.join("; ")}.`,
          "Generate the news sitemap from articles published in the last 48 hours only, set news:name to the exact name in Publisher Center, and give every entry news:language, news:publication_date (W3C format) and news:title.",
          { source: SOURCES.newsSitemap, workType: "technical" }
        )
      );
  } else if (
    kinds.news &&
    rows.filter((row) => row.facts.articles.some((article) => NEWS.test(article.type))).length >= 2
  )
    findings.push(
      finding(
        "notice",
        "No Google News sitemap",
        "A news sitemap helps Google find new stories within minutes instead of hours, which matters most for Top Stories.",
        `${plural(rows.filter((row) => row.facts.articles.some((article) => NEWS.test(article.type))).length, "page")} ${forCount(rows.filter((row) => row.facts.articles.some((article) => NEWS.test(article.type))).length, "uses", "use")} NewsArticle markup, but no sitemap has news:news entries.`,
        "Add a separate news sitemap that lists articles from the last 2 days with news:publication, news:publication_date and news:title, and list it in robots.txt.",
        { source: SOURCES.newsSitemap, workType: "technical", effort: "1-3 hours" }
      )
    );

  const articles = rows.flatMap((row) =>
    row.facts.articles
      .filter((article) => NEWS.test(article.type) || kinds.news)
      .map((article) => ({ ...article, label: row.label }))
  );
  const gaps = articles
    .map((article) => ({
      label: article.label,
      missing: /** @type {string[]} */ (
        [
          !article.headline && "headline",
          !article.image && "image",
          !article.datePublished && "datePublished",
          !article.dateModified && "dateModified",
          !article.authors.length && "author",
          article.authors.length > 0 && !article.authorUrl && "author.url",
          !article.publisher && "publisher"
        ].filter(Boolean)
      )
    }))
    .filter((item) => item.missing.length);
  if (kinds.news && gaps.length) {
    const hard = gaps.some((item) =>
      item.missing.some((field) => ["headline", "image", "datePublished", "author"].includes(field))
    );
    findings.push(
      finding(
        hard ? "warning" : "notice",
        "News article markup is incomplete",
        "Google uses headline, image, dates, author (with a profile URL) and publisher to show articles in Top Stories, the News tab and Discover, and to judge who wrote them.",
        `${listed(gaps.map((item) => `${item.label} (no ${item.missing.join(", ")})`))}.`,
        "Fill every NewsArticle with headline, image (1200 px wide), datePublished and dateModified with time zone, author as a Person with name and url, and publisher.",
        { source: SOURCES.article }
      )
    );
  }

  if (kinds.news) {
    const dates = [
      ...articles.map((article) => dayOf(article.datePublished)),
      ...entries.map((item) => dayOf(item.news.date))
    ].filter(Number.isFinite);
    const newest = dates.length ? Math.max(...dates) : NaN;
    if (Number.isFinite(newest) && now - newest > STALE_NEWS_DAYS * DAY)
      findings.push(
        finding(
          "notice",
          "No new articles in over a month",
          "Google News and Top Stories favour publishers that post regularly. A long gap makes Google crawl the site less often, so new stories are picked up later.",
          `The newest article date found is ${new Date(newest).toISOString().slice(0, 10)}, ${Math.round((now - newest) / DAY)} ${forCount(Math.round((now - newest) / DAY), "day", "days")} ago.`,
          "Publish on a steady schedule, or check that your newest articles are linked from the homepage and listed in the sitemap.",
          { source: SOURCES.publisherCenter, confidence: "needs-review", workType: "content", effort: "Ongoing" }
        )
      );
    const homeFacts = home?.verticalFacts;
    const sizes = (homeFacts?.signals?.iconSizes || []).map((size) => size.toLowerCase());
    const badIcon =
      sizes.length > 0 &&
      !sizes.some(
        (size) =>
          size === "any" || ((Number(size.split("x")[0]) || 0) >= 48 && size.split("x")[0] === size.split("x")[1])
      );
    const noName = home && !homeFacts?.webSiteName;
    if (badIcon || noName)
      findings.push(
        finding(
          "notice",
          "Site name or favicon isn't ready for Google News",
          "Google News, Top Stories and Discover show your site name and a square favicon next to every story. Without WebSite markup Google guesses the name, and a favicon smaller than 48 px looks blurry or is skipped.",
          [
            noName && "The homepage has no WebSite markup with a name",
            badIcon && `favicon sizes are ${sizes.join(", ")}`
          ]
            .filter(Boolean)
            .join("; ") + ".",
          'Add WebSite JSON-LD with "name" on the homepage, and a square favicon of at least 48x48 px, such as 48x48 or 96x96.',
          { source: SOURCES.siteName, effort: "15-30 min" }
        )
      );
  }
  if (
    kinds.publisher &&
    home &&
    home.isHtml !== false &&
    !rows.some((row) => row.facts.signals.feeds) &&
    !home.verticalFacts?.signals?.feeds
  )
    findings.push(
      finding(
        "notice",
        "No RSS or Atom feed linked",
        "Readers follow publishers in Google Discover and Publisher Center through a feed, and feed readers and AI assistants use it to pick up new posts.",
        'No crawled page has a <link rel="alternate" type="application/rss+xml"> in its head.',
        'Publish a feed of your latest articles and link it in the head of every page: <link rel="alternate" type="application/rss+xml" title="Latest" href="/feed.xml">.',
        { source: SOURCES.discover, effort: "30-60 min" }
      )
    );
  return findings;
}

/** @param {{ rows: VerticalRow[] }} input */
function paywallChecks({ rows }) {
  /** @type {VerticalFinding[]} */
  const findings = [];
  const noParts = rows.filter((row) => row.facts.articles.some((article) => article.paywalled && !article.gatedParts));
  const missing = rows.flatMap((row) =>
    row.facts.articles.flatMap((article) =>
      article.selectors.filter((item) => item.checked && !item.found).map((item) => `${row.label} (${item.selector})`)
    )
  );
  const emptyGate = rows.flatMap((row) =>
    row.facts.articles.flatMap((article) =>
      article.selectors
        .filter((item) => item.found && item.chars < 200)
        .map((item) => `${row.label} (${item.selector})`)
    )
  );
  const unmarked = rows.filter(
    (row) =>
      (PAYWALL_TEXT.test(row.body) || row.facts.signals.paywallMarkup) &&
      !row.facts.articles.some((article) => article.paywalled || article.gatedParts)
  );
  if (noParts.length || missing.length)
    findings.push(
      finding(
        "warning",
        "Paywall markup doesn't point at the gated text",
        "Google needs isAccessibleForFree false plus a hasPart cssSelector that matches the hidden section. Without it, showing Googlebot more than readers can look like cloaking.",
        [
          noParts.length &&
            `${listed(noParts.map((row) => row.label))} set isAccessibleForFree false without a hasPart`,
          missing.length && `the cssSelector matches nothing in the HTML on ${listed(missing)}`
        ]
          .filter(Boolean)
          .join("; ") + ".",
        'Wrap the gated text in an element with a class (for example class="paywall") and add "hasPart": { "@type": "WebPageElement", "isAccessibleForFree": false, "cssSelector": ".paywall" } to the article.',
        { source: SOURCES.paywall }
      )
    );
  if (emptyGate.length)
    findings.push(
      finding(
        "warning",
        "Gated article text isn't in the HTML",
        "With a flexible sampling paywall, Google should get the full article in the HTML. These gated sections are empty in the page source, so Google can only rank the free teaser.",
        `${listed(emptyGate)} ${emptyGate.length === 1 ? "has" : "have"} under 200 characters inside the gated element.`,
        "Serve the full article text inside the gated element and hide it for non-subscribers with CSS or JavaScript, or serve it to verified Googlebot only.",
        { source: SOURCES.paywall, confidence: "needs-review", workType: "technical", effort: "1-3 hours" }
      )
    );
  if (unmarked.length)
    findings.push(
      finding(
        "warning",
        "Paywall has no paywall markup",
        "These pages show a subscription wall but say nothing about it in structured data. If Google sees more text than readers do, it can treat the page as cloaking.",
        `${listed(unmarked.map((row) => row.label))} ${unmarked.length === 1 ? "shows" : "show"} a subscribe-to-read wall.`,
        'Add "isAccessibleForFree": false and a hasPart WebPageElement with the cssSelector of the gated section to the article markup.',
        { source: SOURCES.paywall, confidence: "needs-review" }
      )
    );
  return findings;
}

/** @param {{ rows: VerticalRow[], kinds: VerticalKinds, hostname: string }} input */
function preferredSourceChecks({ rows, kinds, hostname }) {
  if (!kinds.newsSite || !hostname || rows.some((row) => row.facts.signals.preferredSource)) return [];
  return [
    finding(
      "notice",
      "No Add to favorites button for Google",
      "Readers who add your site to their Google favorites see more of your stories in Top Stories, AI features in Search and Discover. A button on each article makes that one click.",
      "No crawled article links to Google's favorites page for your domain.",
      `Add a button that links to ${preferredSourceUrl(hostname)} near the byline or at the end of each article. Your fix files include the snippet.`,
      { source: SOURCES.preferred, snippet: preferredSourceSnippet(hostname), workType: "content", effort: "15-30 min" }
    )
  ];
}

/** @param {{ rows: VerticalRow[], previousPages: VerticalPageMemory[] | null, now: number }} input */
function freshnessChecks({ rows, previousPages, now }) {
  /** @type {VerticalFinding[]} */
  const findings = [];
  const before = new Map((previousPages || []).map((page) => [urlKey(page.url), page]));
  /** @type {string[]} */
  const bumped = [];
  for (const row of rows) {
    const old = before.get(urlKey(row.url));
    const modified = dayOf(row.facts.dateModified);
    if (!old || !row.facts.fingerprint || !old.fingerprint || !Number.isFinite(modified)) continue;
    const oldModified = dayOf(old.dateModified);
    if (Number.isFinite(oldModified) && modified > oldModified + 60_000 && old.fingerprint === row.facts.fingerprint)
      bumped.push(
        `${row.label} (${String(old.dateModified).slice(0, 10)} → ${String(row.facts.dateModified).slice(0, 10)})`
      );
  }
  if (bumped.length)
    findings.push(
      finding(
        "warning",
        "Updated date changed but the content didn't",
        "Google says to change the updated date only after a real edit. Bumping dates without new content can cost trust in Top Stories and Discover, and Google may ignore your dates.",
        `${listed(bumped)}: dateModified moved forward since the last audit while the text stayed the same.`,
        "Only change dateModified and the visible updated date when facts, sections or media change. Turn off plugins that refresh dates on a schedule.",
        { source: SOURCES.dates, workType: "content", effort: "15-30 min" }
      )
    );
  const future = rows.filter((row) => dayOf(row.facts.dateModified) > now + DAY);
  const reversed = rows.filter((row) =>
    row.facts.articles.some((article) => dayOf(article.dateModified) < dayOf(article.datePublished) - DAY)
  );
  if (future.length || reversed.length)
    findings.push(
      finding(
        "warning",
        "Article dates don't add up",
        "Google ignores dates it can't trust. A modified date in the future or before the published date makes the page look less fresh, not more.",
        [
          future.length && `dateModified is in the future on ${listed(future.map((row) => row.label))}`,
          reversed.length && `dateModified is before datePublished on ${listed(reversed.map((row) => row.label))}`
        ]
          .filter(Boolean)
          .join("; ") + ".",
        "Write both dates in ISO 8601 with a time zone from the real publish and edit times in your CMS.",
        { source: SOURCES.dates, effort: "15-30 min" }
      )
    );
  return findings;
}

/** @param {{ rows: VerticalRow[], now: number }} input */
function jobChecks({ rows, now }) {
  /** @type {VerticalFinding[]} */
  const findings = [];
  const jobRows = rows.filter((row) => row.facts.counts.jobs > 0);
  if (!jobRows.length) return findings;
  const today = now;
  const expired = jobRows.filter((row) => row.ok && row.facts.jobs.some((job) => dayOf(job.validThrough) < today));
  const stale = jobRows.filter(
    (row) =>
      row.ok &&
      row.facts.jobs.some(
        (job) =>
          !job.validThrough &&
          Number.isFinite(dayOf(job.datePosted)) &&
          today - dayOf(job.datePosted) > OLD_JOB_DAYS * DAY
      )
  );
  if (expired.length || stale.length)
    findings.push(
      finding(
        expired.length ? "warning" : "notice",
        "Expired jobs are still live",
        "Google can take manual action against sites that leave expired jobs in Google for Jobs. Job seekers who apply to filled roles stop trusting the listings.",
        [
          expired.length && `validThrough is in the past on ${listed(expired.map((row) => row.label))}`,
          stale.length &&
            `${listed(stale.map((row) => row.label))} ${stale.length === 1 ? "was" : "were"} posted over ${OLD_JOB_DAYS} days ago with no validThrough`
        ]
          .filter(Boolean)
          .join("; ") + ".",
        "When a role closes, return 404 or 410, or remove the JobPosting markup, then notify Google with the Indexing API (one click on the report). Add validThrough to every open role.",
        { source: SOURCES.job, workType: "technical" }
      )
    );
  const lists = jobRows.filter((row) => row.facts.counts.jobs > 1);
  if (lists.length)
    findings.push(
      finding(
        "warning",
        "Job markup on job list pages",
        "Google only accepts JobPosting markup on the page for one job. Markup on search or list pages breaks the job posting rules and can lead to a manual action.",
        `${listed(lists.map((row) => `${row.label} (${row.facts.counts.jobs} ${forCount(row.facts.counts.jobs, "job", "jobs")})`))}.`,
        "Remove JobPosting from list and search pages and keep one JobPosting on each job's own page.",
        { source: SOURCES.jobPolicy }
      )
    );
  const remoteGaps = jobRows.filter((row) => row.facts.jobs.some((job) => job.remote && !job.applicantLocation));
  const noSalary = jobRows.filter((row) => row.facts.jobs.some((job) => !job.salary));
  const directApply = jobRows.filter(
    (row) => row.facts.jobs.some((job) => job.directApply) && !row.facts.signals.form && row.facts.signals.atsLinks
  );
  const fees = jobRows.filter((row) => JOB_FEES.test(row.body));
  if (remoteGaps.length)
    findings.push(
      finding(
        "warning",
        "Remote jobs don't say where applicants can live",
        "Google needs applicantLocationRequirements on remote (TELECOMMUTE) jobs. Without it the job is left out of results.",
        `${listed(remoteGaps.map((row) => row.label))}.`,
        'Add "applicantLocationRequirements": { "@type": "Country", "name": "US" } (one per allowed country or state).',
        { source: SOURCES.job, effort: "15-30 min" }
      )
    );
  if (directApply.length)
    findings.push(
      finding(
        "warning",
        "directApply is set but applying leaves the page",
        "directApply true means people can apply on this page without extra steps. These pages send applicants to another site, so Google may drop the Apply badge or the job.",
        `${listed(directApply.map((row) => row.label))} link to an applicant tracking system and have no form.`,
        "Set directApply to false, or embed the application form on the job page.",
        { source: SOURCES.job, confidence: "needs-review", effort: "15-30 min" }
      )
    );
  if (fees.length)
    findings.push(
      finding(
        "critical",
        "Job pages ask applicants to pay",
        "Google's job posting rules ban jobs that ask applicants for money. These pages can be removed from Google for Jobs and the site can get a manual action.",
        `${listed(fees.map((row) => row.label))} mention an application, training or registration fee.`,
        "Remove any fee from the application process, or remove the JobPosting markup from these pages.",
        { source: SOURCES.jobPolicy, confidence: "needs-review", workType: "content", effort: "15-30 min" }
      )
    );
  if (noSalary.length)
    findings.push(
      finding(
        "notice",
        "Jobs have no salary in the markup",
        "Google shows pay in job results and lets people filter by it. Many US states and the EU also require pay ranges in job ads.",
        `${listed(noSalary.map((row) => row.label))}.`,
        'Add baseSalary with a MonetaryAmount range, for example "baseSalary": { "@type": "MonetaryAmount", "currency": "USD", "value": { "@type": "QuantitativeValue", "minValue": 60000, "maxValue": 75000, "unitText": "YEAR" } }.',
        { source: SOURCES.job, workType: "content", effort: "15-30 min" }
      )
    );
  return findings;
}

/** @param {{ rows: VerticalRow[], now: number }} input */
function eventChecks({ rows, now }) {
  /** @type {VerticalFinding[]} */
  const findings = [];
  const eventRows = rows.filter((row) => row.facts.counts.events > 0);
  if (!eventRows.length) return findings;
  /** @param {EventFacts} event */
  const ended = (event) => {
    const end = dayOf(event.endDate || event.startDate);
    return Number.isFinite(end) && end < now - DAY;
  };
  const past = eventRows.filter((row) =>
    row.facts.events.some((event) => ended(event) && (!event.status || STATUS_SCHEDULED.test(event.status)))
  );
  const rescheduled = eventRows.filter((row) =>
    row.facts.events.some((event) => /Rescheduled$/i.test(event.status) && !event.previousStartDate)
  );
  const modeClash = eventRows.filter((row) =>
    row.facts.events.some((event) => {
      const mode = event.mode.replace(/EventAttendanceMode$/i, "");
      const virtual = event.locationTypes.includes("VirtualLocation");
      const place = event.locationTypes.includes("Place");
      if (/^Online$/i.test(mode)) return !virtual || place;
      if (/^Mixed$/i.test(mode)) return !virtual || !place;
      if (/^Offline$/i.test(mode) || /MovedOnline$/i.test(event.status))
        return /MovedOnline$/i.test(event.status) ? !virtual : virtual && !place;
      return virtual && !mode;
    })
  );
  const offers = eventRows.filter((row) => row.facts.events.some((event) => event.offerMissing.length));
  const noZone = eventRows.filter((row) =>
    row.facts.events.some(
      (event) => /T\d{2}:\d{2}/.test(event.startDate) && !/(Z|[+-]\d{2}:?\d{2})$/i.test(event.startDate)
    )
  );
  const multi = eventRows.filter((row) => row.facts.counts.events > 1);
  if (past.length)
    findings.push(
      finding(
        "notice",
        "Past events are still marked as upcoming",
        "Google doesn't show events that already happened. Keeping ended events in markup and sitemaps wastes crawl on pages that can't earn the event result.",
        `${listed(past.map((row) => row.label))}.`,
        "Remove ended events from the event sitemap and listing pages, and either archive the page without Event markup or move it to the next date.",
        { source: SOURCES.event, workType: "content", effort: "15-30 min" }
      )
    );
  if (rescheduled.length || modeClash.length)
    findings.push(
      finding(
        "warning",
        "Event status or attendance mode doesn't match the event",
        "Google shows the status and whether an event is online or in person. Rescheduled events need the previous date, and online events need a VirtualLocation with a URL.",
        [
          rescheduled.length &&
            `EventRescheduled without previousStartDate on ${listed(rescheduled.map((row) => row.label))}`,
          modeClash.length &&
            `attendance mode and location type don't match on ${listed(modeClash.map((row) => row.label))}`
        ]
          .filter(Boolean)
          .join("; ") + ".",
        "Use OfflineEventAttendanceMode with a Place, OnlineEventAttendanceMode with a VirtualLocation, and MixedEventAttendanceMode with both. Add previousStartDate when you set EventRescheduled.",
        { source: SOURCES.event, effort: "15-30 min" }
      )
    );
  if (offers.length || noZone.length)
    findings.push(
      finding(
        "notice",
        "Event tickets or times are incomplete",
        "Google shows ticket price, availability and a link, and converts times for searchers in other time zones. Missing offer fields or time zones hide them or show the wrong time.",
        [
          offers.length &&
            `offers miss ${[...new Set(eventRows.flatMap((row) => row.facts.events.flatMap((event) => event.offerMissing)))].join(", ")} on ${listed(offers.map((row) => row.label))}`,
          noZone.length && `startDate has no time zone offset on ${listed(noZone.map((row) => row.label))}`
        ]
          .filter(Boolean)
          .join("; ") + ".",
        "Give each offer price, priceCurrency, availability, url and validFrom, and write times like 2026-05-01T19:30-05:00.",
        { source: SOURCES.event, effort: "15-30 min" }
      )
    );
  if (multi.length)
    findings.push(
      finding(
        "notice",
        "Several events share one page",
        "Google works best with one event per page. Event list pages should link to each event's own page, which carries the Event markup.",
        `${listed(multi.map((row) => `${row.label} (${row.facts.counts.events} ${forCount(row.facts.counts.events, "event", "events")})`))}.`,
        "Give each event its own URL with its own Event markup, and keep the list page as a plain list or an ItemList of links.",
        { source: SOURCES.event, confidence: "needs-review", effort: "1-3 hours" }
      )
    );
  return findings;
}

/** @param {{ rows: VerticalRow[] }} input */
function recipeChecks({ rows }) {
  /** @type {VerticalFinding[]} */
  const findings = [];
  const recipeRows = rows.filter((row) => row.facts.counts.recipes > 0);
  if (!recipeRows.length) return findings;
  const collections = recipeRows.filter((row) => row.facts.counts.recipes > 1);
  if (collections.length)
    findings.push(
      finding(
        "warning",
        "Full recipe markup on collection pages",
        "Google wants full Recipe markup only on the page for one dish. Round-ups should use an ItemList of links to each recipe page, which can earn the recipe carousel.",
        `${listed(collections.map((row) => `${row.label} (${row.facts.counts.recipes} ${forCount(row.facts.counts.recipes, "recipe", "recipes")})`))}.`,
        "Keep Recipe markup on single recipe pages. On round-ups, use an ItemList whose ListItems point at each recipe URL.",
        { source: SOURCES.recipe }
      )
    );
  const textSteps = recipeRows.filter((row) =>
    row.facts.recipes.some((recipe) => ["text", "strings", "mixed"].includes(recipe.instructions))
  );
  const badTimes = recipeRows.flatMap((row) =>
    row.facts.recipes.flatMap((recipe) => recipe.badDurations.map((item) => `${row.label} ${item}`))
  );
  if (textSteps.length || badTimes.length)
    findings.push(
      finding(
        badTimes.length ? "warning" : "notice",
        "Recipe steps or times aren't machine readable",
        'Google and voice assistants read each HowToStep aloud and show cook times. A single block of instructions or times like "30 min" can\'t be used.',
        [
          textSteps.length && `instructions are plain text on ${listed(textSteps.map((row) => row.label))}`,
          badTimes.length && `not ISO 8601 durations: ${listed(badTimes)}`
        ]
          .filter(Boolean)
          .join("; ") + ".",
        'Write recipeInstructions as a list of HowToStep objects with text, and times as ISO 8601 durations like "PT30M" or "PT1H15M".',
        { source: SOURCES.recipe, effort: "15-60 min" }
      )
    );
  const thin = recipeRows.filter((row) => row.facts.recipes.some((recipe) => recipe.missing.length >= 3));
  if (thin.length) {
    const fields = [...new Set(thin.flatMap((row) => row.facts.recipes.flatMap((recipe) => recipe.missing)))];
    findings.push(
      finding(
        "notice",
        "Recipe markup misses recommended fields",
        "Recipes with ratings, times, calories and a video take more space in results and win the carousel more often.",
        `${listed(thin.map((row) => row.label))} miss ${listed(fields)}.`,
        "Fill the missing fields from your recipe plugin settings so every recipe has them.",
        { source: SOURCES.recipe, workType: "content", effort: "30-60 min" }
      )
    );
  }
  const fakes = recipeRows.filter((row) =>
    row.facts.recipes.some((recipe) => recipe.genericReviewers || recipe.sameReviewer || recipe.copiedReviews)
  );
  if (fakes.length)
    findings.push(
      finding(
        "warning",
        "Recipe reviews look made up",
        "Google removes review stars, and can take manual action, when reviews have placeholder names, the same author on every review or copied text.",
        `${listed(fakes.map((row) => row.label))} ${forCount(fakes.length, "has", "have")} reviews by names like "Admin" or "Anonymous", one author for every review, or repeated review text.`,
        "Only mark up real reader reviews with the reader's name. Remove made-up or copied reviews.",
        {
          source: "https://developers.google.com/search/docs/appearance/structured-data/review-snippet",
          confidence: "needs-review",
          workType: "content",
          effort: "15-30 min"
        }
      )
    );
  return findings;
}

/** @param {{ rows: VerticalRow[], now: number }} input */
function videoChecks({ rows, now }) {
  /** @type {VerticalFinding[]} */
  const findings = [];
  const facades = rows.filter((row) => row.facts.signals.facade && !row.facts.counts.videos);
  if (facades.length)
    findings.push(
      finding(
        "warning",
        "Click-to-load videos are invisible to Google",
        "These pages load the video player only after a click, so Google finds no video. Without VideoObject markup the video can't appear in video results or key moments.",
        `${listed(facades.map((row) => row.label))} use a click-to-load player with no VideoObject markup.`,
        "Keep the fast click-to-load player, and add VideoObject JSON-LD with name, thumbnailUrl, uploadDate, duration and embedUrl for the video.",
        { source: SOURCES.video }
      )
    );
  const videoRows = rows.filter((row) => row.facts.counts.videos > 0);
  if (!videoRows.length) return findings;
  const notMain = videoRows.filter((row) => row.words > WATCH_PAGE_WORDS && row.facts.articles.length);
  if (notMain.length)
    findings.push(
      finding(
        "notice",
        "Video isn't the main content of the page",
        'Google only shows video results for watch pages, where the video is the main thing on the page. In Search Console these show as "Video isn\'t on a watch page".',
        `${listed(notMain.map((row) => `${row.label} (${row.words} ${forCount(row.words, "word", "words")})`))} ${forCount(notMain.length, "is a long article", "are long articles")} with a video in ${forCount(notMain.length, "it", "them")}.`,
        "Give important videos their own page with the player above the fold and a short description, and link to it from the article.",
        { source: SOURCES.videoIndexing, confidence: "needs-review", workType: "content", effort: "1-3 hours" }
      )
    );
  const noMoments = videoRows.filter((row) =>
    row.facts.videos.some((video) => video.duration >= KEY_MOMENTS_SECONDS && !video.clips && !video.seekTo)
  );
  const badClips = videoRows.filter((row) => row.facts.videos.some((video) => video.badClips));
  if (noMoments.length || badClips.length)
    findings.push(
      finding(
        badClips.length ? "warning" : "notice",
        "Long videos have no key moments",
        "Google shows key moments (chapters) for longer videos when you mark them with Clip or SeekToAction. They bring clicks to the exact part of the video.",
        [
          noMoments.length &&
            `5 minutes or longer with no Clip or SeekToAction on ${listed(noMoments.map((row) => row.label))}`,
          badClips.length &&
            `Clip without url or with endOffset before startOffset on ${listed(badClips.map((row) => row.label))}`
        ]
          .filter(Boolean)
          .join("; ") + ".",
        'Add a SeekToAction with "target": "https://example.com/watch?t={seek_to_second_number}", or a Clip per chapter with name, startOffset, endOffset and url.',
        { source: SOURCES.video, effort: "30-60 min" }
      )
    );
  const blocked = videoRows.filter((row) => row.facts.signals.videoBlocked);
  if (blocked.length)
    findings.push(
      finding(
        "warning",
        "Video previews are blocked",
        "nosnippet or max-video-preview:0 stops Google from showing a video preview, so the page can't show as a video result.",
        `${listed(blocked.map((row) => row.label))}.`,
        "Remove nosnippet and max-video-preview:0 from the robots meta tag on video pages, or set max-video-preview:-1.",
        { source: SOURCES.videoIndexing, effort: "15-30 min" }
      )
    );
  const live = videoRows.filter((row) =>
    row.facts.videos.some(
      (video) =>
        video.live && (!video.liveStart || (Number.isFinite(dayOf(video.liveEnd)) && dayOf(video.liveEnd) < now - DAY))
    )
  );
  if (live.length)
    findings.push(
      finding(
        "warning",
        "Livestream markup is missing times or has ended",
        "The LIVE badge needs a BroadcastEvent with isLiveBroadcast, startDate and endDate. An ended stream still marked live can lose the badge on later streams.",
        `${listed(live.map((row) => row.label))}.`,
        "Give the BroadcastEvent a startDate and endDate, update it when the stream ends, and notify Google with the Indexing API (one click on the report).",
        {
          source: "https://developers.google.com/search/docs/appearance/structured-data/video#livestream-guidelines",
          effort: "15-30 min"
        }
      )
    );
  return findings;
}

/** @param {{ rows: VerticalRow[] }} input */
function lodgingChecks({ rows }) {
  /** @type {VerticalFinding[]} */
  const findings = [];
  const lodgingRows = rows.filter((row) => row.facts.lodging.length);
  const required = lodgingRows.filter((row) => row.facts.lodging.some((item) => item.required.length));
  const recommended = lodgingRows.filter((row) => row.facts.lodging.some((item) => item.recommended.length >= 3));
  if (required.length)
    findings.push(
      finding(
        "warning",
        "Vacation rental or hotel markup misses required fields",
        "Google needs these fields to show your property in vacation rental and hotel results. Listings without them are skipped.",
        `${listed(required.map((row) => `${row.label} (${row.facts.lodging.flatMap((item) => item.required).join(", ")})`))}.`,
        "Add the missing fields. VacationRental needs name, identifier, image, latitude and longitude, and containsPlace with occupancy.",
        { source: SOURCES.vacation }
      )
    );
  if (recommended.length)
    findings.push(
      finding(
        "notice",
        "Lodging markup is thin",
        "Check-in times, ratings, amenities, bedrooms and at least 8 photos help Google match your property to more searches and show richer listings.",
        `${listed(
          recommended.map(
            (row) =>
              `${row.label} (no ${row.facts.lodging
                .flatMap((item) => item.recommended)
                .slice(0, 5)
                .join(", ")})`
          )
        )}.`,
        "Fill the recommended fields from your booking system so every property page has them.",
        { source: SOURCES.vacation, workType: "content", effort: "30-60 min" }
      )
    );
  return findings;
}

/** @param {{ rows: VerticalRow[] }} input */
function restaurantChecks({ rows }) {
  /** @type {VerticalFinding[]} */
  const findings = [];
  const places = rows.flatMap((row) => (row.facts.restaurants || []).map((item) => ({ row, item })));
  if (!places.length) return findings;
  const menuPages = rows.filter((row) => (row.facts.menus || []).length);
  const noMenu = places.filter(({ item }) => !item.menu);
  if (noMenu.length && !menuPages.length)
    findings.push(
      finding(
        "warning",
        "Restaurant markup doesn't point to your menu",
        "Google shows a Menu link on your Business Profile and in local results when your restaurant markup names your menu. Without hasMenu, people and AI answers fall back to third-party menus that may be out of date.",
        `${listed(
          noMenu.map(
            ({ row, item }) =>
              `${row.label} (${item.type}${item.menuLink ? `, links to ${item.menuLink} but the markup doesn't` : ""})`
          )
        )}.`,
        "Add hasMenu to your Restaurant markup with the URL of your menu page, or embed a Menu with hasMenuSection and hasMenuItem.",
        { source: SOURCES.restaurant, effort: "15-30 min" }
      )
    );
  const pdf = places.filter(({ item }) => item.menuPdf);
  if (pdf.length)
    findings.push(
      finding(
        "notice",
        "Your menu is only a PDF",
        "A PDF menu is hard to read on phones, slow to load, and its dishes rarely show up in search or AI answers. An HTML menu page with Menu markup can rank for the dishes you serve.",
        `${listed(pdf.map(({ row, item }) => `${row.label} (${item.menuUrl})`))}.`,
        "Publish the menu as an HTML page with Menu, MenuSection and MenuItem markup, keep the PDF as a download, and point hasMenu at the HTML page.",
        { source: SOURCES.menu, workType: "content", effort: "1-2 hours" }
      )
    );
  const menus = rows.flatMap((row) => (row.facts.menus || []).map((menu) => ({ row, menu })));
  const broken = menus.filter(({ menu }) => !menu.items || menu.unnamed);
  if (broken.length)
    findings.push(
      finding(
        "warning",
        "Menu markup has no dishes or unnamed dishes",
        "A Menu with no MenuItem, or items without a name, gives search engines nothing to show for your dishes.",
        `${listed(
          broken.map(({ row, menu }) =>
            menu.items
              ? `${row.label} (${menu.unnamed} of ${menu.items} ${forCount(menu.items, "item", "items")} ${forCount(menu.unnamed, "has", "have")} no name)`
              : `${row.label} (no MenuItem)`
          )
        )}.`,
        "Group dishes in hasMenuSection and give every hasMenuItem a name, a description and offers with a price.",
        { source: SOURCES.menu }
      )
    );
  const unpriced = menus.filter(
    ({ menu }) => menu.items && menu.unpriced / Math.min(menu.items, MENU_ITEMS_CHECKED) > 0.5
  );
  if (unpriced.length)
    findings.push(
      finding(
        "notice",
        "Menu items have no prices",
        "Prices in your menu markup let search and AI answers say what a dish costs, which is one of the first things people ask.",
        `${listed(unpriced.map(({ row, menu }) => `${row.label} (${menu.unpriced} of ${Math.min(menu.items, MENU_ITEMS_CHECKED)} ${forCount(Math.min(menu.items, MENU_ITEMS_CHECKED), "item", "items")})`))}.`,
        "Add offers with price and priceCurrency to each MenuItem.",
        { source: SOURCES.menu, workType: "content", effort: "30-60 min" }
      )
    );
  const thin = places.filter(({ item }) => item.missing.length >= 3);
  if (thin.length)
    findings.push(
      finding(
        "notice",
        "Restaurant markup is thin",
        'Cuisine, reservations, price range and opening hours in your markup help Google and AI answers match you to searches like "Thai near me open now".',
        `${listed(thin.map(({ row, item }) => `${row.label} (no ${item.missing.slice(0, 4).join(", ")})`))}.`,
        "Add servesCuisine, acceptsReservations, priceRange and openingHoursSpecification to your Restaurant markup.",
        { source: SOURCES.restaurant, workType: "content", effort: "15-30 min" }
      )
    );
  return findings;
}

/** @param {{ rows: VerticalRow[], now: number }} input */
function ymylChecks({ rows, now }) {
  /** @type {VerticalFinding[]} */
  const findings = [];
  const medical = rows.filter(
    (row) =>
      row.facts.medical &&
      row.facts.articles.length + row.facts.pageReviewedBy.length > 0 &&
      (row.facts.healthContent || row.facts.articles.some((article) => HEALTH_TOPIC.test(article.headline || "")))
  );
  const noReviewer = medical.filter(
    (row) => !row.facts.pageReviewedBy.length && !row.facts.articles.some((article) => article.reviewedBy.length)
  );
  if (noReviewer.length)
    findings.push(
      finding(
        "warning",
        "Health pages have no medical reviewer",
        "Google holds health content to the highest trust bar. A named, qualified reviewer shown on the page and in reviewedBy is one of the clearest signs of expertise.",
        `${listed(noReviewer.map((row) => row.label))}.`,
        'Have a licensed clinician review each page, show "Medically reviewed by Name, MD" with the date, and add reviewedBy (a Person with name, url and hasCredential) and lastReviewed.',
        { source: SOURCES.eeat, workType: "content", effort: "Ongoing" }
      )
    );
  const reviewers = rows.flatMap((row) => {
    const people = [...row.facts.pageReviewedBy, ...row.facts.articles.flatMap((article) => article.reviewedBy)];
    const lower = row.body.toLowerCase();
    return people
      .filter((name) => name && !lower.includes(name.toLowerCase().split(",")[0].trim()))
      .map((name) => `${row.label} (${name})`);
  });
  const lastReviewed = rows
    .map((row) => ({
      row,
      date: dayOf(
        row.facts.pageLastReviewed || row.facts.articles.find((article) => article.lastReviewed)?.lastReviewed
      )
    }))
    .filter((item) => Number.isFinite(item.date) && now - item.date > REVIEW_MAX_DAYS * DAY);
  if (reviewers.length || lastReviewed.length)
    findings.push(
      finding(
        "notice",
        "Medical review isn't shown or is out of date",
        "The reviewer in your markup should match the name readers see, and health advice should be re-reviewed at least once a year.",
        [
          reviewers.length && `reviewedBy names that don't appear on the page: ${listed(reviewers)}`,
          lastReviewed.length &&
            `last reviewed over 12 months ago on ${listed(lastReviewed.map((item) => `${item.row.label} (${new Date(item.date).toISOString().slice(0, 10)})`))}`
        ]
          .filter(Boolean)
          .join("; ") + ".",
        "Show the reviewer's name and credentials near the byline, and re-review pages yearly, updating lastReviewed when you do.",
        { source: SOURCES.eeat, workType: "content", effort: "Ongoing" }
      )
    );
  const rates = rows.filter(
    (row) =>
      (row.facts.finance || /\b(loan|mortgage|savings|credit card|apr|apy)\b/i.test(row.body)) &&
      (row.facts.finance || row.facts.articles.length) &&
      RATE_WORDS.test(row.body) &&
      !AS_OF_DATE.test(row.body)
  );
  if (rates.length)
    findings.push(
      finding(
        "warning",
        'Rates are shown without an "as of" date',
        "Interest rates and APRs change often. Without a date readers and Google can't tell if the numbers are current, and regulators expect rates to be dated.",
        `${listed(rates.map((row) => row.label))} ${forCount(rates.length, "shows", "show")} rates with no "as of" date.`,
        'Add "Rates as of 5 December 2026" next to every rate table, and update it whenever the rates change.',
        { source: SOURCES.eeat, confidence: "needs-review", workType: "content", effort: "15-30 min" }
      )
    );
  const undisclosed = rows.filter((row) => row.facts.signals.affiliate > 0 && !AFFILIATE_DISCLOSURE.test(row.body));
  if (undisclosed.length)
    findings.push(
      finding(
        "warning",
        "Affiliate links without a disclosure",
        "The FTC and UK ASA require a clear disclosure near affiliate links, and Google's reviews guidance looks for it. Missing disclosures also hurt reader trust.",
        `${listed(undisclosed.map((row) => `${row.label} (${plural(row.facts.signals.affiliate, "affiliate link")})`))}.`,
        'Add a short disclosure before the first affiliate link, such as "We earn a commission if you buy through links on this page", and mark the links rel="sponsored".',
        { source: SOURCES.ftc, workType: "content", effort: "15-30 min" }
      )
    );
  const legal = rows.filter(
    (row) => row.facts.legal && /^en(?:-us)?$/i.test(row.lang || "en") && !ATTORNEY_ADVERTISING.test(row.body)
  );
  if (legal.length)
    findings.push(
      finding(
        "notice",
        "Law firm pages have no attorney advertising notice",
        'Many US state bars require "Attorney Advertising" and a past-results disclaimer on law firm marketing pages.',
        `${listed(legal.map((row) => row.label))}.`,
        'Add "Attorney Advertising. Prior results do not guarantee a similar outcome." to the footer of marketing pages, as your state bar requires.',
        { source: SOURCES.aba, confidence: "needs-review", workType: "content", effort: "15-30 min" }
      )
    );
  const medicalSite = rows.some((row) => row.facts.medical);
  const tracked = medicalSite
    ? rows.filter(
        (row) =>
          APPOINTMENT_PATH.test(new URL(String(row.url), "https://x.invalid").pathname) &&
          row.facts.signals.pixels.length
      )
    : [];
  if (tracked.length)
    findings.push(
      finding(
        "warning",
        "Ad pixels run on health appointment pages",
        "US health regulators warn that ad pixels on booking and patient pages can send health information to ad networks, which has led to fines and lawsuits.",
        `${listed(tracked.map((row) => `${row.label} (${row.facts.signals.pixels.join(", ")})`))}.`,
        "Remove ad pixels from appointment, intake and patient pages, or send only consented, server-side events without health details.",
        { source: SOURCES.hhs, confidence: "needs-review", workType: "technical", effort: "1-3 hours" }
      )
    );
  return findings;
}

/** @param {{ rows: VerticalRow[], imageProbes: (ImageProbe | null)[] | null }} input */
function imageChecks({ rows, imageProbes }) {
  /** @type {VerticalFinding[]} */
  const findings = [];
  const images = rows.flatMap((row) => row.facts.images.map((image) => ({ ...image, label: row.label })));
  const incomplete = images.filter(
    (image) =>
      (image.license || image.acquire) &&
      (!image.license || !image.acquire || !image.creator || !image.credit || !image.copyright)
  );
  if (incomplete.length)
    findings.push(
      finding(
        "notice",
        "Licensable image markup is incomplete",
        "Google Images shows a Licensable badge and a link to buy a licence when an image has license and acquireLicensePage. Creator, credit and copyright tell people who to credit.",
        `${listed([...new Set(incomplete.map((image) => image.label))])} ${forCount(new Set(incomplete.map((image) => image.label)).size, "has", "have")} images missing ${[...new Set(incomplete.flatMap((image) => [!image.license && "license", !image.acquire && "acquireLicensePage", !image.creator && "creator", !image.credit && "creditText", !image.copyright && "copyrightNotice"].filter(Boolean)))].join(", ")}.`,
        "Give each ImageObject contentUrl, license, acquireLicensePage, creator, creditText and copyrightNotice, and keep the same details in the file's IPTC metadata.",
        { source: SOURCES.imageRights, effort: "30-60 min" }
      )
    );
  const probes = /** @type {ReadImageProbe[]} */ ((imageProbes || []).filter(isVerticalImageProbe));
  const stripped = probes.filter((probe) => probe.kind === "licensed" && !probe.meta.rights);
  if (stripped.length)
    findings.push(
      finding(
        "warning",
        "Image rights metadata is stripped from the files",
        "Google reads creator, credit and copyright from the image file as well as the page. Image CDNs and optimisers often strip IPTC and XMP, so the Licensable badge and credit are lost.",
        `${listed(stripped.map((probe) => pathOf(probe.url)))} ${stripped.length === 1 ? "has" : "have"} license markup on the page but no IPTC or XMP rights in the file.`,
        'Turn on "keep metadata" (or "preserve copyright") in your image CDN or optimiser, or re-export the images with IPTC Creator, Credit Line, Copyright Notice and Web Statement of Rights.',
        { source: SOURCES.iptc, workType: "technical", effort: "30-60 min" }
      )
    );
  const aiNoLabel = probes.filter((probe) => probe.meta.ai && !probe.meta.c2pa);
  const schemaAi = images.filter((image) => image.aiSource);
  if (aiNoLabel.length && !schemaAi.length)
    findings.push(
      finding(
        "notice",
        "AI-generated images carry no Content Credentials",
        "These files say they were made with AI (IPTC digitalSourceType) but have no C2PA Content Credentials. Google's About this image and many platforms read C2PA to show how an image was made.",
        `${listed(aiNoLabel.map((probe) => `${pathOf(probe.url)} (${probe.meta.ai})`))}.`,
        "Export AI images with Content Credentials switched on in your image tool, keep the metadata through your CDN, and add digitalSourceType to the ImageObject markup.",
        { source: SOURCES.imageAi, confidence: "needs-review", workType: "content", effort: "15-30 min" }
      )
    );
  return findings;
}

/** @param {{ rows: VerticalRow[], kinds: VerticalKinds }} input */
function forumChecks({ rows, kinds }) {
  if (!kinds.forum) return [];
  const posts = rows.flatMap((row) => (row.facts.forum || []).map((item) => ({ row, item })));
  /** @param {(item: ForumFacts) => boolean} pick @param {string} label */
  const gap = (pick, label) => {
    const hits = posts.filter(({ item }) => pick(item));
    return hits.length ? `${label} on ${listed([...new Set(hits.map(({ row }) => row.label))])}` : "";
  };
  const gaps = [
    gap((item) => !item.author, "no author"),
    gap((item) => !item.created, "no dateCreated or datePublished"),
    gap((item) => !item.modified, "no dateModified"),
    gap((item) => !item.answerCount, "no answerCount on the question"),
    gap((item) => !item.votes, "no upvoteCount or interactionStatistic")
  ].filter(Boolean);
  const pages = new Set(posts.map(({ row }) => row.label)).size;
  if (gaps.length)
    return [
      finding(
        "notice",
        "Forum markup isn't ready for Google's UGC Fresh Data program",
        "Since 11 December 2026 Google lets forums and Q&A sites apply to its UGC Fresh Data program, which sends new posts and their engagement counts straight to Search. Google matches each post to its markup: a named author, when it was written and last changed, and its answers and votes. Posts without them are harder to show fresh.",
        `${gaps.join("; ")}.`,
        "On every thread or question page, give the DiscussionForumPosting or QAPage markup a unique author, dateCreated (or datePublished) and dateModified, and upvoteCount or an interactionStatistic with the like or comment count. A QAPage question also needs answerCount.",
        { source: SOURCES.ugcFreshData, effort: "1-3 hours" }
      )
    ];
  return [
    finding(
      "notice",
      "Your forum can apply to Google's UGC Fresh Data program",
      "Google now takes forum and Q&A posts, with their dates and vote counts, straight from approved sites, so new threads can show in Search sooner. Your markup already has what the program reads.",
      `${plural(pages, "page")} with complete forum or Q&A markup, such as ${listed(posts.map(({ row }) => row.label))}.`,
      "If your forum has a large, active community, apply through Google's UGC Fresh Data Program interest form linked from Search Central. Google answers in about 6 to 8 weeks, and applying commits you to nothing.",
      { source: SOURCES.ugcFreshData, effort: "15 min", workType: "content" }
    )
  ];
}

/** @param {{ pages?: AuditPage[], inventoryUrls?: InventoryUrl[], sitemaps?: NewsSitemap[], previousPages?: VerticalPageMemory[] | null, imageProbes?: (ImageProbe | null)[] | null, hostname?: string, now?: number }} [input] */
export function verticalFindings({
  pages = [],
  inventoryUrls = [],
  sitemaps = [],
  previousPages = [],
  imageProbes = [],
  hostname = "",
  now = Date.now()
} = {}) {
  const rows = verticalPages(pages);
  const newsEntries = inventoryUrls.filter((item) => item.news).length;
  if (!rows.length && !newsEntries) return [];
  const kinds = siteVerticals(pages, { newsEntries });
  const home = pages[0];
  return [
    ...newsChecks({ rows, inventoryUrls, sitemaps, home, now, kinds }),
    ...paywallChecks({ rows }),
    ...preferredSourceChecks({ rows, kinds, hostname }),
    ...freshnessChecks({ rows, previousPages, now }),
    ...jobChecks({ rows, now }),
    ...eventChecks({ rows, now }),
    ...recipeChecks({ rows }),
    ...videoChecks({ rows, now }),
    ...lodgingChecks({ rows }),
    ...restaurantChecks({ rows }),
    ...ymylChecks({ rows, now }),
    ...imageChecks({ rows, imageProbes }),
    ...forumChecks({ rows, kinds })
  ];
}

/** @param {AuditPage[]} [pages] @param {number} [now] */
export function indexingCandidates(pages = [], now = Date.now()) {
  /** @type {{ url: string | undefined, kind: "job" | "livestream", expired: boolean }[]} */
  const updated = [];
  for (const page of pages) {
    const facts = page.verticalFacts;
    if (!facts || page.isHtml === false) continue;
    const url = page.finalUrl || page.url;
    const ok = !page.status || (page.status >= 200 && page.status < 300);
    if (!ok) continue;
    if (facts.counts.jobs === 1)
      updated.push({ url, kind: "job", expired: facts.jobs.some((job) => dayOf(job.validThrough) < now) });
    else if (facts.videos.some((video) => video.live)) updated.push({ url, kind: "livestream", expired: false });
  }
  return updated.slice(0, INDEXING_DAILY_LIMIT);
}

/** @param {SurfaceRow[] | undefined} rows @param {SurfaceRow[]} previous @param {(row: SurfaceRow) => string} label */
function shareRows(rows = [], previous = [], label) {
  const before = new Map(previous.map((row) => [label(row), row]));
  /** @type {Map<string, { key: string, clicks: number, impressions: number, previousClicks: number }>} */
  const groups = new Map();
  for (const row of rows) {
    const key = label(row);
    if (!key) continue;
    const group = groups.get(key) || { key, clicks: 0, impressions: 0, previousClicks: 0 };
    group.clicks += Number(row.clicks || 0);
    group.impressions += Number(row.impressions || 0);
    groups.set(key, group);
  }
  for (const row of previous) {
    const group = groups.get(label(row));
    if (group && before.has(label(row))) group.previousClicks += Number(row.clicks || 0);
  }
  return [...groups.values()].sort((left, right) => right.clicks - left.clicks || right.impressions - left.impressions);
}

/** @param {DiscoverNewsFeed | null} [feed] Discover and Google News rows from Search Console @param {AuditPage[]} [pages] */
export function summarizeDiscoverNews(feed = null, pages = []) {
  if (!feed) return null;
  /** @type {Map<string, string>} */
  const authorOf = new Map();
  for (const page of pages) {
    const author = page.verticalFacts?.articles?.find((article) => article.authors.length)?.authors[0];
    if (author) authorOf.set(urlKey(page.finalUrl || page.url), author);
  }
  /** @param {SurfaceRow} row */
  const section = (row) => {
    try {
      return `/${new URL(row.keys?.[0] || "").pathname.split("/").filter(Boolean)[0] || ""}`;
    } catch {
      return "";
    }
  };
  /** @param {SurfaceRow} row */
  const author = (row) => authorOf.get(urlKey(row.keys?.[0] || "")) || "";
  /** @param {SurfaceRow[]} [rows] */
  const total = (rows = []) =>
    rows.reduce(
      (sum, row) => ({
        clicks: sum.clicks + Number(row.clicks || 0),
        impressions: sum.impressions + Number(row.impressions || 0)
      }),
      /** @type {{ clicks: number, impressions: number }} */ ({ clicks: 0, impressions: 0 })
    );
  /** @param {SurfaceData | null | undefined} data */
  const surface = (data) => {
    if (!data || !(data.current || []).length) return null;
    const now = total(data.current);
    const before = total(data.previous || []);
    return {
      clicks: now.clicks,
      impressions: now.impressions,
      previousClicks: before.clicks,
      change: before.clicks ? Math.round(((now.clicks - before.clicks) / before.clicks) * 100) : null,
      pages: shareRows(data.current, data.previous || [], (row) => pathOf(row.keys?.[0] || "")).slice(0, 10),
      sections: shareRows(data.current, data.previous || [], section).slice(0, 8),
      authors: shareRows(data.current, data.previous || [], author).slice(0, 8)
    };
  };
  const discover = surface(feed.discover);
  const googleNews = surface(feed.googleNews);
  if (!discover && !googleNews) return null;
  return { discover, googleNews, range: feed.range || null };
}

/** @param {DiscoverNewsSummary | null} summary */
export function discoverNewsFindings(summary) {
  if (!summary) return [];
  const drops = /** @type {[string, SurfaceSummary][]} */ (
    /** @type {[string, SurfaceSummary | null][]} */ ([
      ["Discover", summary.discover],
      ["Google News", summary.googleNews]
    ]).filter(
      ([, surface]) => surface && surface.previousClicks >= 100 && surface.change !== null && surface.change <= -40
    )
  );
  if (!drops.length) return [];
  return [
    finding(
      "warning",
      `${drops.map(([name]) => name).join(" and ")} traffic fell sharply`,
      "Discover and Google News traffic swings with core updates, image quality, clickbait titles and site reputation. A drop this size usually has a cause you can fix.",
      `${drops.map(([name, surface]) => `${name} clicks ${surface.previousClicks.toLocaleString("en-US")} → ${surface.clicks.toLocaleString("en-US")} (${surface.change}%)`).join("; ")} against the previous 28 days.`,
      "Open the sections and authors that dropped most in the Discover and News panel, check their titles for clickbait, give every story a 1200 px wide image with max-image-preview:large, and check for a core update on the dates it fell.",
      { source: SOURCES.discover, confidence: "needs-review", workType: "content", effort: "1-3 hours" }
    )
  ];
}

/** @type {Record<string, string>} */
const VERTICAL_LABELS = {
  news: "News publisher",
  jobs: "Jobs",
  events: "Events",
  recipes: "Recipes",
  video: "Video",
  lodging: "Lodging",
  restaurants: "Restaurants",
  ymyl: "Health, money and legal",
  images: "Image rights"
};
/** @type {Record<string, RegExp>} */
const VERTICAL_TITLES = {
  news: /News sitemap|News article|new articles|Google News|RSS|Paywall|paywall|Gated|Add to favorites|Updated date|Article dates|Discover/,
  jobs: /[Jj]ob|directApply|Remote jobs/,
  events: /[Ee]vent/,
  recipes: /[Rr]ecipe/,
  video: /[Vv]ideo|[Ll]ivestream|key moments/,
  lodging: /[Ll]odging|[Vv]acation/,
  restaurants: /[Rr]estaurant|[Mm]enu/,
  ymyl: /[Hh]ealth|[Mm]edical|[Rr]ates|[Aa]ffiliate|[Ll]aw firm/,
  images: /[Ii]mage/
};

/** @param {{ pages?: AuditPage[], findings?: AuditFinding[], url?: string, origin?: string }} [report] @param {{ discoverNews?: DiscoverNewsFeed | null, newsEntries?: number, imageProbes?: (ImageProbe | null)[] | null, now?: number }} [options] */
export function buildVerticalAudit(
  report = {},
  { discoverNews = null, newsEntries = 0, imageProbes = [], now = Date.now() } = {}
) {
  const pages = report.pages || [];
  const kinds = siteVerticals(pages, { newsEntries });
  if (kinds.publisher) kinds.news = true;
  const sampled = /** @type {ReadImageProbe[]} */ ((imageProbes || []).filter(isVerticalImageProbe));
  if (sampled.some((probe) => probe.meta.rights || probe.meta.ai || probe.meta.c2pa)) kinds.images = true;
  const findings = (report.findings || []).filter((item) => item.category === "verticals");
  const verticals = Object.keys(VERTICAL_LABELS)
    .filter((key) => /** @type {Record<string, boolean>} */ (kinds)[key])
    .map((key) => {
      const open = findings.filter((item) => VERTICAL_TITLES[key].test(String(item.title)));
      const count = pages.filter((page) => {
        const facts = page.verticalFacts;
        if (!facts) return false;
        if (key === "news") return facts.articles.length > 0;
        if (key === "jobs") return facts.counts.jobs > 0;
        if (key === "events") return facts.counts.events > 0;
        if (key === "recipes") return facts.counts.recipes > 0;
        if (key === "video") return facts.counts.videos > 0 || facts.signals.facade;
        if (key === "lodging") return facts.lodging.length > 0;
        if (key === "restaurants") return (facts.restaurants || []).length + (facts.menus || []).length > 0;
        if (key === "ymyl") return facts.medical || facts.finance || facts.legal;
        return facts.images.length > 0;
      }).length;
      return {
        id: key,
        label: VERTICAL_LABELS[key],
        pages: count,
        open: open.length,
        worst:
          open.find((item) => item.severity === "critical")?.severity ||
          open.find((item) => item.severity === "warning")?.severity ||
          (open.length ? "notice" : ""),
        issues: open.slice(0, 6).map((item) => item.title)
      };
    });
  const summary = summarizeDiscoverNews(discoverNews, pages);
  const candidates = indexingCandidates(pages, now);
  const hostname = (() => {
    try {
      return new URL(/** @type {string} */ (report.url || report.origin)).hostname;
    } catch {
      return "";
    }
  })();
  if (!verticals.length && !summary) return { status: /** @type {const} */ ("not_applicable") };
  return {
    status: /** @type {const} */ ("ready"),
    verticals,
    discoverNews: summary,
    indexing: candidates.length
      ? {
          jobs: candidates.filter((item) => item.kind === "job").length,
          livestreams: candidates.filter((item) => item.kind === "livestream").length,
          expired: candidates.filter((item) => item.expired).length,
          total: candidates.length
        }
      : null,
    images: sampled.length
      ? {
          sampled: sampled.length,
          rights: sampled.filter((probe) => probe.meta.rights).length,
          ai: sampled.filter((probe) => probe.meta.ai).length,
          c2pa: sampled.filter((probe) => probe.meta.c2pa).length
        }
      : null,
    preferredSource:
      kinds.newsSite && hostname
        ? { url: preferredSourceUrl(hostname), snippet: preferredSourceSnippet(hostname) }
        : null
  };
}

/** @typedef {Extract<ReturnType<typeof buildVerticalAudit>, { status: "ready" }>} VerticalAudit */

/** @param {{ verticalAudit?: VerticalAudit | null }} [report] */
export function verticalFixFiles(report = {}) {
  const audit = report.verticalAudit;
  if (audit?.status !== "ready" || !audit.preferredSource) return [];
  return [
    {
      path: "preferred-source-button.html",
      content: `<!-- Add this near the byline or at the end of each article. -->\n${audit.preferredSource.snippet}\n`
    }
  ];
}

export const VERTICAL_FILE_DESCRIPTIONS = {
  "preferred-source-button.html": 'A ready "Add us to your favorites on Google" button for your article template.'
};
