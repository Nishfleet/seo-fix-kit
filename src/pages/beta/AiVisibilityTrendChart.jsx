import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { PROVIDER_LABELS } from "../../../shared/ai-visibility.js";
import { trendSeries } from "../../../shared/ai-visibility-trend.js";
import { notesBetween, siteKey, sparkPosition } from "../../../shared/chart-notes.js";
import { apiErrorMessage, apiRequest } from "../../api.js";
import { AddNoteForm, NoteMarkers, NotesList } from "../../components/ChartNotes.jsx";
import { TableExport } from "../../components/TableExport.jsx";
import { useChartWidth } from "../../lib/use-chart-width.js";
import "./ai-visibility-trend.css";
import { forCount } from "../../../shared/for-count.js";
import { useViewFilter } from "../../lib/use-view-filter.js";
import { toast } from "../../lib/toast.js";

const HEIGHT = 200;
const PAD = { top: 12, right: 12, bottom: 24, left: 36 };
const METRICS = [
  { key: "mentionRate", label: "Named" },
  { key: "citationRate", label: "Cited" },
  { key: "share", label: "Share of voice" }
];

const notesPath = (host) => `/api/sites/${encodeURIComponent(host)}/notes`;

async function loadNotes(host) {
  const { ok, payload } = await apiRequest(notesPath(host));
  if (!ok || !payload.ok) throw new Error(apiErrorMessage(payload, "Notes didn’t load."));
  return payload.notes || [];
}

const day = (point) => String(point.at || "").slice(0, 10);
const shortDate = (value) =>
  new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" }).format(
    new Date(`${value}T12:00:00Z`)
  );

const modelChangeText = (shifts) =>
  `Model change: ${shifts.map((shift) => `${PROVIDER_LABELS[shift.provider] || shift.provider} ${shift.from} to ${shift.to}`).join(", ")}`;

function linePath(values, x, y) {
  let path = "";
  let open = false;
  values.forEach((value, index) => {
    if (value == null) {
      open = false;
      return;
    }
    path += `${open ? "L" : "M"}${x(index).toFixed(1)},${y(value).toFixed(1)}`;
    open = true;
  });
  return path;
}

