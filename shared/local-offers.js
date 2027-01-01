/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {import("./audit/types").StaticPageFacts} StaticPageFacts */
/** @typedef {import("./audit/types").RenderedPageFacts} RenderedPageFacts */
/** @typedef {import("./audit/types").GoogleLocation} GoogleLocation */
/** @typedef {{ status?: string, business?: { listedName?: string, category?: string } | null, rivals?: ReturnType<typeof import("./local-rank-grid.js").rivalProfiles> | null }} OfferGrid */
/** @typedef {{ href?: string, text?: string, rawHref?: string, position?: string, nav?: boolean }} OfferLink */

import { forCount } from "./for-count.js";

const MAX_EXAMPLES = 5;
const SERVICE_PATH =
  /\/(?:services?|our-services|practice-areas?|areas-of-practice|treatments?|what-we-do|solutions|specialt(?:y|ies)|procedures?)\/[^/]+/i;
const SERVICE_SKIP =
  /\/(?:blog|news|articles?|tag|category|author|careers?|jobs|about|contact|privacy|terms|cart|checkout|account|login)(?:\/|$)/i;
const CALL_ONLY =
  /\b(?:free\s+(?:consultation|consult|case\s+review|case\s+evaluation|estimate|quote|assessment)|consultation|call(?:\s+(?:us|now|today))?|contact(?:\s+us)?|get\s+in\s+touch|book\s+(?:a\s+)?(?:call|consultation|appointment)|schedule\s+(?:a\s+)?(?:call|consultation|appointment)|request\s+(?:a\s+)?(?:call|callback|consultation|quote|estimate)|get\s+(?:a\s+)?(?:free\s+)?(?:quote|estimate)|enquire|inquire|phone)\b/i;
const LEAD_MAGNET =
  /\b(?:calculators?|checklists?|quiz(?:zes)?|assessment\s+tool|self[-\s]assessment|cost\s+estimator|price\s+estimator|estimator|eligibility\s+check(?:er)?|savings\s+tool|configurator|interactive\s+tool|free\s+guide|download\s+(?:the|our|a)\s+guide|worksheet|template)\b/i;

const FILLER = new Set([
  "service",
  "services",
  "company",
  "contractor",
  "contractors",
  "shop",
  "store",
  "agency",
  "provider",
  "specialist",
  "firm",
  "office",
  "center",
  "centre",
  "clinic",
  "business",
  "supplier",
  "consultant",
  "professional",
  "and",
  "of",
  "the",
  "for",
  "in",
  "a"
]);

export const GENERIC_CATEGORIES = new Set(
  [
    "law firm",
    "lawyer",
    "attorney",
    "legal services",
    "doctor",
    "medical clinic",
    "medical center",
    "physician",
    "health",
    "contractor",
    "general contractor",
    "construction company",
    "home improvement store",
    "consultant",
    "business management consultant",
    "service establishment",
    "corporate office",
    "store",
    "shop",
    "restaurant",
    "cafe",
    "marketing agency",
    "insurance agency",
    "real estate agency",
    "cleaning service",
    "repair service",
    "auto repair shop",
    "beauty salon",
    "dentist",
    "therapist",
    "accountant",
    "financial planner",
    "school",
    "retail"
  ].map((name) => name.toLowerCase())
);

/** @param {unknown} value */
const lower = (value) => String(value || "").toLowerCase();
/** @param {string} word */
const stem = (word) => word.replace(/(?:ies)$/, "y").replace(/(?:ing|ers|er|s)$/, "");

/** @param {unknown} text */
function keyWords(text) {
  return lower(text)
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((word) => word.length > 2 && !FILLER.has(word))
    .map(stem)
    .filter((word) => word.length > 2);
}

/** @param {unknown} category */
const categoryName = (category) => {
  const named =
    /** @type {{ displayName?: unknown, name?: unknown } | null | undefined} property reads on a string give undefined */ (
      category
    );
  return String(named?.displayName || named?.name || category || "").trim();
};

