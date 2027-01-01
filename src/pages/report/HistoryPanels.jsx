import { Suspense, lazy, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "../../api.js";
import { CopyButton } from "../../components/CopyButton.jsx";
import { Metric } from "../../components/Metric.jsx";
import { formatDate, signedNumber, safeHostnameLabel } from "../../lib/format.js";
import { TableExport } from "../../components/TableExport.jsx";
import { DownloadLink } from "../../components/DownloadLink.jsx";

const PageChangesList = lazy(() => import("./PageChangesList.jsx"));

const enc = encodeURIComponent;

export function ReportDeltaPanel({ delta: latestDelta, reportId = "" }) {
  const [against, setAgainst] = useState("");
  const options = useQuery({
    queryKey: ["report", reportId, "compare"],
    queryFn: () => apiFetch(`/api/reports/${enc(reportId)}/compare`),
    enabled: Boolean(reportId),
    retry: false
  });
  const comparison = useQuery({
    queryKey: ["report", reportId, "compare", against],
    queryFn: () =>
      apiFetch(`/api/reports/${enc(reportId)}/compare?with=${enc(against)}`, {
        fallbackError: "That comparison didn’t load. Try again."
      }),
    enabled: Boolean(reportId && against),
    retry: false
  });
  const choices = options.data?.options || [];
  const comparing = Boolean(against && comparison.data?.delta);
  const delta = comparing ? comparison.data.delta : latestDelta;
  const olderLabel = comparing ? formatDate(comparison.data.older.createdAt) : "";
  const newerLabel = comparing ? formatDate(comparison.data.newer.createdAt) : "";
  const summary = delta.summary || {};
  const firstRun = delta.status === "first_run";
  const skipped = delta.status === "skipped_served_error";
  const scoreDelta = Number(summary.scoreDelta || 0);
  const issueDelta = Number(summary.issuesDelta || 0);
  const fixedIssues = delta.fixedIssues || [];
  const newIssues = delta.newIssues || [];
  const newCheckIssues = delta.newCheckIssues || [];

  return (
    <section className="report-delta-panel">
      <div className="section-heading">
        <p className="beta-eyebrow">{comparing ? `${olderLabel} → ${newerLabel}` : "Since your last audit"}</p>
        <h2>
          {skipped ? (
            "Not compared"
          ) : firstRun ? (
            "First audit of this site"
          ) : scoreDelta > 0 ? (
            <>
              Score up {scoreDelta} {scoreDelta === 1 ? "point" : "points"}
            </>
          ) : scoreDelta < 0 ? (
            <>
              Score down {Math.abs(scoreDelta)} {scoreDelta === -1 ? "point" : "points"}
            </>
          ) : (
            `Score unchanged${comparing ? "" : " since the last audit"}`
          )}
        </h2>
        <p>
          {skipped
            ? delta.note
            : comparing
              ? `What changed between the audit of ${olderLabel} and the audit of ${newerLabel}.`
              : firstRun
                ? "Rerun the audit to see what’s fixed, still open or new."
                : "Compared with your previous audit of this site."}
        </p>
        {choices.length > 0 && (
          <label className="report-delta-compare">
            <span>Compare with</span>
            <select onChange={(event) => setAgainst(event.target.value)} value={against}>
              <option value="">Previous audit</option>
              {choices.map((choice) => (
                <option key={choice.id} value={choice.id}>
                  {formatDate(choice.createdAt)}
                  {choice.score === null ? "" : ` · score ${choice.score}`}
                </option>
              ))}
            </select>
          </label>
        )}
        {against && comparison.isError && <p className="quiet-note">{comparison.error.message}</p>}
      </div>

      {!skipped && (
        <div className="report-delta-metrics" aria-label="Changes since last audit">
          <Metric label="Score change" value={firstRun ? "New" : signedNumber(scoreDelta)} />
          <Metric label="Problem change" value={firstRun ? summary.issuesNow || 0 : signedNumber(issueDelta)} />
          <Metric label="Fixed" value={summary.fixedIssuesCount || 0} />
          <Metric label="New" value={summary.newIssuesCount || 0} />
          <Metric label="Still open" value={summary.persistentIssuesCount || 0} />
        </div>
      )}

      {!firstRun && !skipped && (
        <Suspense fallback={null}>
          <PageChangesList changes={delta.pageChanges} />
        </Suspense>
      )}

      {!firstRun && !skipped && (
        <TableExport
          filename="problems-since-last-audit"
          label="problems since last audit"
          rows={[
            ["Change", "Severity", "Problem", "Page"],
            ...fixedIssues.map((issue) => ["Fixed", issue.severity, issue.title, issue.pageUrl || issue.pageLabel]),
            ...newIssues.map((issue) => ["New", issue.severity, issue.title, issue.pageUrl || issue.pageLabel]),
            ...newCheckIssues.map((issue) => [
              "New check",
              issue.severity,
              issue.title,
              issue.pageUrl || issue.pageLabel
            ])
          ]}
        />
      )}
      {!firstRun && !skipped && (
        <div className="report-delta-grid">
          <DeltaIssueColumn
            title={comparing ? "Fixed between these audits" : "Fixed since last audit"}
            empty="Nothing fixed yet."
            issues={fixedIssues}
            tone="fixed"
          />
          <DeltaIssueColumn
            title={comparing ? "New between these audits" : "New since last audit"}
            empty="No new problems."
            issues={newIssues}
            tone="new"
          />
        </div>
      )}
      {!firstRun && !skipped && newCheckIssues.length > 0 && (
        <DeltaIssueColumn
          title="Found by new checks"
          empty=""
          issues={newCheckIssues}
          tone="new"
          note="We added these checks after your last audit, so these problems aren’t new on your site."
        />
      )}
    </section>
  );
}

/** @param {{ brief: any, developerBrief?: string, reportId?: string, proofHistory?: boolean }} props */
export function RemediationBriefPanel({ brief, developerBrief, reportId, proofHistory = true }) {
  const queue = brief.priorityQueue || [];
  const history = brief.proofHistory || {};
  return (
    <section className="remediation-brief-panel" aria-label="Repair brief">
      <div className="section-heading">
        <p className="beta-eyebrow">Repair brief</p>
        <h2>{queue.length ? "Hand it off" : "No priority fixes"}</h2>
        <p>{brief.support?.safeHandoff || "Check each fix against its evidence before you close it."}</p>
      </div>
      <div className="remediation-brief-grid">
        <div className="remediation-next-actions">
          <strong>Next steps</strong>
          <ol>
            {(brief.nextActions || []).map((action) => (
              <li key={action}>{action}</li>
            ))}
          </ol>
        </div>
        {proofHistory && (
          <div className="remediation-proof-history">
            <Metric label="Fixed" value={history.fixedIssues || 0} />
            <Metric label="New" value={history.newIssues || 0} />
            <Metric label="Still open" value={history.persistentIssues || 0} />
          </div>
        )}
      </div>
      {!queue.length && <p className="quiet-note">Nothing queued. Rerun the audit after you change the site.</p>}
      <div className="remediation-brief-actions">
        {developerBrief && (
          <CopyButton className="app-button-secondary" label="Copy developer brief" value={developerBrief} />
        )}
        {reportId && (
          <DownloadLink
            className="app-button-secondary"
            href={`/api/reports/${encodeURIComponent(reportId)}/remediation-brief.json`}
          >
            Download brief (JSON)
          </DownloadLink>
        )}
      </div>
    </section>
  );
}

export function DeltaIssueColumn({ title, empty, issues, tone, note = "" }) {
  return (
    <article className={`report-delta-column ${tone}`}>
      <strong>{title}</strong>
      {note && <p>{note}</p>}
      {issues.slice(0, 5).map((issue) => (
        <div className="report-delta-issue" key={`${issue.title}-${issue.pageUrl}-${issue.severity}`}>
          <span>{issue.severity || "notice"}</span>
          <b>{issue.title}</b>
          <small>{issue.pageLabel || safeHostnameLabel(issue.pageUrl || "")}</small>
        </div>
      ))}
      {!issues.length && <p>{empty}</p>}
    </article>
  );
}
