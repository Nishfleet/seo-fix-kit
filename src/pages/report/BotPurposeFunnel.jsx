import { Metric } from "../../components/Metric.jsx";
import { formatCount } from "../../lib/format.js";
import { forCount } from "../../../shared/for-count.js";

export function BotPurposeFunnel({ purposes }) {
  if (!purposes?.aiPages) return null;
  const { totals } = purposes;
  return (
    <div className="bot-purpose-funnel">
      <h3>Why AI crawlers came</h3>
      <div className="performance-grid">
        <Metric label="Training visits" value={formatCount(totals.training)} />
        <Metric label="AI search index visits" value={formatCount(totals["ai-search"])} />
        <Metric label="Fetched for a person’s question" value={formatCount(totals.user)} />
        <Metric label="Pages only used for training" value={formatCount(purposes.trainingOnlyCount)} />
      </div>
      <p className="quiet-note">
        {formatCount(purposes.indexedForAnswers)} of {formatCount(purposes.aiPages)}{" "}
        {forCount(purposes.aiPages, "page", "pages")} AI crawlers read {forCount(purposes.aiPages, "is", "are")} in an
        AI search index, and {formatCount(purposes.fetchedForPeople)} were fetched live to answer someone. Pages read
        only for training can’t be cited until an AI search crawler fetches them.
      </p>
      {purposes.trainingOnly.length > 0 && (
        <details>
          <summary>Pages read for training but never by AI search</summary>
          <ul>
            {purposes.trainingOnly.map((path) => (
              <li key={path}>{path}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export function SilentCrawlers({ silent }) {
  if (!silent?.length) return null;
  return (
    <div className="traffic-alert" data-tone="critical" role="note">
      <strong>
        {silent.length === 1 ? (
          <>{silent[0].crawler} stopped visiting</>
        ) : (
          <>{formatCount(silent.length)} crawlers stopped visiting</>
        )}
      </strong>
      <ul>
        {silent.map((row) => (
          <li key={row.crawler}>
            {row.crawler}: about {formatCount(row.dailyBefore)} {forCount(row.dailyBefore, "visit", "visits")} a day
            before, none since {row.lastDay}.
          </li>
        ))}
      </ul>
      <p>
        {silent.some((row) => row.beaconStillSending)
          ? "Other crawlers still arrive, so check firewall or bot rules, robots.txt and server errors."
          : "No crawler visits arrived at all, so check the snippet is still installed."}
      </p>
    </div>
  );
}