/** @param {AuditPage | null | undefined} page */
function pageFacts(page) {
  /** @type {StaticPageFacts | RenderedPageFacts} */
  const facts = page?.rendered?.title ? page.rendered : page?.static || {};
  return {
    url: String(page?.finalUrl || page?.url || ""),
    title: String(facts.title || page?.static?.title || ""),
    h1: [...(facts.h1s || page?.static?.h1s || [])].join(" "),
    text: String(page?.rendered?.bodyText || page?.static?.bodyText || ""),
    links: /** @type {OfferLink[]} */ (page?.rendered?.links?.length ? page.rendered.links : page?.static?.links || []),
    ctas: page?.rendered?.firstScreen?.ctas || []
  };
}

/** @param {string | undefined} url */
function pathOf(url) {
  try {
    return decodeURIComponent(new URL(String(url)).pathname);
  } catch {
    return "";
  }
}

/** @param {AuditPage | null | undefined} page a crawled page
 * @returns {boolean} true when the URL sits under a services-style folder */
export function isServicePage(page) {
  const path = pathOf(page?.finalUrl || page?.url);
  return SERVICE_PATH.test(path) && !SERVICE_SKIP.test(path);
}

/** @param {AuditPage} page */
function pageWords(page) {
  const facts = pageFacts(page);
  return new Set(keyWords(`${pathOf(facts.url).replace(/[/_-]+/g, " ")} ${facts.title} ${facts.h1}`));
}

/** @param {Set<string>} words @param {string[]} needed */
const covers = (words, needed) =>
  needed.length > 0 &&
  needed.every((word) => [...words].some((have) => have === word || (word.length >= 4 && have.startsWith(word))));

/** @param {AuditPage} page */
const serviceTopic = (page) => {
  const facts = pageFacts(page);
  const base = facts.h1 || facts.title || pathOf(facts.url).split("/").filter(Boolean).at(-1)?.replace(/[-_]+/g, " ");
  return String(base || "")
    .split(/\s[|–—-]\s/)[0]
    .trim()
    .slice(0, 80);
};

/** @param {string[]} items */
function exampleList(items) {
  const shown = items.slice(0, MAX_EXAMPLES);
  return items.length > MAX_EXAMPLES ? `${shown.join("; ")} and ${items.length - MAX_EXAMPLES} more` : shown.join("; ");
}

/** @param {{ listing?: GoogleLocation | null, grid?: OfferGrid | null, pages?: AuditPage[] }} input the Business Profile, the map grid with its rivals, and crawled pages
 * @description Findings for a generic primary category and for categories and service pages that don't match. */
