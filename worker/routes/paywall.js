import { PAYWALL_SURFACES, applyPaywallParams } from "../../shared/paywall-experiments.js";
import { jsonNoStore } from "../lib/http.js";
import { paywallForRequest, paywallParams } from "../lib/paywall-experiments.js";

export async function getPaywallVariants(request, env) {
  const surface = new URL(request.url).searchParams.get("surface") || "";
  if (!PAYWALL_SURFACES.includes(surface)) return jsonNoStore({ error: "Unknown paywall surface." }, 400);
  const { signedIn, assignments } = await paywallForRequest(request, env, surface);
  return jsonNoStore({ ok: true, surface, signedIn, experiments: assignments });
}

export async function pricingWithExperiments(request, env, pricing) {
  const { assignments } = await paywallForRequest(request, env, "pricing");
  if (!assignments.length) return pricing;
  return { ...pricing, plans: applyPaywallParams(pricing.plans, paywallParams(assignments)) };
}
