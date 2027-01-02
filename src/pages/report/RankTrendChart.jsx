import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { googleNotes, notesBetween, siteKey, sparkPosition } from "../../../shared/chart-notes.js";
import { GOOGLE_UPDATES } from "../../../shared/google-updates.js";
import { apiErrorMessage, apiRequest } from "../../api.js";
import { AddNoteForm, NoteMarkers, NotesList, UpcomingUpdates } from "../../components/ChartNotes.jsx";
import { TableExport } from "../../components/TableExport.jsx";
import { useChartWidth } from "../../lib/use-chart-width.js";
import "../beta/ai-visibility-trend.css";
import { forCount } from "../../../shared/for-count.js";
import { useViewFilter } from "../../lib/use-view-filter.js";
import { toast } from "../../lib/toast.js";

const HEIGHT = 200;
const PAD = { top: 12, right: 12, bottom: 24, left: 36 };
const METRICS = [
  { key: "visibility", label: "Visibility", series: [{ key: "visibility", label: "Visibility" }], unit: "%" },
  { key: "average", label: "Average position", series: [{ key: "average", label: "Average position" }], unit: "" },
  {
    key: "spread",
    label: "Top 3, 10 and 20",
    series: [
      { key: "top3", label: "Top 3" },
      { key: "top10", label: "Top 10" },
      { key: "top20", label: "Top 20" }
    ],
    unit: ""
  }
];

const notesPath = (host) => `/api/sites/${encodeURIComponent(host)}/notes`;

async function loadNotes(host) {
  const { ok, payload } = await apiRequest(notesPath(host));
  if (!ok || !payload.ok) throw new Error(apiErrorMessage(payload, "Notes didn’t load."));
  return payload.notes || [];
}

const shortDate = (value) =>
  new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" }).format(
    new Date(`${value}T12:00:00Z`)
  );

function scale(metric, points) {
  const values = points.flatMap((point) => metric.series.map((row) => point[row.key]));
  if (metric.key === "average") {
    const worst = Math.max(10, Math.ceil(Math.max(...values) / 5) * 5);
    return { low: 1, high: worst, invert: true, ticks: [1, Math.round((1 + worst) / 2), worst] };
  }
  const top = Math.max(metric.key === "visibility" ? 10 : 4, ...values);
  const high = metric.key === "visibility" ? Math.min(100, Math.ceil(top / 10) * 10) : Math.ceil(top / 2) * 2;
  return { low: 0, high, invert: false, ticks: [0, high / 2, high] };
}

