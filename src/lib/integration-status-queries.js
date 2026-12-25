import { apiFetch } from "../api.js";
import { queryKeys } from "./queries.js";
import { fetchBingWebmasterStatus, fetchGoogleStatus } from "./requests.js";

export const googleStatusQuery = { queryKey: queryKeys.google, queryFn: fetchGoogleStatus };
export const bingStatusQuery = { queryKey: queryKeys.bingWebmaster, queryFn: fetchBingWebmasterStatus };
export const microsoftAdsStatusQuery = {
  queryKey: ["microsoft-ads"],
  queryFn: () => apiFetch("/api/microsoft-ads", { requireOkFlag: false })
};
export const openaiAdsStatusQuery = {
  queryKey: ["openai-ads"],
  queryFn: () => apiFetch("/api/openai-ads", { requireOkFlag: false })
};
export const highLevelStatusQuery = {
  queryKey: ["gohighlevel"],
  queryFn: () => apiFetch("/api/gohighlevel", { requireOkFlag: false })
};

export const INTEGRATION_STATUS_QUERIES = [
  googleStatusQuery,
  bingStatusQuery,
  microsoftAdsStatusQuery,
  openaiAdsStatusQuery,
  highLevelStatusQuery
];
