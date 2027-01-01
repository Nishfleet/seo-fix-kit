import { useInfiniteQuery } from "@tanstack/react-query";
import { EmptyState, LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { formatDate } from "../../lib/format.js";
import { auditLogQuery } from "../../lib/settings-tab-queries.js";
import { SettingsHint } from "./SettingsHint.jsx";
import { DownloadLink } from "../../components/DownloadLink.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { ghostCard } from "../../lib/ghost-card.js";
import { PageFailed } from "../../components/look/PagerButtons.jsx";

const NOTHING_YET = { pages: [{ events: [] }], pageParams: [] };

/** @param {{ ghost?: boolean }} props `ghost` draws the card as its own loading shape, with nothing logged yet. */
export default function ActivityCard({ ghost = false }) {
  const live = useInfiniteQuery(auditLogQuery);
  const log = ghost ? { ...live, data: NOTHING_YET, isPending: false, isError: false } : live;
  const events = log.data?.pages.flatMap((page) => page.events) || [];

  return (
    <section {...ghostCard(ghost, "activity-title")}>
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
      ) : log.isError && !log.isFetchNextPageError ? (
        <LoadError error={log.error} onRetry={() => log.refetch()} />
      ) : events.length ? (
        <>
          <div className="app-table" role="table" aria-label="Account activity">
            <div className="app-table-row app-table-headrow app-table-row-hooks app-table-row-stack" role="row">
              <span role="columnheader">What</span>
              <span role="columnheader" className="app-table-fact">
                Item
              </span>
              <span role="columnheader" className="app-table-fact">
                When
              </span>
            </div>
            {events.map((event) => (
              <div className="app-table-row app-table-row-hooks app-table-row-stack" role="row" key={event.id}>
                <span role="cell" className="app-table-primary">
                  {event.label}
                </span>
                <span role="cell" className="app-table-muted app-table-fact">
                  {event.target || "–"}
                </span>
                <span role="cell" className="app-table-muted app-table-fact">
                  {formatDate(event.at)}
                </span>
              </div>
            ))}
          </div>
          {log.isFetchNextPageError && !log.isFetchingNextPage && (
            <PageFailed error={log.error} onRetry={() => log.fetchNextPage()} />
          )}
          {(log.hasNextPage || log.data.pages.length > 1) && (
            <BusyButton
              busy={log.isFetchingNextPage}
              className="text-button"
              disabled={!log.hasNextPage}
              onClick={() => log.fetchNextPage()}
              type="button"
            >
              {log.isFetchingNextPage ? "Loading…" : log.hasNextPage ? "Show older activity" : "No older activity"}
            </BusyButton>
          )}
        </>
      ) : (
        <EmptyState art="activity" icon="receipt">
          Nothing yet. Changes you make to this workspace show up here.
        </EmptyState>
      )}
    </section>
  );
}
