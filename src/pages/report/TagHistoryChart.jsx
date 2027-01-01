import { TableExport } from "../../components/TableExport.jsx";
import { useViewFilter } from "../../lib/use-view-filter.js";

const WIDTH = 560;
const HEIGHT = 160;
const PAD = { top: 10, right: 12, bottom: 22, left: 32 };
const METRICS = [
  { key: "averagePosition", label: "Average position", invert: true },
  { key: "top3", label: "Top 3" },
  { key: "top10", label: "Top 10" },
  { key: "share", label: "Share of clicks", unit: "%" }
];

const shortDate = (value) =>
  new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" }).format(
    new Date(`${value}T12:00:00Z`)
  );

function linePath(points, metric) {
  const values = points.map((point) => point[metric.key]).filter((value) => value !== null && value !== undefined);
  if (!values.length) return { path: "", low: 0, high: 0 };
  const low = metric.invert ? 1 : 0;
  const high = Math.max(metric.invert ? 10 : 1, ...values);
  const x = (index) => PAD.left + (index * (WIDTH - PAD.left - PAD.right)) / Math.max(1, points.length - 1);
  const y = (value) => {
    const ratio = (value - low) / Math.max(1, high - low);
    const plot = HEIGHT - PAD.top - PAD.bottom;
    return PAD.top + (metric.invert ? ratio : 1 - ratio) * plot;
  };
  let path = "";
  points.forEach((point, index) => {
    const value = point[metric.key];
    if (value === null || value === undefined) return;
    path += `${path ? "L" : "M"}${x(index).toFixed(1)} ${y(value).toFixed(1)}`;
  });
  return { path, low, high };
}

export default function TagHistoryChart({ history }) {
  const [tag, setTag] = useViewFilter("history-group", history[0]?.tag || "");
  const [metricKey, setMetricKey] = useViewFilter("history-measure", "averagePosition");
  const row = history.find((item) => item.tag === tag) || history[0];
  const metric = METRICS.find((item) => item.key === metricKey) || METRICS[0];
  if (!row || row.points.length < 2) return null;
  const { path, low, high } = linePath(row.points, metric);
  const last = row.points.at(-1);
  const first = row.points[0];
  return (
    <div className="tag-history">
      <h3>Group history</h3>
      <div className="tag-history-controls">
        <label>
          Group{" "}
          <select onChange={(event) => setTag(event.target.value)} value={row.tag}>
            {history.map((item) => (
              <option key={item.tag} value={item.tag}>
                {item.tag}
              </option>
            ))}
          </select>
        </label>
        <div className="team-sites-toggle" role="radiogroup" aria-label="Measure">
          {METRICS.map((item) => (
            <button
              aria-checked={item.key === metric.key}
              className={item.key === metric.key ? "active" : ""}
              key={item.key}
              onClick={() => setMetricKey(item.key)}
              role="radio"
              type="button"
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>
      <svg
        aria-label={`${metric.label} for ${row.tag} by week, from ${first[metric.key] ?? "none"}${metric.unit || ""} to ${last[metric.key] ?? "none"}${metric.unit || ""}`}
        className="tag-history-chart"
        role="img"
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      >
        <line
          className="tag-history-axis"
          x1={PAD.left}
          x2={WIDTH - PAD.right}
          y1={HEIGHT - PAD.bottom}
          y2={HEIGHT - PAD.bottom}
        />
        <text className="tag-history-label" x={4} y={metric.invert ? PAD.top + 8 : HEIGHT - PAD.bottom}>
          {low}
        </text>
        <text className="tag-history-label" x={4} y={metric.invert ? HEIGHT - PAD.bottom : PAD.top + 8}>
          {high}
          {metric.unit || ""}
        </text>
        <text className="tag-history-label" x={PAD.left} y={HEIGHT - 4}>
          {shortDate(first.week)}
        </text>
        <text className="tag-history-label" textAnchor="end" x={WIDTH - PAD.right} y={HEIGHT - 4}>
          {shortDate(last.week)}
        </text>
        <path className="tag-history-line" d={path} />
      </svg>
      <TableExport
        filename={`group-history-${row.tag}`}
        label="group history"
        rows={[
          ["Week", "Keywords", "Top 3", "Top 10", "Average position", "Share of clicks (%)"],
          ...row.points.map((point) => [
            point.week,
            point.keywords,
            point.top3,
            point.top10,
            point.averagePosition,
            point.share
          ])
        ]}
      />
    </div>
  );
}
