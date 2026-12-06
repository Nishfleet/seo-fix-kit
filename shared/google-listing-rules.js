const MAX_ISSUE_EXAMPLES = 3;

function hostOf(value = "") {
  try {
    return new URL(String(value)).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

export function sameSite(value, host) {
  const listed = hostOf(value);
  const audited = String(host || "")
    .toLowerCase()
    .replace(/^www\./, "");
  return Boolean(listed && audited && listed === audited);
}

export function listingAddress(location = {}) {
  const address = location.storefrontAddress || {};
  return [
    ...(Array.isArray(address.addressLines) ? address.addressLines : []),
    address.locality,
    address.administrativeArea,
    address.postalCode
  ]
    .map((part) => String(part || "").trim())
    .filter(Boolean)
    .join(", ");
}

export function pickListing(locations = [], host = "") {
  const matching = locations.filter((location) => sameSite(location.websiteUri, host));
  if (matching.length) return { listing: matching[0], elsewhere: null };
  if (locations.length === 1) return { listing: null, elsewhere: locations[0] };
  return { listing: null, elsewhere: null };
}

export function localSeoFromListing(listing, localSeo = {}) {
  if (!listing || localSeo.enabled) return localSeo;
  const phone = String(listing.phoneNumbers?.primaryPhone || "");
  const address = listingAddress(listing);
  const businessName = String(listing.title || "");
  if (!phone && !address && !businessName) return localSeo;
  const googleBusinessProfileUrl = String(listing.metadata?.mapsUri || "");
  return { ...localSeo, businessName, phone, address, googleBusinessProfileUrl };
}

export function merchantIssueSummary(products = [], host = "") {
  const onSite = products.filter((product) =>
    sameSite(product.productAttributes?.link || product.attributes?.link || "", host)
  );
  const disapproved = new Set();
  const demoted = new Set();
  const issues = new Map();
  for (const product of onSite) {
    for (const issue of product.productStatus?.itemLevelIssues || []) {
      const severity = String(issue.severity || "");
      if (severity === "DISAPPROVED") disapproved.add(product.name);
      else if (severity === "DEMOTED") demoted.add(product.name);
      else continue;
      const key = String(issue.code || issue.description || "issue");
      const entry = issues.get(key) || { description: String(issue.description || key), count: 0, severity };
      entry.count += 1;
      issues.set(key, entry);
    }
  }
  return {
    products: onSite.length,
    disapproved: disapproved.size,
    demoted: demoted.size,
    topIssues: [...issues.values()].sort((a, b) => b.count - a.count).slice(0, MAX_ISSUE_EXAMPLES)
  };
}

const STARS = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };
const DAY_MS = 86_400_000;

export function reviewSummary(reviews, now = Date.now()) {
  if (!reviews) return null;
  const list = reviews.reviews || [];
  const unanswered = list.filter((review) => !review.replied);
  const oldest = unanswered
    .map((review) => Date.parse(review.createTime))
    .filter(Number.isFinite)
    .reduce((min, time) => Math.min(min, time), Infinity);
  return {
    total: reviews.totalReviewCount || list.length,
    average: Math.round((reviews.averageRating || 0) * 10) / 10,
    read: list.length,
    unanswered: unanswered.length,
    unansweredLow: unanswered.filter((review) => (STARS[review.starRating] || 5) <= 3).length,
    oldestUnansweredDays: Number.isFinite(oldest) ? Math.max(0, Math.floor((now - oldest) / DAY_MS)) : 0
  };
}

function reviewFindings(listing, now) {
  const summary = reviewSummary(listing.reviews, now);
  if (!summary) return [];
  const name = listing.title || "Your listing";
  const findings = [];
  if (summary.unanswered) {
    findings.push({
      type: "issue",
      severity: summary.unansweredLow || summary.unanswered >= 3 ? "warning" : "notice",
      title: `${summary.unanswered} Google ${summary.unanswered === 1 ? "review has" : "reviews have"} no reply`,
      why: "Google says replying to reviews shows customers you value them, and people reading your listing see whether you answer, above all on low ratings.",
      evidence: `${name}: ${summary.unanswered} of the latest ${summary.read} reviews have no owner reply${summary.unansweredLow ? `, ${summary.unansweredLow} of them 3 stars or fewer` : ""}. The oldest is ${summary.oldestUnansweredDays} days old.`,
      fix: "Reply to each review in Google Business Profile, lowest ratings first: thank them, address the problem, and offer a way to follow up.",
      acceptance: "Every recent review has an owner reply.",
      source: "https://support.google.com/business/answer/3474050",
      workType: "listing",
      effort: summary.unanswered > 10 ? "1 hour" : "15 min"
    });
  }
  if (summary.total >= 5 && summary.average && summary.average < 4) {
    findings.push({
      type: "issue",
      severity: "warning",
      title: `Your Google rating is ${summary.average} from ${summary.total} reviews`,
      why: "Ratings show next to your name in Maps and local results, and people often skip businesses under four stars.",
      evidence: `${name} averages ${summary.average} stars across ${summary.total} reviews.`,
      fix: "Fix what the low reviews have in common, reply to each one, and ask happy customers for a review after each sale. Never offer anything in return for a review.",
      acceptance: "The average rating rises to 4.0 or more.",
      source: "https://support.google.com/business/answer/3474122",
      workType: "listing",
      effort: "ongoing"
    });
  }
  return findings;
}

function businessFindings(business, host, now) {
  if (!business?.checked) return [];
  const { listing, elsewhere } = pickListing(business.locations || [], host);
  if (elsewhere) {
    return [
      {
        type: "issue",
        severity: "warning",
        title: "Your Google Business Profile links to a different website",
        why: "The website on your Business Profile is how Google ties your Maps listing to this site. When it points elsewhere, local rankings and reviews don't help this domain.",
        evidence: `${elsewhere.title || "Your listing"} lists ${elsewhere.websiteUri || "no website"} as its website.`,
        fix: `Set the listing's website to https://${host}/, from Edit your Business Profile in the Local depth panel or in Google Business Profile.`,
        acceptance: "The Business Profile website is on this domain.",
        source: "https://support.google.com/business/answer/3039617",
        workType: "listing",
        effort: "5 min"
      }
    ];
  }
  if (!listing) return [];
  const name = listing.title || "Your listing";
  const findings = [];
  if (!listing.regularHours?.periods?.length) {
    findings.push({
      type: "issue",
      severity: "warning",
      title: "Your Google Business Profile has no opening hours",
      why: "Google shows hours in Maps and local results, and may rank listings without them lower for searches made while you're open.",
      evidence: `${name} has no regular hours set.`,
      fix: "Add your regular opening hours from Edit your Business Profile in the Local depth panel, or in Google Business Profile, plus special hours for holidays.",
      acceptance: "The listing shows regular hours.",
      source: "https://support.google.com/business/answer/6303076",
      workType: "listing",
      effort: "5 min"
    });
  }
  const holiday = upcomingHoliday(now);
  if (holiday && listing.regularHours?.periods?.length && !specialHoursAround(listing, now)) {
    findings.push({
      type: "issue",
      severity: "notice",
      title: `Your Google Business Profile has no holiday hours for ${holiday.name}`,
      why: 'Without holiday hours, Google Maps shows your regular hours on the day, and people turn up to a closed door or call when nobody answers. Google may also show "hours might differ".',
      evidence: `${name} has no special hours set for the next 21 days, and ${holiday.name} is on ${holiday.date}.`,
      fix: "Set the day's hours, or mark it closed, from Edit your Business Profile in the Local depth panel. You can set every location at once.",
      acceptance: "The listing has special hours for the holiday.",
      source: "https://support.google.com/business/answer/6303076",
      workType: "listing",
      effort: "5 min"
    });
  }
  if (!String(listing.profile?.description || "").trim()) {
    findings.push({
      type: "issue",
      severity: "notice",
      title: "Your Google Business Profile has no description",
      why: "The description is the one place on the listing where you say what you do in your own words, and Google uses it to understand your business.",
      evidence: `${name} has an empty business description.`,
      fix: "Write a description of up to 750 characters that says what you offer and where, without links or promotions, and send it from Edit your Business Profile in the Local depth panel.",
      acceptance: "The listing has a description.",
      source: "https://support.google.com/business/answer/3038177",
      workType: "listing",
      effort: "15 min"
    });
  }
  if (!(listing.categories?.additionalCategories || []).length) {
    findings.push({
      type: "issue",
      severity: "notice",
      title: "Your Google Business Profile uses only one category",
      why: "Additional categories let your listing show for the other services you offer, not only the primary one.",
      evidence: `${name} has only its primary category${listing.categories?.primaryCategory?.displayName ? ` (${listing.categories.primaryCategory.displayName})` : ""}.`,
      fix: "Add up to nine additional categories that describe services you really provide.",
      acceptance: "The listing has at least one additional category.",
      source: "https://support.google.com/business/answer/7249669",
      workType: "listing",
      effort: "5 min"
    });
  }
  return [...findings, ...reviewFindings(listing, now)];
}

function merchantFindings(merchant, host) {
  if (!merchant?.checked) return [];
  const summary = merchantIssueSummary(merchant.products || [], host);
  const examples = summary.topIssues.map((issue) => `${issue.description} (${issue.count})`).join("; ");
  const findings = [];
  if (summary.disapproved) {
    findings.push({
      type: "issue",
      severity: "critical",
      title: `Google Shopping rejected ${summary.disapproved} of your products`,
      why: "Disapproved products don't appear in Shopping ads or free listings, so shoppers searching for them never see your store.",
      evidence: `${summary.disapproved} of ${summary.products} products from ${host} are disapproved in Merchant Center. Top issues: ${examples}.`,
      fix: "Open Merchant Center, go to Products, filter by Not approved, and fix each listed issue in your product data or on the product page.",
      acceptance: "Merchant Center shows no disapproved products for this site.",
      source: "https://support.google.com/merchants/answer/12153802",
      workType: "listing",
      effort: "1-2 hours"
    });
  }
  if (summary.demoted) {
    findings.push({
      type: "issue",
      severity: "warning",
      title: `Google Shopping limits ${summary.demoted} of your products`,
      why: "Products with limited performance still show, but less often, until the data issues are fixed.",
      evidence: `${summary.demoted} of ${summary.products} products from ${host} have limiting issues in Merchant Center.${summary.disapproved ? "" : ` Top issues: ${examples}.`}`,
      fix: "In Merchant Center, open Products, filter by Limited, and fill in the missing or mismatched product details.",
      acceptance: "Merchant Center shows no limited products for this site.",
      source: "https://support.google.com/merchants/answer/12153802",
      workType: "listing",
      effort: "30-60 min"
    });
  }
  return findings;
}

const HOLIDAYS = [
  { month: 12, day: 25, name: "Christmas Day" },
  { month: 1, day: 1, name: "New Year's Day" }
];
const HOLIDAY_WINDOW_DAYS = 21;

function upcomingHoliday(now) {
  const today = new Date(now);
  for (const holiday of HOLIDAYS) {
    for (const year of [today.getUTCFullYear(), today.getUTCFullYear() + 1]) {
      const at = Date.UTC(year, holiday.month - 1, holiday.day);
      const days = (at - now) / 86_400_000;
      if (days >= 0 && days <= HOLIDAY_WINDOW_DAYS)
        return { name: holiday.name, date: new Date(at).toISOString().slice(0, 10) };
    }
  }
  return null;
}

function specialHoursAround(listing, now) {
  const end = now + (HOLIDAY_WINDOW_DAYS + 1) * 86_400_000;
  return (listing.specialHours?.specialHourPeriods || []).some((row) => {
    const at = Date.UTC(row?.startDate?.year || 0, (row?.startDate?.month || 1) - 1, row?.startDate?.day || 1);
    return at >= now - 86_400_000 && at <= end;
  });
}

export function googleListingFindings({ googleListings = null, hostname = "", now = Date.now() } = {}) {
  if (!googleListings) return [];
  return [
    ...businessFindings(googleListings.business, hostname, now),
    ...merchantFindings(googleListings.merchant, hostname)
  ];
}
