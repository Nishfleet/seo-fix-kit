import { FIVE_STAR, GATING, INCENTIVE } from "./local-depth.js";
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

export function reviewPolicyProblems(text) {
  const value = String(text || "");
  return REVIEW_POLICY_RULES.filter((rule) => rule.patterns.some((pattern) => pattern.test(value))).map(
    ({ id, message }) => ({ id, message })
  );
}

export function reviewRequestTemplates(businessName, link) {
  const name = cleanText(businessName || "us", 120);
  return {
    emailSubject: `How was your visit to ${name}?`,
    emailBody: [
      "Hi {first name},",
      "",
      `Thanks for choosing ${name}. Would you take a minute to tell other people about your experience on Google? Every review helps, and we read them all.`,
      "",
      link,
      "",
      "Thank you,",
      name
    ].join("\n"),
    sms: `Thanks for choosing ${name}. If you have a minute, we'd value your honest review on Google: ${link}`,
    card: `Tell us how we did. Scan to review ${name} on Google.`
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
    templates: reviewRequestTemplates(name, link)
  };
}