export function categoryFindings({ listing = null, grid = null, pages = [] } = {}) {
  const findings = [];
  const name = listing?.title || grid?.business?.listedName || "Your listing";
  const primary = categoryName(listing?.categories?.primaryCategory) || String(grid?.business?.category || "");
  const rivals = grid?.status === "ready" ? (grid.rivals || []).slice(0, 5) : [];
  if (primary && GENERIC_CATEGORIES.has(lower(primary)) && rivals.length) {
    const specific = rivals.filter(
      (rival) =>
        rival.category && lower(rival.category) !== lower(primary) && !GENERIC_CATEGORIES.has(lower(rival.category))
    );
    /** @type {Map<string, number>} */
    const counts = new Map();
    for (const rival of specific) counts.set(rival.category, (counts.get(rival.category) || 0) + 1);
    const [suggestion, used] = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] || [];
    if (suggestion && specific.length >= Math.min(2, rivals.length)) {
      findings.push({
        type: "issue",
        severity: "warning",
        title: `Your primary Google category "${primary}" is broader than your top local rivals use`,
        why: "The primary category is one of the strongest signals for which searches your listing shows up in. A broad one like this competes for everything and matches nothing closely, while rivals with a specific category win the searches for that service.",
        evidence: `${name} uses "${primary}". In your local pack, ${specific
          .slice(0, 3)
          .map((rival) => `${rival.name} uses "${rival.category}"`)
          .join(
            ", "
          )}${specific.length > 3 ? ` and ${specific.length - 3} more ${forCount(specific.length - 3, "uses", "use")} specific categories` : ""}.`,
        fix: `If it describes your main service, switch your primary category to "${suggestion}" (used by ${used} of your top ${rivals.length} ${forCount(rivals.length, "rival", "rivals")}) and keep "${primary}" as an additional category. Pick the category for what most customers hire you for, not every service.`,
        acceptance: "Your primary category names your main service as specifically as your top rivals' do.",
        source: "https://support.google.com/business/answer/7249669",
        workType: "listing",
        effort: "5 min"
      });
    }
  }
  const additional = (listing?.categories?.additionalCategories || []).map(categoryName).filter(Boolean);
  const services = pages.filter(isServicePage);
  if (!additional.length && !services.length) return findings;
  const crawled = pages.map((page) => ({ page, words: pageWords(page) }));
  const unmatched = additional.filter((category) => {
    const needed = keyWords(category);
    return needed.length && !crawled.some((row) => covers(row.words, needed));
  });
  if (unmatched.length) {
    findings.push({
      type: "issue",
      severity: "notice",
      title: `${unmatched.length === 1 ? "A category" : `${unmatched.length} categories`} on your Google profile ${unmatched.length === 1 ? "has" : "have"} no matching page on your site`,
      why: "Google checks that a category is backed up by your website. A page for each service you list as a category helps the listing rank for it and gives searchers somewhere to land.",
      evidence: `${name} lists ${unmatched.map((category) => `"${category}"`).join(", ")}, but no page checked has it in its address, title or main heading.`,
      fix: `Add a service page for each: ${unmatched
        .slice(0, MAX_EXAMPLES)
        .map((category) => `"${category}"`)
        .join(
          ", "
        )}. Say what the service is, who it's for, the area you cover and the price range, and link it from your services menu. Remove any category you don't really offer.`,
      acceptance: "Every additional category has its own page on your site.",
      source: "https://support.google.com/business/answer/7249669",
      workType: "content",
      effort: "1-2 hours per page"
    });
  }
  const categoryWords = [primary, ...additional].filter(Boolean).map(keyWords);
  if (categoryWords.length && services.length) {
    const uncovered = services.filter((page) => {
      const words = pageWords(page);
      return !categoryWords.some((needed) => needed.length && covers(words, needed));
    });
    if (uncovered.length) {
      findings.push({
        type: "issue",
        severity: "notice",
        title: `${uncovered.length === 1 ? "A service page has" : `${uncovered.length} service pages have`} no matching category on your Google profile`,
        why: "Your profile can carry up to nine additional categories. A service you have a page for but no category for is a search your listing can't show up in.",
        evidence: `${exampleList(uncovered.map((page) => `${serviceTopic(page)} (${pageFacts(page).url})`))}. Your profile's categories: ${[primary, ...additional].filter(Boolean).join(", ") || "none read"}.`,
        fix: "In Business Profile, open Edit profile, Business category, and search Google's list for each service. Add the closest category that you really offer, up to nine in total. If Google has no category for it, list it under Services instead.",
        acceptance: "Every main service page has a matching category or a listed service on your profile.",
        source: "https://support.google.com/business/answer/7249669",
        workType: "listing",
        effort: "10 min"
      });
    }
  }
  return findings;
}

/** @param {string | undefined} value @param {string} host */
function sameHost(value, host) {
  if (!host) return true;
  try {
    return new URL(String(value)).hostname.replace(/^www\./, "") === host.replace(/^www\./, "");
  } catch {
    return false;
  }
}

