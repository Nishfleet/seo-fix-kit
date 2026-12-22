import { ApiError, apiErrorMessage, apiFetch } from "../api.js";
import { storageGet, storageRemove, storageSet } from "../storage.js";
import { queryClient, queryKeys } from "./queries.js";

const CACHE_KEY = "seofixkit_account_summary";
const CACHE_MAX_AGE_MS = 3 * 86_400_000;

export const isWorkspacePath = (pathname) =>
  (pathname === "/beta" || pathname.startsWith("/beta/")) && !pathname.startsWith("/beta/admin");

const SUMMARY_ERROR = "Your dashboard didn’t load. Try again.";

function takeStartedRequest() {
  const started = globalThis.__sfkAccountSummary;
  globalThis.__sfkAccountSummary = undefined;
  return started;
}

export async function fetchAccountSummaryEarly() {
  const response = await Promise.resolve(takeStartedRequest()).catch(() => null);
  if (!response) return apiFetch("/api/account/summary", { fallbackError: SUMMARY_ERROR });
  const payload = await response.json().catch(() => ({}));
  if (response.ok && payload.ok === true) return payload;
  throw new ApiError(apiErrorMessage(payload, SUMMARY_ERROR), { status: response.status, payload });
}

function readCachedSummary(now = Date.now()) {
  try {
    const saved = JSON.parse(storageGet(CACHE_KEY, "local") || "null");
    if (!saved?.data?.ok || !Number.isFinite(saved.savedAt) || now - saved.savedAt > CACHE_MAX_AGE_MS) return null;
    return saved;
  } catch {
    return null;
  }
}

export function forgetAccountSummary() {
  storageRemove(CACHE_KEY, "local");
}

/** @param {{ pathname: string, search: string }} [location] */
export function warmAccountSummary(location = globalThis.location) {
  if (!location || !isWorkspacePath(location.pathname)) return;
  if (new URLSearchParams(location.search).has("access")) return;
  const cached = readCachedSummary();
  if (cached) queryClient.setQueryData(queryKeys.account, cached.data, { updatedAt: cached.savedAt });
  queryClient.prefetchQuery({ queryKey: queryKeys.account, queryFn: fetchAccountSummaryEarly, staleTime: 0 });
}

export function keepAccountSummary(cache = queryClient.getQueryCache()) {
  const hash = JSON.stringify(queryKeys.account);
  return cache.subscribe((event) => {
    if (event.query.queryHash !== hash) return;
    if (event.type !== "updated" || event.action?.type !== "success") return;
    const data = event.query.state.data;
    if (data?.ok) storageSet(CACHE_KEY, JSON.stringify({ savedAt: event.query.state.dataUpdatedAt, data }), "local");
  });
}
