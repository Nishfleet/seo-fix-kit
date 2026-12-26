import { allowedSenderDomains, resolveSender } from "../../shared/agency-kit.js";
import { hasAgencyWorkspace } from "./paid-features.js";

export function senderSettingsFromRow(/** @type {Record<string, unknown> | null} */ row) {
  return {
    senderName: row?.sender_name || "",
    replyTo: row?.reply_to || "",
    senderAddress: row?.sender_address || "",
    verificationToken: row?.verification_token || "",
    verifiedAt: row?.verified_at || "",
    lastCheckedAt: row?.last_checked_at || "",
    lastError: row?.last_error || ""
  };
}

export async function senderSettingsRow(/** @type {Env} */ env, /** @type {string} */ owner) {
  return env.WAITLIST_DB.prepare(`SELECT * FROM agency_sender_settings WHERE owner_email = ?`)
    .bind(owner)
    .first()
    .catch(() => null);
}

export async function clientEmailSender(
  /** @type {Env} */ env,
  /** @type {string} */ owner,
  /** @type {string} */ agencyName
) {
  return resolveSender({
    fallback: String(env.SEOFIXKIT_EMAIL_FROM || ""),
    settings: senderSettingsFromRow(
      (await hasAgencyWorkspace(env, owner)) ? await senderSettingsRow(env, owner) : null
    ),
    agencyName,
    allowed: allowedSenderDomains(env.SEOFIXKIT_WHITE_LABEL_SENDER_DOMAINS)
  });
}

/** @param {{ agencyName?: string, logoUrl?: string, brandColor?: string, footerText?: string }} [branding] @param {{ brandName?: string }} [sender] */
export function clientEmailBrand(branding = {}, sender = {}) {
  return {
    name: sender.brandName || branding.agencyName || "",
    logoUrl: /^https:\/\//.test(branding.logoUrl || "") ? branding.logoUrl : "",
    color: branding.brandColor || "",
    footer: branding.footerText || ""
  };
}