export default function RankTrendChart({ points, site }) {
  const [metricKey, setMetricKey] = useViewFilter(
    "rank-measure",
    "visibility",
    METRICS.map((row) => row.key)
  );
  const [hover, setHover] = useState(-1);
  const host = siteKey(site);
  const client = useQueryClient();
  const key = ["site-notes", host];
  const query = useQuery({ queryKey: key, queryFn: () => loadNotes(host), enabled: Boolean(host), retry: false });
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const { ref: plotRef, width: WIDTH } = useChartWidth();
  if (points.length < 2) return null;
  const metric = METRICS.find((row) => row.key === metricKey);
  const days = points.map((point) => point.day);
  const notes = notesBetween(query.data || googleNotes(GOOGLE_UPDATES), days[0], days.at(-1));
  const { low, high, invert, ticks } = scale(metric, points);
  const plotW = WIDTH - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const x = (index) => PAD.left + (index * plotW) / (points.length - 1);
  const y = (value) => {
    const share = (value - low) / (high - low || 1);
    return PAD.top + plotH * (invert ? share : 1 - share);
  };
  const path = (field) =>
    points.map((point, index) => `${index ? "L" : "M"}${x(index).toFixed(1)},${y(point[field]).toFixed(1)}`).join("");
  const show = (value) => `${value}${metric.unit}`;

  async function add(input) {
    setBusy("add");
    setError("");
    const { ok, payload } = await apiRequest(notesPath(host), { method: "POST", body: input });
    setBusy("");
    if (!ok || !payload.ok) {
      setError(apiErrorMessage(payload, "The note wasn’t saved. Try again."));
      return false;
    }
    client.setQueryData(key, (old) => [...(Array.isArray(old) ? old : []), payload.note]);
    return true;
  }

  async function remove(id) {
    setBusy(id);
    const { ok, payload } = await apiRequest(`${notesPath(host)}/${encodeURIComponent(id)}`, { method: "DELETE" });
    setBusy("");
    if (!ok || !payload.ok)
      return toast(apiErrorMessage(payload, "The note wasn’t deleted. Try again."), { tone: "error" });
    client.setQueryData(key, (old) => (Array.isArray(old) ? old : []).filter((note) => note.id !== id));
  }

  return (
    <div className="aiv-trend trend-chart rank-trend">
      <div className="aiv-trend-head">
        <h3>Over time</h3>
        <div className="severity-filter" role="group" aria-label="Ranking measure">
          {METRICS.map((row) => (
            <button
              aria-pressed={row.key === metricKey}
              data-tone="all"
              key={row.key}
              onClick={() => setMetricKey(row.key)}
              type="button"
            >
              {row.label}
            </button>
          ))}
        </div>
      </div>
      {metric.series.length > 1 && (
        <ul className="aiv-trend-legend">
          {metric.series.map((row, index) => (
            <li key={row.key} style={{ "--swatch": `var(--series-${index + 1})` }}>
              {row.label}
            </li>
          ))}
        </ul>
      )}
      <div className="trend-chart-plot" ref={plotRef}>
        <svg
          aria-label={`${metric.label} from ${shortDate(days[0])} to ${shortDate(days.at(-1))}`}
          className="aiv-trend-svg"
          onMouseLeave={() => setHover(-1)}
          role="img"
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        >
          {ticks.map((tick) => (
            <g className="aiv-trend-grid" key={tick}>
              <line x1={PAD.left} x2={WIDTH - PAD.right} y1={y(tick)} y2={y(tick)} />
              <text x={PAD.left - 6} y={y(tick) + 4}>
                {metric.key === "average" ? `#${tick}` : show(tick)}
              </text>
            </g>
          ))}
          {[0, points.length - 1].map((index) => (
            <text
              className="aiv-trend-date"
              key={index}
              textAnchor={index === 0 ? "start" : "end"}
              x={x(index)}
              y={HEIGHT - 6}
            >
              {shortDate(days[index])}
            </text>
          ))}
          {hover >= 0 && (
            <line className="aiv-trend-cross" x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + plotH} />
          )}
          {metric.series.map((row, index) => (
            <g key={row.key} style={{ "--stroke": `var(--series-${index + 1})` }}>
              <path className="aiv-trend-line is-own" d={path(row.key)} />
              {points.map((point, at) =>
                at !== hover && at !== points.length - 1 ? null : (
                  <circle className="aiv-trend-dot" cx={x(at)} cy={y(point[row.key])} key={point.day} r="4" />
                )
              )}
            </g>
          ))}
          {points.map((point, index) => (
            <rect
              className="aiv-trend-hit"
              height={plotH}
              key={point.day}
              onMouseEnter={() => setHover(index)}
              width={plotW / (points.length - 1)}
              x={x(index) - plotW / (points.length - 1) / 2}
              y={PAD.top}
            />
          ))}
        </svg>
        {hover >= 0 && (
          <div
            className={`aiv-trend-tip${x(hover) > WIDTH * 0.6 ? " is-end" : ""}`}
            style={{ left: `${((x(hover) / WIDTH) * 100).toFixed(2)}%` }}
          >
            <small>
              {shortDate(days[hover])} · {points[hover].checked}{" "}
              {forCount(points[hover].checked, "keyword", "keywords")}
            </small>
            {metric.series.map((row, index) => (
              <span key={row.key} style={{ "--swatch": `var(--series-${index + 1})` }}>
                {row.label} <b>{show(points[hover][row.key])}</b>
              </span>
            ))}
          </div>
        )}
        <NoteMarkers
          notes={notes}
          positionOf={(note) =>
            (PAD.left +
              sparkPosition(
                note.day,
                points.map((point) => ({ createdAt: point.day }))
              ) *
                plotW) /
            WIDTH
          }
        />
      </div>
      <table className="visually-hidden">
        <caption>Rankings by day</caption>
        <thead>
          <tr>
            {["Day", "Visibility", "Average position", "Top 3", "Top 10", "Top 20"].map((label) => (
              <th key={label} scope="col">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {points.map((point) => (
            <tr key={point.day}>
              <th scope="row">{point.day}</th>
              <td>{point.visibility}%</td>
              <td>{point.average}</td>
              <td>{point.top3}</td>
              <td>{point.top10}</td>
              <td>{point.top20}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <TableExport
        filename={`${host || "site"}-ranking-trend`}
        label="ranking trend"
        rows={[
          ["Day", "Visibility %", "Average position", "Top 3", "Top 10", "Top 20", "Keywords"],
          ...points.map((point) => [
            point.day,
            point.visibility,
            point.average,
            point.top3,
            point.top10,
            point.top20,
            point.checked
          ])
        ]}
      />
      <NotesList deleting={busy} notes={notes} onDelete={query.data ? remove : null} />
      <UpcomingUpdates notes={query.data || googleNotes(GOOGLE_UPDATES)} />
      {query.isSuccess && <AddNoteForm busy={busy === "add"} error={error} onAdd={add} />}
    </div>
  );
}
