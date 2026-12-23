import { apiFetch } from "../api.js";
import { trackingPayload } from "./browser.js";
import { currentUiLanguage } from "./ui-language.js";

export async function postAccessRequest({ email, company = "", source, formStartedAt, returnTo = "", funnelKey = "" }) {
  return apiFetch("/api/access/request", {
    method: "POST",
    headers: funnelKey ? { "x-seofixkit-funnel-key": funnelKey } : {},
    body: {
      email,
      company,
      source,
      uiLanguage: currentUiLanguage(),
      ...(returnTo ? { returnTo } : {}),
      ...(funnelKey ? { funnelKey } : {}),
      ...trackingPayload(formStartedAt)
    },
    requireOkFlag: false,
    fallbackError: "The sign-in link didn’t send. Check your email address and try again."
  });
}

export const fetchPublicPlans = async () => apiFetch("/api/public-pricing", { fallbackError: "Plans didn’t load." });

export const fetchPaywallVariants = async (surface) =>
  apiFetch(`/api/paywall/variants?surface=${encodeURIComponent(surface)}`, {
    fallbackError: "Plans didn’t load."
  });
