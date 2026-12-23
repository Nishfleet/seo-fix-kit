import { useInfiniteQuery } from "@tanstack/react-query";
import { EmptyState, LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { formatDate } from "../../lib/format.js";
import { queryKeys } from "../../lib/queries.js";
import { fetchAuditLog } from "../../lib/requests.js";
import { SettingsHint } from "./SettingsHint.jsx";
import { DownloadLink } from "../../components/DownloadLink.jsx";

export default function ActivityCard() {
  const log = useInfiniteQuery({
    queryKey: queryKeys.auditLog,
    queryFn: ({ pageParam }) => fetchAuditLog(pageParam),
    initialPageParam: "",
    getNextPageParam: (page) => page.nextBefore || undefined
  });
  const events = log.data?.pages.flatMap((page) => page.events) || [];

  return (
    <section className="app-card" aria-labelledby="activity-title">
      <div className="app-card-head">
        <div>
          <div className="settings-title-row">
            <h2 id="activity-title">Account activity</h2>
            <SettingsHint label="What is logged">
              Teammates, API keys, connections, fixes applied to your sites, sharing, billing and sign-in. Kept for 13
              months.
            </SettingsHint>
          </div>
          <p className="app-card-subtle">Every change to this workspace.</p>
        </div>
        {events.length > 0 && (
          <DownloadLink className="app-button-secondary" href="/api/account/audit-log?format=csv">
            Download CSV
          </DownloadLink>
        )}
      </div>
      {log.isPending ? (
        <SkeletonRows rows={3} label="Loading account activity" />
      ) : log.isError ? (
        <LoadError message={log.error?.message} onRetry={() => log.refetch()} />
      ) : events.length ? (
        <>
          <div className="app-table" role="table" aria-label="Account activity">
            <div className="app-table-row app-table-headrow app-table-row-hooks" role="row">
              <span role="columnheader">What</span>
              <span role="columnheader">Item</span>
              <span role="columnheader">When</span>
            </div>
            {events.map((event) => (
              <div className="app-table-row app-table-row-hooks" role="row" key={event.id}>
                <span role="cell" className="app-table-primary">
                  {event.label}
                </span>
                <span role="cell" className="app-table-muted">
                  {event.target || "–"}
                </span>
                <span role="cell" className="app-table-muted">
                  {formatDate(event.at)}
                </span>
              </div>
            ))}
          </div>
          {log.hasNextPage && (
            <button
              className="text-button"
              disabled={log.isFetchingNextPage}
              onClick={() => log.fetchNextPage()}
              type="button"
            >
              {log.isFetchingNextPage ? "Loading…" : "Show older activity"}
            </button>
          )}
        </>
      ) : (
        <EmptyState icon="receipt">Nothing yet. Changes you make to this workspace show up here.</EmptyState>
      )}
    </section>
  );
}
