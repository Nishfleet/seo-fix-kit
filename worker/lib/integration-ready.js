import { googleConfigured, sealingConfigured } from "./google-config.js";
import { secretBoxConfigured } from "./secret-box.js";

const on = (value) => Boolean(value);

/** @param {Record<string, any>} env @returns {Set<string>} */
export function readyIntegrations(env = {}) {
  const sealed = sealingConfigured(env);
  const fixBox = secretBoxConfigured(env);
  const google = googleConfigured(env);
  const microsoftMail =
    (env.MAIL_MICROSOFT_CLIENT_ID || env.MICROSOFT_ADS_CLIENT_ID) &&
    (env.MAIL_MICROSOFT_CLIENT_SECRET || env.MICROSOFT_ADS_CLIENT_SECRET);
  const ready = {
    google,
    "google-ads": google && String(env.GOOGLE_ADS_ENABLED || "").toLowerCase() === "true",
    "microsoft-ads":
      sealed && on(env.MICROSOFT_ADS_CLIENT_ID && env.MICROSOFT_ADS_CLIENT_SECRET && env.MICROSOFT_ADS_DEVELOPER_TOKEN),
    bing: sealed,
    github: on(
      env.GITHUB_APP_SLUG && env.GITHUB_APP_CLIENT_ID && env.GITHUB_APP_CLIENT_SECRET && env.GITHUB_APP_PRIVATE_KEY
    ),
    wordpress: fixBox,
    shopify: fixBox && on(env.SHOPIFY_API_KEY && env.SHOPIFY_API_SECRET),
    webflow:
      fixBox &&
      on(
        (env.WEBFLOW_CLIENT_ID && env.WEBFLOW_CLIENT_SECRET) ||
          (env.WEBFLOW_EU_CLIENT_ID && env.WEBFLOW_EU_CLIENT_SECRET)
      ),
    mail: google || (sealed && on(microsoftMail))
  };
  return new Set(Object.keys(ready).filter((key) => ready[key]));
}
