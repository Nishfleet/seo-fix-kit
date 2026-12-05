export default function PageChangesList({ changes }) {
  if (!changes || changes.status !== "ready") return null;
  const critical = changes.critical || [];
  const other = changes.changes || [];
  const recovered = changes.recovered || [];
  if (!critical.length && !other.length && !recovered.length)
    return (
      <p className="quiet-note">
        No titles, canonicals, robots rules or status codes changed on the {changes.compared} pages checked both times.
      </p>
    );
  const row = (change) => (
    <li key={`${change.kind}-${change.pageUrl}`}>
      <b>{change.title}</b>
      {(change.before || change.after) && (
        <small>
          {change.before || "none"} → {change.after || "none"}
        </small>
      )}
    </li>
  );
  return (
    <div className="page-changes" aria-label="Page changes since last audit">
      {critical.length > 0 && (
        <article className="report-delta-column new">
          <strong>
            {changes.criticalCount} critical change{changes.criticalCount === 1 ? "" : "s"} that can drop pages from
            Google
          </strong>
          <ul>{critical.slice(0, 10).map(row)}</ul>
        </article>
      )}
      {other.length > 0 && (
        <details>
          <summary>
            {changes.changesCount} other change{changes.changesCount === 1 ? "" : "s"} to titles, descriptions, H1s,
            canonicals and schema
          </summary>
          <ul>{other.slice(0, 50).map(row)}</ul>
        </details>
      )}
      {recovered.length > 0 && (
        <article className="report-delta-column fixed">
          <strong>Indexable again</strong>
          <ul>{recovered.slice(0, 10).map(row)}</ul>
        </article>
      )}
    </div>
  );
}
