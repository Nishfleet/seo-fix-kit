import { useQueries } from "@tanstack/react-query";
import { apiErrorMessage, apiRequest } from "../api.js";
import { hostKey } from "./format.js";
import { awaitingFirstAnswer, queryKeys } from "./queries.js";
import { fetchAiSearchPerformance, fetchAnalyticsSources, fetchGoogleStatus } from "./requests.js";

async function readOk(path) {
  const { ok, payload } = await apiRequest(path);
  if (!ok || !payload.ok) throw new Error(apiErrorMessage(payload, "That didn’t load. Try again."));
  return payload;
}

const onReport = (reportId, tail) => `/api/reports/${encodeURIComponent(reportId)}${tail}`;

const ON = (label = "Connected") => ({ label, on: true });
const OFF = (label = "Not connected") => ({ label, on: false });
const PAID = { label: "Paid plans", on: false };
const HIDDEN = { hidden: true };

function plural(count, word) {
  return `${count} ${word}`;
}

/** @description What a site's or report's connection rows read, one query per status, each with whether it runs.
 * @param {string} reportId @param {boolean} enabled */
function connectionQueries(reportId, enabled) {
  const withReport = Boolean(enabled && reportId);
  const options = { retry: false, staleTime: 30_000 };
  const forReport = (key, tail) => ({
    queryKey: [key, reportId],
    queryFn: () => readOk(onReport(reportId, tail)),
    enabled: withReport,
    ...options
  });
  const account = (key, path, on) => ({ queryKey: [key], queryFn: () => readOk(path), enabled: on, ...options });
  return [
    forReport("real-visitors", "/real-visitors"),
    forReport("clarity", "/clarity"),
    forReport("crawler-hits", "/crawler-hits"),
    forReport("agent-desk", "/agent-desk"),
    forReport("deploy-hook", "/deploy-hook"),
    account("trackers", "/api/trackers", withReport),
    account("callrail", "/api/callrail", enabled),
    account("bigquery-export", "/api/bigquery", enabled),
    account("channels", "/api/channels", withReport)
  ];
}

/** @description True while any query that runs has not answered yet, so a list can wait and draw its rows once, labels
 * and all, instead of each label arriving on its own and moving the rows around it.
 * @param {{ enabled?: boolean }[]} queries @param {{ isPending: boolean, errorUpdatedAt: number }[]} results */
const anyPending = (queries, results) =>
  results.some((result, index) => queries[index].enabled !== false && awaitingFirstAnswer(result));

export function useConnectionStates(reportId, enabled = true) {
  const queries = connectionQueries(reportId, enabled);
  const results = useQueries({ queries });
  const [visitors, clarity, crawlers, desk, deploy, trackers, callrail, bigquery, channels] = results;
  const v = visitors.data;
  const c = clarity.data;
  const h = crawlers.data;
  const d = desk.data;
  const k = deploy.data;
  const t = trackers.data;
  const r = callrail.data;
  const b = bigquery.data;
  const s = channels.data;
  const trackerCount = t?.trackers?.length || 0;
  const channelCount = s ? Object.keys(s.connections || {}).length + (s.youtube?.channel ? 1 : 0) : 0;
  return {
    pending: anyPending(queries, results),
    visitors: v ? (v.connected ? ON() : OFF()) : null,
    clarity: !c
      ? null
      : !c.available
        ? HIDDEN
        : c.connected && c.connection?.status === "needs_reconnect"
          ? OFF("Reconnect")
          : c.connected
            ? ON()
            : OFF(),
    crawlers: h ? (h.connected ? ON() : OFF()) : null,
    desk: !d ? null : d.enabled ? ON("On") : d.included === false ? PAID : OFF("Off"),
    deploy: !k ? null : k.included === false ? PAID : k.hook ? ON("On") : OFF("Off"),
    trackers: !t ? null : !t.available ? HIDDEN : trackerCount ? ON(plural(trackerCount, "connected")) : OFF(),
    callrail: !r ? null : !r.available ? HIDDEN : !r.paid ? PAID : r.connection ? ON() : OFF(),
    bigquery: !b ? null : !b.available ? HIDDEN : !b.included ? PAID : b.connection ? ON() : OFF(),
    channels: !s ? null : !s.eligible ? PAID : channelCount ? ON(plural(channelCount, "connected")) : OFF()
  };
}

export function useSourceStates(host, enabled) {
  const queries = [
    { queryKey: queryKeys.google, queryFn: fetchGoogleStatus, enabled },
    {
      queryKey: queryKeys.aiSearchPerformance(host),
      queryFn: () => fetchAiSearchPerformance(host),
      enabled,
      retry: false
    },
    { queryKey: ["analytics-sources"], queryFn: fetchAnalyticsSources, enabled }
  ];
  const results = useQueries({ queries });
  const [google, history, analytics] = results;
  const paid = { label: "Paid plans" };
  const off = { label: "Not connected" };
  const on = { label: "Connected", on: true };
  const g = google.data;
  const h = history.data;
  const a = analytics.data;
  return {
    pending: anyPending(queries, results),
    google: !g
      ? null
      : !g.configured
        ? { hidden: true }
        : !g.eligible
          ? paid
          : g.connection && (g.siteLinks || []).some((link) => hostKey(link.host) === host)
            ? on
            : g.connection
              ? { label: "Pick a property" }
              : off,
    history:
      history.error?.status === 402 || h?.locked
        ? { hidden: true }
        : !h
          ? null
          : h.google?.api || h.google?.days > 0 || h.bing?.days > 0
            ? { label: "Imported", on: true }
            : { label: "Not connected" },
    analytics: !a
      ? null
      : !a.available
        ? { hidden: true }
        : !a.eligible
          ? paid
          : (a.sources || []).some((source) => hostKey(source.host) === host)
            ? on
            : off
  };
}
