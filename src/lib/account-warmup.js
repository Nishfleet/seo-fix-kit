import { ApiError, apiErrorMessage, apiFetch } from "../api.js";
import { storageGet, storageRemove, storageSet } from "../storage.js";
import { BETA_SESSION_KEY } from "./constants.js";
import { queryClient, queryKeys } from "./queries.js";
import { rememberListedReports } from "./report-shape.js";

const CACHE_KEY = "seofixkit_account_summary";
const CACHE_MAX_AGE_MS = 3 * 86_400_000;

export const isWorkspacePath = (pathname) =>
  (pathname === "/beta" || pathname.startsWith("/beta/")) && !pathname.startsWith("/beta/admin");

const SUMMARY_ERROR = "Your dashboard didn’t load.";

function takeStartedRequest() {
  const started = globalThis.__sfkAccountSummary;
  globalThis.__sfkAccountSummary = undefined;
  return started;
}

const TIMEOUT_MS = 15_000;
const SLOW = "We couldn’t reach SEO Fix Kit. Check your connection and try again.";

export async function fetchAccountSummaryEarly() {
  const started = takeStartedRequest();
  if (!started) {
    const signal = typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(TIMEOUT_MS) : undefined;
    return apiFetch("/api/account/summary", { fallbackError: SUMMARY_ERROR, signal });
  }
  let timer;
  const late = new Promise((resolve) => (timer = setTimeout(() => resolve("late"), TIMEOUT_MS)));
  const read = Promise.resolve(started).then(async (response) => ({
    response,
    payload: await response.json().catch(() => ({}))
  }));
  const result = await Promise.race([read.catch(() => null), late]).finally(() => clearTimeout(timer));
  if (result === "late" || !result) throw new ApiError(SLOW, { status: 0, payload: {} });
  const { response, payload } = result;
  if (response.ok && payload.ok === true) return payload;
  throw new ApiError(apiErrorMessage(payload, SUMMARY_ERROR), {
    status: response.status,
    payload,
    fallback: SUMMARY_ERROR
  });
}

function readInlineSummary() {
  if (globalThis.document?.documentElement?.getAttribute("data-summary") !== "inline") return null;
  try {
    return JSON.parse(document.getElementById("sfk-account-summary")?.textContent || "null");
  } catch {
    return null;
  }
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

export const shellSaysSignedOut = () => globalThis.document?.documentElement?.getAttribute("data-session") === "none";

/** @param {{ pathname: string, search: string }} [location] */
export function warmAccountSummary(location = globalThis.location) {
  if (!location || !isWorkspacePath(location.pathname)) return;
  if (new URLSearchParams(location.search).has("access")) return;
  if (shellSaysSignedOut()) {
    forgetAccountSummary();
    storageRemove(BETA_SESSION_KEY);
    queryClient.setQueryData(queryKeys.session, null);
    return;
  }
  const inline = readInlineSummary();
  if (inline?.status === 200 && inline.body?.ok) {
    queryClient.setQueryData(queryKeys.account, inline.body);
    return;
  }
  const cached = inline?.status === 401 ? null : readCachedSummary();
  if (cached) queryClient.setQueryData(queryKeys.account, cached.data, { updatedAt: cached.savedAt });
  if (inline?.status === 401) return;
  queryClient.prefetchQuery({ queryKey: queryKeys.account, queryFn: fetchAccountSummaryEarly, staleTime: 0 });
}

export function keepAccountSummary(cache = queryClient.getQueryCache()) {
  const hash = JSON.stringify(queryKeys.account);
  return cache.subscribe((event) => {
    if (event.query.queryHash !== hash) return;
    if (event.type !== "updated" || event.action?.type !== "success") return;
    const data = event.query.state.data;
    if (!data?.ok) return;
    storageSet(CACHE_KEY, JSON.stringify({ savedAt: event.query.state.dataUpdatedAt, data }), "local");
    rememberListedReports(data.recentReports);
  });
}
