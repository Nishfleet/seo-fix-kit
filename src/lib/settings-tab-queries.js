import { useInfiniteQuery, useQueries } from "@tanstack/react-query";
import { apiFetch } from "../api.js";
import { awaitingFirstAnswer, queryKeys } from "./queries.js";
import {
  fetchAccountRecovery,
  fetchAccountSecurity,
  fetchAuditLog,
  fetchEmailPreferences,
  fetchPushSettings
} from "./requests.js";

export const accountSecurityQuery = { queryKey: queryKeys.accountSecurity, queryFn: fetchAccountSecurity };
export const accountRecoveryQuery = { queryKey: queryKeys.accountRecovery, queryFn: fetchAccountRecovery };
export const emailPreferencesQuery = { queryKey: queryKeys.emailPreferences, queryFn: fetchEmailPreferences };
export const pushSettingsQuery = { queryKey: queryKeys.pushSettings, queryFn: fetchPushSettings };

export const SEARCH_TERM_SHARING_PATH = "/api/account/search-term-sharing";
export const searchTermSharingQuery = {
  queryKey: ["search-term-sharing"],
  queryFn: () => apiFetch(SEARCH_TERM_SHARING_PATH, { fallbackError: "This setting didn’t load." })
};

export const auditLogQuery = {
  queryKey: queryKeys.auditLog,
  queryFn: (/** @type {{ pageParam: string }} */ { pageParam }) => fetchAuditLog(pageParam),
  initialPageParam: "",
  getNextPageParam: (/** @type {{ nextBefore?: string }} */ page) => page.nextBefore || undefined
};

const TAB_QUERIES = {
  security: [accountSecurityQuery, accountRecoveryQuery],
  notifications: [emailPreferencesQuery, pushSettingsQuery],
  privacy: [searchTermSharingQuery]
};

/** @description Loads what a Settings tab's cards draw from, so the tab can wait for all of it and draw its cards in one
 * pass instead of each card growing, appearing or going away as its own answer arrives.
 * @param {string} tab @returns {boolean} true until every query the tab's cards read has answered or failed
 */
export function useSettingsTabPending(tab) {
  const plain = useQueries({ queries: TAB_QUERIES[tab] || [] });
  const log = useInfiniteQuery({ ...auditLogQuery, enabled: tab === "security" });
  return plain.some(awaitingFirstAnswer) || (tab === "security" && awaitingFirstAnswer(log));
}
