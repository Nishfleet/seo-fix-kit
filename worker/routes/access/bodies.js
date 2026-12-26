import { cleanText } from "../../lib/text.js";
import { body, email, number, optionalEmail, text, z } from "../../lib/validation.js";

/** @typedef {{ funnelKey?: string, landingPath?: string, uiLanguage?: string }} TrackingInput The tracking fields every sign-in body carries */
/** @typedef {{ utm?: Partial<Record<string, string>> | null, ref?: string, source?: string, landingPath?: string, timeToSubmitMs?: number, firstReferrer?: string, [field: string]: unknown }} LeadInput The waitlist and access-link body fields a lead row keeps */

const trackingFields = { funnelKey: text(64), landingPath: text(500), source: text(80), uiLanguage: text(8) };

const firstTouchFields = { ref: text(120), firstReferrer: text(500) };

const trackingAliases = /** @type {const} */ ({ funnel_key: "funnelKey", landing_path: "landingPath" });

const botTrapFields = {
  company: z.unknown().optional().transform(Boolean),
  timeToSubmitMs: number().transform((ms) => Math.round(ms || 0))
};

const utmTag = { source: text(120), medium: text(120), campaign: text(180), term: text(180), content: text(180) };

const utmFields = {
  utm: z.object(utmTag).partial().nullish(),
  ...Object.fromEntries(Object.entries(utmTag).map(([key, schema]) => [`utm_${key}`, schema]))
};

/** @param {LeadInput} body */
export const utmTags = (body) => {
  const tags = Object.fromEntries(Object.keys(utmTag).map((key) => [key, body.utm?.[key] || body[`utm_${key}`] || ""]));
  if (!tags.source && body.ref) tags.source = body.ref;
  return tags;
};

const emailText = z.string({ error: "Enter a valid email address." }).max(320).nullish();

export const WaitlistBody = body(
  { ...trackingFields, ...firstTouchFields, ...botTrapFields, ...utmFields, email: emailText },
  trackingAliases
);

export const AccessLinkRequestBody = body(
  {
    ...trackingFields,
    ...firstTouchFields,
    ...botTrapFields,
    ...utmFields,
    email: emailText,
    returnTo: text(2400)
  },
  /** @type {const} */ ({ ...trackingAliases, ownerEmail: "email", return_to: "returnTo" })
);

export const AccessLinkVerifyBody = body({ ...trackingFields, token: text(200) }, trackingAliases);

export const AccessCodeVerifyBody = body(
  { ...trackingFields, email: emailText, code: text(20) },
  /** @type {const} */ ({ ...trackingAliases, ownerEmail: "email" })
);

export const AccessBeaconBody = body(
  { ...trackingFields, step: text(40), email: optionalEmail(), timeOnPageMs: number() },
  trackingAliases
);

export const BetaLoginBody = body(
  { ...trackingFields, email: email("Enter your beta email address."), inviteCode: text(200) },
  /** @type {const} */ ({ ...trackingAliases, password: "inviteCode" })
);

export const SiteClaimBody = body({ host: text(500), id: text(80) }, { url: "host", claimId: "id" });

export const SiteClaimBulkBody = body({
  text: z.string().max(20_000).optional(),
  hosts: z.array(z.unknown()).max(500).optional()
});

/** @param {Request} request @param {TrackingInput} [body] */
export const funnelKeyFromRequest = (request, body) =>
  cleanText(body?.funnelKey || request?.headers?.get?.("x-seofixkit-funnel-key") || "", 64);

/** @param {TrackingInput} body @param {string} [fallback] */
export const landingPathFromRequest = (body, fallback = "/") =>
  cleanText(body?.landingPath || fallback, 500) || fallback;