export default function AiVisibilityTrendChart({ trend, site }) {
  const [metric, setMetric] = useViewFilter(
    "trend",
    "mentionRate",
    METRICS.map((row) => row.key)
  );
  const [hover, setHover] = useState(-1);
  const host = siteKey(site.host);
  const client = useQueryClient();
  const key = ["site-notes", host];
  const query = useQuery({ queryKey: key, queryFn: () => loadNotes(host), enabled: Boolean(host), retry: false });
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const { ref: plotRef, width: WIDTH } = useChartWidth();
  const series = trendSeries(trend, metric, { brand: site.brand?.name || "You", competitors: site.competitors || [] });
  const days = trend.map(day);
  const notes = notesBetween(query.data || [], days[0], days.at(-1));
  const top = Math.max(10, ...series.flatMap((row) => row.values.filter((value) => value != null)));
  const ceiling = Math.min(100, Math.ceil(top / 10) * 10);
  const plotW = WIDTH - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const x = (index) => PAD.left + (trend.length > 1 ? (index * plotW) / (trend.length - 1) : plotW / 2);
  const y = (value) => PAD.top + plotH * (1 - value / ceiling);
  const ticks = [0, ceiling / 2, ceiling];
  const label = METRICS.find((row) => row.key === metric).label;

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
    <div className="aiv-trend trend-chart">
      <div className="aiv-trend-head">
        <h3>Over time</h3>
        <div className="severity-filter" role="group" aria-label="Metric">
          {METRICS.map((row) => (
            <button
              aria-pressed={row.key === metric}
              data-tone="all"
              key={row.key}
              onClick={() => setMetric(row.key)}
              type="button"
            >
              {row.label}
            </button>
          ))}
        </div>
      </div>
      {series.length === 0 ? (
        <p className="quiet-note">Engine detail starts with your next check.</p>
      ) : (
        <>
          <ul className="aiv-trend-legend">
            {series.map((row, index) => (
              <li key={row.key} style={{ "--swatch": `var(--series-${index + 1})` }}>
                {row.own ? <strong>{row.label}</strong> : row.label}
              </li>
            ))}
          </ul>
          <div className="trend-chart-plot" ref={plotRef}>
            <svg
              aria-label={forCount(
                days.length,
                `${label} by ${metric === "share" ? "brand" : "engine"}, 1 check`,
                `${label} by ${metric === "share" ? "brand" : "engine"}, ${days.length} checks`
              )}
              className="aiv-trend-svg"
              onMouseLeave={() => setHover(-1)}
              role="img"
              viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            >
              {ticks.map((tick) => (
                <g className="aiv-trend-grid" key={tick}>
                  <line x1={PAD.left} x2={WIDTH - PAD.right} y1={y(tick)} y2={y(tick)} />
                  <text x={PAD.left - 6} y={y(tick) + 4}>
                    {tick}%
                  </text>
                </g>
              ))}
              {[0, trend.length - 1].map((index) => (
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
              {trend.map((point, index) =>
                point.shifts?.length ? (
                  <g className="aiv-trend-model" key={`model-${point.at}`}>
                    <title>{modelChangeText(point.shifts)}</title>
                    <line x1={x(index)} x2={x(index)} y1={PAD.top} y2={PAD.top + plotH} />
                    <text textAnchor="middle" x={x(index)} y={PAD.top - 2}>
                      Model
                    </text>
                  </g>
                ) : null
              )}
              {hover >= 0 && (
                <line className="aiv-trend-cross" x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + plotH} />
              )}
              {series.map((row, index) => (
                <g key={row.key} style={{ "--stroke": `var(--series-${index + 1})` }}>
                  <path
                    className={row.own ? "aiv-trend-line is-own" : "aiv-trend-line"}
                    d={linePath(row.values, x, y)}
                  />
                  {row.values.map((value, at) =>
                    value == null || (at !== hover && at !== trend.length - 1) ? null : (
                      <circle className="aiv-trend-dot" cx={x(at)} cy={y(value)} key={at} r="4" />
                    )
                  )}
                </g>
              ))}
              {trend.map((point, index) => (
                <rect
                  className="aiv-trend-hit"
                  height={plotH}
                  key={point.at}
                  onMouseEnter={() => setHover(index)}
                  width={trend.length > 1 ? plotW / (trend.length - 1) : plotW}
                  x={x(index) - (trend.length > 1 ? plotW / (trend.length - 1) / 2 : plotW / 2)}
                  y={PAD.top}
                />
              ))}
            </svg>
            {hover >= 0 && (
              <div
                className={`aiv-trend-tip${x(hover) > WIDTH * 0.6 ? " is-end" : ""}`}
                style={{ left: `${((x(hover) / WIDTH) * 100).toFixed(2)}%` }}
              >
                <small>{shortDate(days[hover])}</small>
                {trend[hover].shifts?.length > 0 && <em>{modelChangeText(trend[hover].shifts)}</em>}
                {series.map((row, index) => (
                  <span key={row.key} style={{ "--swatch": `var(--series-${index + 1})` }}>
                    {row.label} <b>{row.values[hover] == null ? "–" : `${row.values[hover]}%`}</b>
                  </span>
                ))}
              </div>
            )}
            <NoteMarkers
              notes={notes}
              positionOf={(note) => {
                const position = sparkPosition(
                  note.day,
                  trend.map((point) => ({ createdAt: point.at }))
                );
                return (PAD.left + position * plotW) / WIDTH;
              }}
            />
          </div>
          <table className="visually-hidden">
            <caption>{label} by check</caption>
            <thead>
              <tr>
                <th scope="col">Check</th>
                {series.map((row) => (
                  <th key={row.key} scope="col">
                    {row.label}
                  </th>
                ))}
                <th scope="col">Note</th>
              </tr>
            </thead>
            <tbody>
              {trend.map((point, index) => (
                <tr key={point.at}>
                  <th scope="row">{days[index]}</th>
                  {series.map((row) => (
                    <td key={row.key}>{row.values[index] == null ? "–" : `${row.values[index]}%`}</td>
                  ))}
                  <td>{point.shifts?.length ? modelChangeText(point.shifts) : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <TableExport
            filename={`ai-visibility-${metric}`}
            label={`${label.toLowerCase()} over time`}
            rows={[
              ["Check", ...series.map((row) => row.label)],
              ...trend.map((point, index) => [days[index], ...series.map((row) => row.values[index] ?? "")])
            ]}
          />
        </>
      )}
      <NotesList deleting={busy} notes={notes} onDelete={query.data ? remove : null} />
      {query.isSuccess && <AddNoteForm busy={busy === "add"} error={error} onAdd={add} />}
    </div>
  );
}