/** @param {AuditPage} page a crawled page
 * @returns {{ ctas: string[], callOnly: boolean, magnet: boolean }} what the page asks visitors to do */
export function pageOffer(page) {
  const facts = pageFacts(page);
  const host = (() => {
    try {
      return new URL(facts.url).hostname;
    } catch {
      return "";
    }
  })();
  const linkCtas = facts.links
    .filter((link) => link.position !== "nav" && link.position !== "footer" && !link.nav)
    .filter((link) => /^tel:/i.test(link.rawHref || link.href || "") || CALL_ONLY.test(link.text || ""))
    .map((link) => String(link.text || "").trim() || "Phone link");
  const ctas = [...new Set([...facts.ctas, ...linkCtas].map((text) => String(text).slice(0, 60)).filter(Boolean))];
  const magnetLink = facts.links.some(
    (link) =>
      sameHost(link.href, host) &&
      (LEAD_MAGNET.test(link.text || "") || LEAD_MAGNET.test(pathOf(link.href).replace(/[-_/]+/g, " ")))
  );
  const magnet = magnetLink || facts.ctas.some((text) => LEAD_MAGNET.test(text)) || LEAD_MAGNET.test(facts.text);
  return {
    ctas,
    callOnly: ctas.length > 0 && ctas.every((text) => CALL_ONLY.test(text) || text === "Phone link"),
    magnet
  };
}

/** @param {AuditPage[]} pages crawled pages
 * @description A finding when service pages offer nothing but a consultation or a call. */
export function offerFindings(pages = []) {
  const weak = pages
    .filter(isServicePage)
    .map((page) => ({ page, offer: pageOffer(page) }))
    .filter((row) => row.offer.callOnly && !row.offer.magnet);
  if (!weak.length) return [];
  return [
    {
      type: "issue",
      severity: "notice",
      title: `${weak.length === 1 ? "A service page asks" : `${weak.length} service pages ask`} only for a call or a free consultation`,
      why: "Most visitors to a service page are still comparing and aren't ready to talk to anyone. A page whose only offer is a call loses them. A quick tool they can use now (a cost calculator, a checklist or a short quiz) gets the ones who aren't ready yet, and gives them a reason to leave an email.",
      evidence: exampleList(
        weak.map((row) => `${pageFacts(row.page).url}: "${row.offer.ctas.slice(0, 2).join('", "')}"`)
      ),
      fix: 'Add one low-effort offer to each page next to the call button: a cost or savings calculator, a "what to check before you hire" checklist, or a 3-question quiz that recommends the right service. Keep the call and consultation buttons for people who are ready.',
      acceptance: "Each service page offers something visitors can use without calling, as well as the consultation.",
      source: "https://www.nngroup.com/articles/call-to-action-buttons/",
      workType: "content",
      effort: "2-4 hours",
      pageUrl: pageFacts(weak[0].page).url
    }
  ];
}

const MAX_SERVICES = 8;
/** @param {string} value */
const escapeRegExp = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const MAX_CITIES = 6;
const PRICE_RANGE =
  /(?:[$£€₹]\s?\d[\d,.]*\s?(?:k\b)?\s?(?:-|–|—|to)\s?[$£€₹]?\s?\d[\d,.]*|\b(?:from|starting at|starts at|between)\s+[$£€₹]\s?\d|\d[\d,.]*\s?(?:-|–|to)\s?\d[\d,.]*\s?(?:dollars|pounds|euros|usd|gbp|eur)\b)/i;
const TIME_RANGE =
  /\b\d+\s?(?:-|–|to)\s?\d+\s?(?:hours?|hrs?|days?|weeks?|months?|minutes?|mins?)\b|\b(?:same|next)[-\s]day\b|\bwithin\s+\d+\s?(?:hours?|days?|weeks?)\b/i;
const REVIEW_WORDS =
  /\b(?:review|testimonial|rated|stars?|customer said|client said|what (?:our )?(?:customers|clients) say)\b/i;

