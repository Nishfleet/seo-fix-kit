import { body, number, text, z } from "../../lib/validation.js";

export const REPORT_SHARE_PASSWORD_MIN_LENGTH = 10;

const passwordField = z
  .union([z.string(), z.number()])
  .nullish()
  .transform((value) => String(value || ""));

const brandingField = z.string().nullish();

export const ReportBrandingBody = body(
  Object.fromEntries(
    [
      "agencyName",
      "agency_name",
      "logoUrl",
      "logo_url",
      "brandColor",
      "brand_color",
      "accentColor",
      "accent_color",
      "customDomain",
      "custom_domain",
      "footerText",
      "footer_text"
    ].map((key) => [key, brandingField])
  )
);

export const ReportShareBody = body(
  {
    password: passwordField.transform((password) => password.trim()),
    expiresDays: number(),
    clientName: text(120),
    passwordHint: text(120)
  },
  { expires_days: "expiresDays", client_name: "clientName", password_hint: "passwordHint" }
);

export const ReportDomainBody = body({ domain: z.string().nullish() }, { customDomain: "domain" });

export const ClientReportUnlockBody = body({ password: passwordField });
