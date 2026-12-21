import { DIRECTION, FIVE_STAR, GATING, INCENTIVE } from "./local-depth.js";
import { sameSite } from "./google-listing-rules.js";
import { cleanText } from "./text.js";

const WRITE_REVIEW = "https://search.google.com/local/writereview?placeid=";
const PLACE_ID = /^[A-Za-z0-9_-]{10,300}$/;
const GOOGLE_REVIEW_HOSTS = new Set(["g.page", "search.google.com", "www.google.com", "maps.google.com"]);

export const REVIEW_POLICY_RULES = Object.freeze([
  {
    id: "gating",
    patterns: GATING,
    message:
      "Ask every customer the same way. Asking only happy customers is review gating, which Google removes and the FTC fines."
  },
  {
    id: "incentive",
    patterns: INCENTIVE,
    message: "Don't offer anything for a review. Google and the FTC rule (16 CFR 465) ban paid or rewarded reviews."
  },
  {
    id: "stars",
    patterns: [FIVE_STAR, /\b(?:leave|give|write)(?: us)? an? (?:positive|good|great|glowing) review\b/i],
    message: "Ask for an honest review, not a 5-star or positive one."
  },
  {
    id: "direction",
    patterns: DIRECTION,
    message:
      "Don't tell customers what to write. Since April 2026 Google treats asking for staff names, keywords, services or places in a review as rating manipulation."
  }
]);

export function reviewLink({ newReviewUri = "", placeId = "" } = {}) {
  const uri = String(newReviewUri || "").trim();
  if (uri) {
    try {
      const parsed = new URL(uri);
      if (parsed.protocol === "https:" && GOOGLE_REVIEW_HOSTS.has(parsed.hostname)) return parsed.toString();
    } catch {
      return "";
    }
  }
  const id = String(placeId || "").trim();
  return PLACE_ID.test(id) ? `${WRITE_REVIEW}${encodeURIComponent(id)}` : "";
}

export const REVIEW_SITE_NAMES = Object.freeze({
  google: "Google",
  facebook: "Facebook",
  trustpilot: "Trustpilot",
  tripadvisor: "Tripadvisor"
});

const SOURCE_TARGETS = {
  facebook: (id) => (/^\d{3,30}$/.test(id) ? `https://www.facebook.com/${id}/reviews` : ""),
  trustpilot: (domain) =>
    /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain) ? `https://www.trustpilot.com/evaluate/${domain.toLowerCase()}` : "",
  tripadvisor: (id) => (/^\d{3,12}$/.test(id) ? `https://www.tripadvisor.com/UserReviewEdit-d${id}` : "")
};