/** @param {GoogleLocation | null} listing a Business Profile location
 * @param {GoogleLocation[]} locations every location on the account
 * @param {string} host the audited host
 * @returns {string[]} the towns the business serves: its own locality, service areas and other locations on this site */
export function servedCities(listing, locations = [], host = "") {
  const names = [
    listing?.storefrontAddress?.locality,
    ...(listing?.serviceArea?.places?.placeInfos || []).map((place) => String(place?.placeName || "").split(",")[0]),
    ...(locations || [])
      .filter((location) => sameHost(location?.websiteUri || "", host) || !host)
      .map((location) => location?.storefrontAddress?.locality)
  ];
  /** @type {Map<string, string>} */
  const seen = new Map();
  for (const name of names) {
    const clean = String(name || "").trim();
    if (clean.length > 2 && !seen.has(clean.toLowerCase())) seen.set(clean.toLowerCase(), clean);
  }
  return [...seen.values()].slice(0, MAX_CITIES);
}

/** @param {GoogleLocation | null} listing a Business Profile location
 * @param {AuditPage[]} pages crawled pages
 * @param {string[]} [cities] towns to strip from page names
 * @returns {string[]} the services the business sells: its service pages, then its categories and listed services */
export function servedServices(listing, pages = [], cities = []) {
  /** @param {unknown} name */
  const withoutTowns = (name) =>
    cities
      .reduce(
        (text, city) =>
          text.replace(new RegExp(`\\s*(?:\\b(?:in|near|around)\\s+)?\\b${escapeRegExp(city)}\\b`, "gi"), ""),
        String(name || "")
      )
      .replace(/\s{2,}/g, " ")
      .trim();
  const fromPages = pages.filter(isServicePage).map(serviceTopic).map(withoutTowns);
  const fromListing = [
    categoryName(listing?.categories?.primaryCategory),
    ...(listing?.categories?.additionalCategories || []).map(categoryName),
    ...(listing?.serviceItems || []).map((item) => item?.freeFormServiceItem?.label?.displayName || "")
  ];
  /** @type {Map<string, string>} */
  const seen = new Map();
  for (const name of [...fromPages, ...fromListing]) {
    const words = keyWords(name);
    const key = words.join(" ");
    if (!words.length || GENERIC_CATEGORIES.has(lower(name)) || seen.has(key)) continue;
    seen.set(key, String(name).trim());
  }
  return [...seen.values()].slice(0, MAX_SERVICES);
}

/** @param {string} text @param {string} city */
const mentionsCity = (text, city) => new RegExp(`\\b${escapeRegExp(city)}\\b`, "i").test(text);

/** @param {string} service a service
 * @param {string} city a town
 * @returns {string[]} long-tail questions a service-in-city page should answer */
export function longTailQuestions(service, city) {
  const name = lower(service);
  return [
    `How much does ${name} cost in ${city}?`,
    `How long does ${name} take?`,
    `Who is the best ${name} near ${city}?`,
    `Do I need a permit or licence for ${name} in ${city}?`,
    `Is there same-day or emergency ${name} in ${city}?`
  ];
}

/** @param {{ listing?: GoogleLocation | null, locations?: GoogleLocation[], host?: string, pages?: AuditPage[] }} input the Business Profile, every location, the host and crawled pages
 * @description Each service-in-city page with what it misses, the service and town pairs with no page, and findings. */
