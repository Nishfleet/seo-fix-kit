import { useQuery } from "@tanstack/react-query";
import { apiErrorMessage, apiRequest } from "../api.js";
import { hostKey } from "./format.js";
import { queryKeys } from "./queries.js";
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

export function useConnectionStates(reportId, enabled = true) {
  const withReport = Boolean(enabled && reportId);
  const options = { retry: false, staleTime: 30_000 };
  const visitors = useQuery({
    queryKey: ["real-visitors", reportId],
    queryFn: () => readOk(onReport(reportId, "/real-visitors")),
    enabled: withReport,
    ...options
  });
  const clarity = useQuery({
    queryKey: ["clarity", reportId],
    queryFn: () => readOk(onReport(reportId, "/clarity")),
    enabled: withReport,
    ...options
  });
  const crawlers = useQuery({
    queryKey: ["crawler-hits", reportId],
    queryFn: () => readOk(onReport(reportId, "/crawler-hits")),
    enabled: withReport,
    ...options
  });
  const desk = useQuery({
    queryKey: ["agent-desk", reportId],
    queryFn: () => readOk(onReport(reportId, "/agent-desk")),
    enabled: withReport,
    ...options
  });
  const deploy = useQuery({
    queryKey: ["deploy-hook", reportId],
    queryFn: () => readOk(onReport(reportId, "/deploy-hook")),
    enabled: withReport,
    ...options
  });
  const trackers = useQuery({
    queryKey: ["trackers"],
    queryFn: () => readOk("/api/trackers"),
    enabled: withReport,
    ...options
  });
  const callrail = useQuery({ queryKey: ["callrail"], queryFn: () => readOk("/api/callrail"), enabled, ...options });
  const bigquery = useQuery({
    queryKey: ["bigquery-export"],
    queryFn: () => readOk("/api/bigquery"),
    enabled,
    ...options
  });
  const channels = useQuery({
    queryKey: ["channels"],
    queryFn: () => readOk("/api/channels"),
    enabled: withReport,
    ...options
  });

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
    visitors: v ? (v.connected ? ON() : OFF("Not set up")) : null,
    clarity: !c
      ? null
      : !c.available
        ? HIDDEN
        : c.connected && c.connection?.status === "needs_reconnect"
          ? OFF("Reconnect")
          : c.connected
            ? ON()
            : OFF(),
    crawlers: h ? (h.connected ? ON() : OFF("Not set up")) : null,
    desk: !d ? null : d.enabled ? ON("On") : d.included === false ? PAID : OFF("Off"),
    deploy: !k ? null : k.included === false ? PAID : k.hook ? ON("On") : OFF("Off"),
    trackers: !t ? null : !t.available ? HIDDEN : trackerCount ? ON(plural(trackerCount, "connected")) : OFF(),
    callrail: !r ? null : !r.available ? HIDDEN : !r.paid ? PAID : r.connection ? ON() : OFF(),
    bigquery: !b ? null : !b.available ? HIDDEN : !b.included ? PAID : b.connection ? ON() : OFF(),
    channels: !s ? null : !s.eligible ? PAID : channelCount ? ON(plural(channelCount, "connected")) : OFF()
  };
}

export function useSourceStates(host, enabled) {
  const google = useQuery({ queryKey: queryKeys.google, queryFn: fetchGoogleStatus, enabled });
  const history = useQuery({
    queryKey: queryKeys.aiSearchPerformance(host),
    queryFn: () => fetchAiSearchPerformance(host),
    enabled,
    retry: false
  });
  const analytics = useQuery({ queryKey: ["analytics-sources"], queryFn: fetchAnalyticsSources, enabled });
  const paid = { label: "Paid plans" };
  const off = { label: "Not connected" };
  const on = { label: "Connected", on: true };
  const g = google.data;
  const h = history.data;
  const a = analytics.data;
  return {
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
            : { label: "Nothing imported" },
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
