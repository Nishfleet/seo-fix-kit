import { DIRECTION, FIVE_STAR, GATING, INCENTIVE } from "./local-depth.js";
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

export function reviewRequestKit({ listing = null, grid = null, businessName = "" } = {}) {
  const link = reviewLink({
    newReviewUri: listing?.metadata?.newReviewUri,
    placeId: listing?.metadata?.placeId || grid?.business?.placeId
  });
  if (!link) return null;
  const name = cleanText(listing?.title || grid?.business?.listedName || businessName || "", 120);
  return {
    link,
    businessName: name,
    source: listing?.metadata?.newReviewUri || listing?.metadata?.placeId ? "business-profile" : "maps",
    destination: "google",
    templates: reviewRequestTemplates(name, link)
  };
}