export function serviceCityAudit({ listing = null, locations = [], host = "", pages = [] } = {}) {
  const cities = servedCities(listing, locations, host);
  const services = servedServices(listing, pages, cities);
  if (!cities.length || !services.length) return null;
  const address = String(listing?.storefrontAddress?.addressLines?.[0] || "").toLowerCase();
  /** @type {{ url: string, service: string, city: string, gaps: string[] }[]} */
  const checked = [];
  const missing = [];
  for (const service of services) {
    const needed = keyWords(service);
    for (const city of cities) {
      const match = pages.find((page) => {
        const facts = pageFacts(page);
        return (
          covers(pageWords(page), needed) &&
          mentionsCity(`${pathOf(facts.url).replace(/[/_-]+/g, " ")} ${facts.title} ${facts.h1}`, city)
        );
      });
      if (!match) {
        missing.push({ service, city, questions: longTailQuestions(service, city) });
        continue;
      }
      if (checked.some((row) => row.url === pageFacts(match).url)) continue;
      const facts = pageFacts(match);
      const first = String(match.rendered?.leadText || match.static?.leadText || facts.text.slice(0, 300));
      /** @param {string} text */
      const nameBoth = (text) => covers(new Set(keyWords(text)), needed) && mentionsCity(text, city);
      const gaps = [];
      if (!nameBoth(facts.title)) gaps.push("title doesn't name the service and the town");
      if (!nameBoth(facts.h1)) gaps.push("main heading doesn't name the service and the town");
      if (!nameBoth(first)) gaps.push("first paragraph doesn't name the service and the town");
      if (!PRICE_RANGE.test(facts.text)) gaps.push("no price range");
      if (!TIME_RANGE.test(facts.text)) gaps.push("no time range");
      const localReview = facts.text
        .split(/(?<=[.!?])\s+/)
        .some((sentence) => REVIEW_WORDS.test(sentence) && mentionsCity(sentence, city));
      if (!localReview) gaps.push(`no review from a customer in ${city}`);
      const street = address.split(" ").slice(0, 2).join(" ");
      if (street && !facts.text.toLowerCase().includes(street)) gaps.push("no office address");
      if (!pageOffer(match).magnet) gaps.push("no next step for visitors not ready to call");
      checked.push({ url: facts.url, service, city, gaps });
    }
  }
  const findings = [];
  const weak = checked.filter((row) => row.gaps.length);
  if (weak.length) {
    findings.push({
      type: "issue",
      severity: "notice",
      title: `${weak.length === 1 ? "A service-in-town page is" : `${weak.length} service-in-town pages are`} missing what converts local visitors`,
      why: "A page for one service in one town ranks and converts when it says both in the title, heading and first line, gives price and time ranges, shows proof from that town (a review from a customer there and your address) and offers something to people who aren't ready to call.",
      evidence: exampleList(weak.map((row) => `${row.url}: ${row.gaps.join(", ")}`)),
      fix: 'On each page: put the service and the town in the title, H1 and first sentence; add a "Cost and time" section with real ranges; quote a review from a customer in that town and show your address; and add a calculator, checklist or quiz next to the call button.',
      acceptance:
        "Each service-in-town page names both up top and has ranges, local proof and a next step for cold visitors.",
      source: "https://developers.google.com/search/docs/fundamentals/creating-helpful-content",
      workType: "content",
      effort: "1 hour per page",
      pageUrl: weak[0].url
    });
  }
  if (missing.length) {
    findings.push({
      type: "issue",
      severity: "notice",
      title: `${missing.length} service and town ${missing.length === 1 ? "pair has" : "pairs have"} no page`,
      why: "People search for a service plus a town. Without a page for that pair, a rival's page answers it.",
      evidence: exampleList(missing.map((row) => `${row.service} in ${row.city}`)),
      fix: `Start with the pairs you most want work from. Answer the long-tail questions on each page, for example: ${missing[0].questions
        .slice(0, 3)
        .join(" ")} Write each page for that town, not a copy with the name swapped.`,
      acceptance: "Every service you sell has a page for each town you serve, or you've decided not to target it.",
      source: "https://developers.google.com/search/docs/essentials/spam-policies#doorway-pages",
      workType: "content",
      effort: "2 hours per page"
    });
  }
  return { status: "ready", cities, services, pages: checked, missing: missing.slice(0, 48), findings };
}
