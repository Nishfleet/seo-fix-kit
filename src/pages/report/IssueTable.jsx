const SEVERITY_LABELS = { critical: "Critical", warning: "Warning", notice: "Notice", good: "Fine" };

function pagePath(url) {
  try {
    return new URL(url).pathname || "/";
  } catch {
    return url || "";
  }
}

/** @param {{ caption: string, issues: any[], pageLabel?: string }} props
 */
export function IssueTable({ caption, issues, pageLabel = "Page" }) {
  return (
    <table className="nl-table rnl-issue-table">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr>
          <th scope="col">Problem</th>
          <th scope="col">Severity</th>
          <th scope="col">{pageLabel}</th>
        </tr>
      </thead>
      <tbody>
        {issues.map((issue, index) => (
          <tr className={issue.severity} key={`${issue.id || issue.title}-${index}`}>
            <th scope="row">
              {String(issue.title || "").replace(/\s+on\s+(?:home|\/\S*)$/i, "")}
              <span className="rnl-issue-page-under">{issue.pageLabel || pagePath(issue.pageUrl)}</span>
            </th>
            <td className="rnl-row-sev">
              <i aria-hidden="true" />
              {SEVERITY_LABELS[issue.severity] || "—"}
            </td>
            <td className="rnl-issue-page">{issue.pageLabel || pagePath(issue.pageUrl) || "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
