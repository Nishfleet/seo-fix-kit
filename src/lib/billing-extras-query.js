import { apiFetch } from "../api.js";

export const billingExtrasQuery = {
  queryKey: ["billing-extras"],
  queryFn: () => apiFetch("/api/billing/extras", { fallbackError: "Usage didn’t load." }),
  retry: false
};
