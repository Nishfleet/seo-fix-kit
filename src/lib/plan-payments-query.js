import { apiRequest } from "../api.js";

async function fetchPlanPayments() {
  const { ok, payload } = await apiRequest("/api/billing/subscription-payments", { credentials: "include" });
  if (!ok || !payload?.ok) return { payments: [], unavailable: true };
  return { payments: payload.payments || [], unavailable: Boolean(payload.unavailable) };
}

export const planPaymentsQuery = {
  queryKey: ["billing", "subscription-payments"],
  queryFn: fetchPlanPayments,
  staleTime: 5 * 60_000
};