export function sourceReviewLink(source, { externalId = "", url = "" } = {}) {
  const make = SOURCE_TARGETS[source];
  if (!make) return "";
  if (source === "trustpilot") {
    const domain = String(url || "").match(/^https:\/\/[a-z.]*trustpilot\.com\/review\/([^/?#]+)/i)?.[1] || "";
    return make(domain);
  }
  return make(String(externalId || ""));
}

export function reviewTarget(link) {
  const google = reviewLink({ newReviewUri: link });
  if (google) return google;
  let parsed;
  try {
    parsed = new URL(String(link || ""));
  } catch {
    return "";
  }
  if (parsed.protocol !== "https:") return "";
  const path = parsed.pathname;
  const ok =
    (parsed.hostname === "www.facebook.com" && /^\/\d{3,30}\/reviews$/.test(path)) ||
    (parsed.hostname === "www.trustpilot.com" && /^\/evaluate\/[a-z0-9.-]+$/i.test(path)) ||
    (parsed.hostname === "www.tripadvisor.com" && /^\/UserReviewEdit-d\d{3,12}$/.test(path));
  return ok ? parsed.toString() : "";
}

export function retargetText(text, links, link, site) {
  let out = String(text || "");
  for (const other of links) if (other && other !== link) out = out.split(other).join(link);
  return out.replace(/\bon (?:Google|Facebook|Trustpilot|Tripadvisor)\b/g, `on ${site}`);
}

export function reviewPolicyProblems(text) {
  const value = String(text || "");
  return REVIEW_POLICY_RULES.filter((rule) => rule.patterns.some((pattern) => pattern.test(value))).map(
    ({ id, message }) => ({ id, message })
  );
}

export function reviewRequestTemplates(businessName, link, site = "Google") {
  const name = cleanText(businessName || "us", 120);
  return {
    emailSubject: `How was your visit to ${name}?`,
    emailBody: [
      "Hi {first name},",
      "",
      `Thanks for choosing ${name}. Would you take a minute to tell other people about your experience on ${site}? Every review helps, and we read them all.`,
      "",
      link,
      "",
      "Thank you,",
      name
    ].join("\n"),
    sms: `Thanks for choosing ${name}. If you have a minute, we'd value your honest review on ${site}: ${link}`,
    card: `Tell us how we did. Scan to review ${name} on ${site}.`
  };
}

function locationDetails(location, index) {
  const meta = location?.metadata || {};
  const placeId = String(location?.placeId || meta.placeId || "").trim();
  const newReviewUri = String(location?.newReviewUri || meta.newReviewUri || "").trim();
  const title = cleanText(location?.title || location?.label || location?.name || `Location ${index + 1}`, 120);
  const reviews = location?.reviews;
  const total =
    typeof reviews === "number"
      ? reviews
      : Number.isFinite(reviews?.totalReviewCount)
        ? reviews.totalReviewCount
        : Number.isFinite(reviews?.reviews?.length)
          ? reviews.reviews.length
          : null;
  return {
    placeId,
    newReviewUri,
    title,
    websiteUri: String(location?.websiteUri || location?.url || ""),
    locationName: String(location?.locationName || location?.name || ""),
    reviews: Number.isFinite(total) ? total : null
  };
}

function gridLeaders(grid) {
  const leaders = (Array.isArray(grid?.rivals) ? grid.rivals : [])
    .slice(0, 3)
    .filter((rival) => Number.isFinite(rival?.ratingCount));
  if (!leaders.length) return null;
  const leader = leaders.reduce((best, rival) => (rival.ratingCount > best.ratingCount ? rival : best));
  return { leader, most: leader.ratingCount };
}

function locationDestinations({ locations = [], grid = null, host = "", fallbackLink = "" } = {}) {
  const mine = (Array.isArray(locations) ? locations : []).filter(Boolean);
  const matching = host ? mine.filter((location) => sameSite(location?.websiteUri || location?.url || "", host)) : mine;
  if (matching.length < 2) return null;
  const seen = new Map();
  const destinations = [];
  matching.forEach((location, index) => {
    const details = locationDetails(location, index);
    const direct = reviewLink({ newReviewUri: details.newReviewUri, placeId: details.placeId });
    const link = direct || (index === 0 ? fallbackLink : "");
    if (!link) return;
    const key = details.placeId || details.locationName || details.title || `location-${index + 1}`;
    let id = `google:${key}`;
    const count = (seen.get(id) || 0) + 1;
    seen.set(id, count);
    if (count > 1) id = `${id}:${count}`;
    destinations.push({
      id,
      label: details.title,
      site: REVIEW_SITE_NAMES.google,
      location: true,
      link,
      reviews: details.reviews
    });
  });
  if (destinations.length < 2) return null;
  const leaders = gridLeaders(grid);
  const scored = destinations.map((destination, index) => {
    let reviews = destination.reviews;
    if (reviews === null && index === 0 && Number.isFinite(grid?.business?.ratingCount)) {
      reviews = grid.business.ratingCount;
    }
    return {
      ...destination,
      reviews,
      gap: leaders && reviews !== null ? leaders.most - reviews : null
    };
  });
  const withReviews = scored.filter((row) => row.reviews !== null);
  let chosen;
  if (leaders && withReviews.some((row) => row.gap !== null)) {
    chosen = [...withReviews].sort(
      (a, b) => b.gap - a.gap || a.reviews - b.reviews || a.label.localeCompare(b.label)
    )[0];
  } else if (withReviews.length) {
    chosen = [...withReviews].sort((a, b) => a.reviews - b.reviews || a.label.localeCompare(b.label))[0];
  } else {
    chosen = scored[0];
  }
  const ordered = [
    ...scored.filter((row) => row.id === chosen.id),
    ...scored.filter((row) => row.id !== chosen.id)
  ].map((destination) => ({
    id: destination.id,
    label: destination.label,
    site: destination.site,
    location: destination.location,
    link: destination.link,
    reviews: destination.reviews,
    recommended: destination.id === chosen.id
  }));
  const reason =
    leaders && chosen.gap !== null
      ? `${chosen.label} is furthest behind on Google reviews: ${chosen.reviews} vs ${leaders.most} for ${leaders.leader.name || "the local leader"}.`
      : chosen.reviews !== null
        ? `${chosen.label} has the fewest reviews (${chosen.reviews} on Google).`
        : `${chosen.label} is the location to start with.`;
  return { destinations: ordered, defaultDestination: chosen.id, reason };
}

export function withReviewDestinations(kit, { locations = [], grid = null, host = "", fallbackLink = "" } = {}) {
  if (!kit || (Array.isArray(kit.destinations) && kit.destinations.length)) return kit;
  const added = locationDestinations({ locations, grid, host, fallbackLink: fallbackLink || kit.link || "" });
  if (!added) return kit;
  const recommended = added.destinations.find((row) => row.recommended) || added.destinations[0];
  return {
    ...kit,
    ...added,
    link: recommended.link,
    businessName: recommended.label,
    source: "business-profile",
    templates: reviewRequestTemplates(recommended.label, recommended.link, recommended.site || "Google")
  };
}

export function reviewRequestKit({ listing = null, grid = null, businessName = "", locations = [], host = "" } = {}) {
  const allLocations = Array.isArray(locations) && locations.length ? locations : listing ? [listing] : [];
  let link = reviewLink({
    newReviewUri: listing?.metadata?.newReviewUri,
    placeId: listing?.metadata?.placeId || grid?.business?.placeId
  });
  if (!link) {
    for (const location of allLocations) {
      link = reviewLink({
        newReviewUri: location?.newReviewUri || location?.metadata?.newReviewUri,
        placeId: location?.placeId || location?.metadata?.placeId
      });
      if (link) break;
    }
  }
  if (!link) return null;
  const name = cleanText(listing?.title || grid?.business?.listedName || businessName || "", 120);
  const kit = {
    link,
    businessName: name,
    source: listing?.metadata?.newReviewUri || listing?.metadata?.placeId ? "business-profile" : "maps",
    destination: "google",
    templates: reviewRequestTemplates(name, link)
  };
  return withReviewDestinations(kit, { locations: allLocations, grid, host, fallbackLink: link });
}
