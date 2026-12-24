import { cleanReportDomain } from "../../lib/text.js";
import { formatMinorCurrency } from "../../lib/plan-pricing.js";
import { safeFetch } from "../../../shared/url-safety.js";

export async function fetchDodoJson(url, options) {
  if (!url) {
    throw Object.assign(new Error("Dodo environment is not configured."), { code: "DODO_ENVIRONMENT_MISSING" });
  }
  const response = await safeFetch(url, {
    ...options,
    signal: AbortSignal.timeout(12_000)
  });
  const payload = await response.json().catch(() => ({}));
  return { response, payload };
}

export function dodoProviderError(response, payload, customerMessage, fallbackCode = "") {
  console.error("Dodo request failed", response.status, payload?.code || fallbackCode, payload?.message || "");
  return Object.assign(new Error(customerMessage), { status: response.status, code: payload?.code || fallbackCode });
}

export function safeDodoCheckoutUrl(value = "", env = {}) {
  const text = String(value || "").trim();
  if (!text) return "";
  try {
    const url = new URL(text);
    const host = url.hostname.toLowerCase();
    if (url.protocol !== "https:") return "";
    if (host === "dodopayments.com" || host.endsWith(".dodopayments.com")) return url.href;
    const allowed = new Set(
      String(env.DODO_SEOFIXKIT_CHECKOUT_HOST_ALLOWLIST || "")
        .split(",")
        .map((item) => cleanReportDomain(item))
        .filter(Boolean)
    );
    return allowed.has(host) ? url.href : "";
  } catch {
    return "";
  }
}

export function parseDodoPricingPreview(payload = {}) {
  const breakup = objectValue(payload.current_breakup) || objectValue(payload.breakup) || {};
  const currency = normalizeCurrencyCode(payload.currency || payload.payment_currency || payload.checkout_currency);
  const amountMinor = numberOrNull(
    breakup.total_amount ??
      payload.total_amount ??
      payload.amount_total ??
      payload.total_price ??
      payload.total ??
      payload.amount
  );
  const displayPrice =
    textValue(payload.display_price) ||
    textValue(payload.displayPrice) ||
    textValue(payload.formatted_total) ||
    textValue(payload.formattedTotal) ||
    (currency && amountMinor !== null ? formatMinorCurrency(amountMinor, currency) : "");

  return {
    displayPrice,
    currency,
    amountMinor,
    subtotalMinor: numberOrNull(breakup.subtotal ?? payload.subtotal),
    taxMinor: numberOrNull(breakup.tax ?? payload.tax),
    discountMinor: numberOrNull(breakup.discount ?? payload.discount)
  };
}

export function dodoConfigMissing(config = {}) {
  const missing = [];
  if (!config.apiKey) missing.push("apiKey");
  if (!config.productId) missing.push("productId");
  if (!config.brandId) missing.push("brandId");
  if (!config.environment) missing.push("environment");
  if (!config.webhookSecret) missing.push("webhookSecret");
  return missing;
}

export function objectValue(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}

export function textValue(value) {
  const text = String(value || "").trim();
  return text || "";
}

export function numberOrNull(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function normalizeCurrencyCode(value) {
  const currency = String(value || "")
    .trim()
    .toUpperCase();
  return /^[A-Z]{3}$/.test(currency) ? currency : "";
}
