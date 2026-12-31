import { Fragment, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "../../api.js";
import { Card, EmptyState, EmptyVisual, LoadingState } from "../../components/look/Look.jsx";
import { ScoreChart } from "../../components/look/ScoreChart.jsx";
import { formatCount } from "../../lib/format.js";
import { shortDate } from "../../lib/look-date.js";
import { TableExportMenu } from "./TableExportMenu.jsx";
import { scoreStepsQuery } from "./report-view-queries.js";
import { forCount } from "../../../shared/for-count.js";

const signed = (value) => (value == null ? "–" : value === 0 ? "0" : `${value > 0 ? "+" : "−"}${Math.abs(value)}`);
const count = (value) => (value == null ? "–" : formatCount(value));

function fallbackSteps(options, score, scannedAt) {
  const earlier = options
    .filter((option) => Number.isFinite(option.score) && String(option.createdAt) < String(scannedAt || "9999"))
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  const rows = [...earlier, ...(Number.isFinite(score) ? [{ id: "now", createdAt: scannedAt || "", score }] : [])];
  return rows.map((row, index) => ({
    id: row.id,
    createdAt: row.createdAt,
    score: row.score,
    change: index > 0 ? row.score - rows[index - 1].score : null,
    open: null,
    fixedCount: null,
    newCount: null,
    pagesFixed: null,
    pagesNew: null,
    fixed: [],
    new: [],
    changed: [],
    changedCount: 0
  }));
}

const pagesWord = (value) => `${formatCount(value)} ${value === 1 ? "page" : "pages"}`;

function pageNote(step) {
  const parts = [];
  if (step.pagesFixed) parts.push(`${formatCount(step.pagesFixed)} page ${step.pagesFixed === 1 ? "fix" : "fixes"}`);
  if (step.pagesNew) parts.push(`${formatCount(step.pagesNew)} new on pages`);
  if (parts.length) return parts.join(", ");
  return step.change && step.pagesFixed === 0 ? "No change on any page" : "";
}

function phoneNote(step) {
  const parts = [];
  if (step.fixedCount !== null) parts.push(`${formatCount(step.fixedCount)} fixed`);
  if (step.newCount !== null) parts.push(`${formatCount(step.newCount)} new`);
  if (step.open !== null) parts.push(`${formatCount(step.open)} open`);
  return parts.join(" · ");
}

function ChangedList({ items, total }) {
  if (!total) return null;
  return (
    <div className="rnl-check-list">
      <h4>
        Fewer or more pages affected <span>{formatCount(total)}</span>
      </h4>
      <ul>
        {items.map((item) => (
          <li className={item.severity} key={item.title}>
            <i aria-hidden="true" />
            {item.title}
            <span className="rnl-check-pages">
              {formatCount(item.before)} → {pagesWord(item.now)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TitleList({ heading, items, total }) {
  if (!total) return null;
  return (
    <div className="rnl-check-list">
      <h4>
        {heading} <span>{formatCount(total)}</span>
      </h4>
      <ul>
        {items.map((item) => (
          <li className={item.severity} key={item.title}>
            <i aria-hidden="true" />
            {item.title}
          </li>
        ))}
      </ul>
      {total > items.length && <p className="nl-caption">{`and ${formatCount(total - items.length)} more`}</p>}
    </div>
  );
}

/** @param {{ reportId: string, score: number, scannedAt?: string }} props
 */
export function ScoreHistory({ reportId, score, scannedAt }) {
  const [open, setOpen] = useState("");
  const history = useQuery({ ...scoreStepsQuery(reportId), enabled: Boolean(reportId) });
  const options = useQuery({
    queryKey: ["report", reportId, "compare"],
    queryFn: () => apiFetch(`/api/reports/${encodeURIComponent(reportId)}/compare`),
    enabled: Boolean(reportId) && history.isError,
    retry: false
  });
  if (reportId && (history.isPending || (history.isError && options.isPending)))
    return <LoadingState label="Loading score history" minHeight={260} />;
  const steps = history.data?.steps || fallbackSteps(options.data?.options || [], score, scannedAt);
  const scored = steps.filter((step) => Number.isFinite(step.score));
  if (scored.length < 2)
    return (
      <EmptyState
        minHeight={200}
        text="This is the first check of this site. Check again later to see the score over time."
        title="No history yet"
        visual={<EmptyVisual kind="chart" />}
      />
    );
  const points = scored.map((step) => ({
    label: step.createdAt ? shortDate(step.createdAt) : "Now",
    value: Number(step.score)
  }));
  const change = points[points.length - 1].value - points[0].value;
  const newestFirst = [...steps].reverse();
  const exportRows = [
    ["Date", "Score", "Change", "Fixed", "New", "Still open"],
    ...newestFirst.map((step) => [
      step.createdAt ? step.createdAt.slice(0, 10) : "",
      step.score ?? "",
      step.change ?? "",
      step.fixedCount ?? "",
      step.newCount ?? "",
      step.open ?? ""
    ])
  ];
  return (
    <Card
      action={<TableExportMenu filename="score-history" label="checks" rows={exportRows} />}
      className="rnl-history"
      title={
        <>
          {forCount(points.length, "Score over 1 check", `Score over ${points.length} checks`)}{" "}
          <span className="rnl-history-change">
            {change === 0 ? "no change" : `${signed(change)} since ${points[0].label}`}
          </span>
        </>
      }
    >
      <ScoreChart height={160} label="Score at each check" points={points} scale />
      <table className="nl-table rnl-checks">
        <caption className="sr-only">Each check of this site, newest first</caption>
        <thead>
          <tr>
            <th scope="col">Date</th>
            <th className="nl-num" scope="col">
              Score
            </th>
            <th className="nl-num" scope="col">
              Change
            </th>
            <th className="nl-num rnl-check-wide" scope="col">
              Problems fixed
            </th>
            <th className="nl-num rnl-check-wide" scope="col">
              New problems
            </th>
            <th className="nl-num rnl-check-wide" scope="col">
              Still open
            </th>
          </tr>
        </thead>
        <tbody>
          {newestFirst.map((step) => {
            const opens = Boolean(step.fixedCount || step.newCount || step.changedCount);
            const expanded = open === step.id;
            const date = step.createdAt ? shortDate(step.createdAt) : "Now";
            const note = pageNote(step);
            const label = (
              <>
                <span className="rnl-check-when">
                  {date}
                  {step.id === reportId && <span className="rnl-check-this"> · this report</span>}
                </span>
                {note && <span className="rnl-check-note">{note}</span>}
                {phoneNote(step) && <span className="rnl-check-note rnl-check-phone">{phoneNote(step)}</span>}
              </>
            );
            return (
              <Fragment key={step.id}>
                <tr aria-current={expanded ? "true" : undefined}>
                  <th scope="row">
                    {opens ? (
                      <button
                        aria-controls={`check-${step.id}`}
                        aria-expanded={expanded}
                        className="rnl-check-toggle"
                        onClick={() => setOpen(expanded ? "" : step.id)}
                        type="button"
                      >
                        <span aria-hidden="true" className="rnl-check-caret" />
                        <span className="rnl-check-label">{label}</span>
                      </button>
                    ) : (
                      <span className="rnl-check-date rnl-check-label">{label}</span>
                    )}
                  </th>
                  <td className="nl-num">{step.score ?? "–"}</td>
                  <td className="nl-num">{signed(step.change)}</td>
                  <td className="nl-num rnl-check-wide">{count(step.fixedCount)}</td>
                  <td className="nl-num rnl-check-wide">{count(step.newCount)}</td>
                  <td className="nl-num rnl-check-wide">{count(step.open)}</td>
                </tr>
                {expanded && (
                  <tr className="rnl-check-detail" id={`check-${step.id}`}>
                    <td colSpan={6}>
                      <TitleList heading="Fixed everywhere" items={step.fixed} total={step.fixedCount} />
                      <TitleList heading="New" items={step.new} total={step.newCount} />
                      <ChangedList items={step.changed || []} total={step.changedCount || 0} />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}
