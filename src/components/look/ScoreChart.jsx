import { useId, useState } from "react";
import { chartDomain } from "../../lib/chart-domain.js";

function scaleTicks(low, high) {
  const span = Math.max(1, high - low);
  const step = [1, 2, 5, 10, 20, 25, 50].find((size) => span / size <= 4) || 50;
  const ticks = [];
  for (let tick = Math.ceil(low / step) * step; tick <= high; tick += step) ticks.push(tick);
  return ticks;
}

/** @typedef {{ label: string, value: number }} ChartPoint
 */

/** @param {{
 *   label: string,
 *   points: ChartPoint[],
 *   compare?: ChartPoint[],
 *   compareLabel?: string,
 *   seriesLabel?: string,
 *   domain?: [number, number],
 *   height?: number,
 *   formatValue?: (value: number) => string,
 *   scale?: boolean
 * }} props
 */
export function ScoreChart({
  label,
  points,
  compare,
  compareLabel = "Previous period",
  seriesLabel = "Score",
  domain,
  height = 220,
  formatValue = (value) => String(Math.round(value)),
  scale = false
}) {
  const [active, setActive] = useState(/** @type {number | null} */ (null));
  const tableId = useId();
  const count = points.length;
  const values = [...points.map((point) => point.value), ...(compare || []).map((point) => point.value)];
  const [low, high] = chartDomain(values, domain);
  const x = (index, total = count) => (total <= 1 ? 50 : (index / (total - 1)) * 100);
  const y = (value) => 100 - ((value - low) / (high - low || 1)) * 100;
  const line = (series) =>
    series.map((point, index) => `${x(index, series.length).toFixed(2)},${y(point.value).toFixed(2)}`).join(" ");
  if (!count) return null;
  const ticks = scale ? scaleTicks(low, high) : [];
  const pick = (clientX, rect) => {
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    setActive(Math.round(ratio * (count - 1)));
  };
  const onKeyDown = (event) => {
    const last = count - 1;
    const current = active ?? last;
    const moves = { ArrowLeft: current - 1, ArrowRight: current + 1, Home: 0, End: last };
    if (event.key === "Escape") {
      setActive(null);
      return;
    }
    if (!(event.key in moves)) return;
    event.preventDefault();
    setActive(Math.min(last, Math.max(0, moves[/** @type {keyof typeof moves} */ (event.key)])));
  };
  const point = active == null ? null : points[active];
  const previous =
    active == null || !compare ? null : compare[Math.round((active / Math.max(1, count - 1)) * (compare.length - 1))];
  const left = active == null ? 0 : x(active);
  const announce = (index) => {
    const at = points[index];
    const before = compare ? compare[Math.round((index / Math.max(1, count - 1)) * (compare.length - 1))] : null;
    return `${at.label}: ${seriesLabel} ${formatValue(at.value)}${before ? `, ${compareLabel} ${formatValue(before.value)}` : ""}`;
  };
  return (
    <figure className="nl-chart">
      {compare && compare.length > 1 && (
        <figcaption className="nl-chart-legend">
          <span>
            <i aria-hidden="true" className="nl-chart-swatch" />
            {seriesLabel}
          </span>
          <span>
            <i aria-hidden="true" className="nl-chart-swatch nl-chart-swatch-compare" />
            {compareLabel}
          </span>
        </figcaption>
      )}
      <div
        aria-describedby={tableId}
        aria-label={label}
        aria-valuemax={count - 1}
        aria-valuemin={0}
        aria-valuenow={active ?? count - 1}
        aria-valuetext={announce(active ?? count - 1)}
        className={scale ? "nl-chart-plot nl-chart-scaled" : "nl-chart-plot"}
        onBlur={() => setActive(null)}
        onKeyDown={onKeyDown}
        onPointerLeave={() => setActive(null)}
        onPointerMove={(event) => pick(event.clientX, event.currentTarget.getBoundingClientRect())}
        role="slider"
        style={{ height }}
        tabIndex={0}
      >
        {ticks.map((tick) => (
          <span aria-hidden="true" className="nl-chart-grid" key={tick} style={{ top: `${y(tick)}%` }}>
            <span>{formatValue(tick)}</span>
          </span>
        ))}
        {scale &&
          points.map((at, index) => (
            <span
              aria-hidden="true"
              className="nl-chart-mark"
              key={`${at.label}-${index}`}
              style={{ left: `${x(index)}%`, top: `${y(at.value)}%` }}
            />
          ))}
        <svg aria-hidden="true" preserveAspectRatio="none" viewBox="0 0 100 100">
          {compare && compare.length > 1 && (
            <polyline
              className="nl-chart-compare"
              fill="none"
              points={line(compare)}
              vectorEffect="non-scaling-stroke"
            />
          )}
          <polyline className="nl-chart-line" fill="none" points={line(points)} vectorEffect="non-scaling-stroke" />
        </svg>
        {point && (
          <>
            <span aria-hidden="true" className="nl-chart-rule" style={{ left: `${left}%` }} />
            <span aria-hidden="true" className="nl-chart-dot" style={{ left: `${left}%`, top: `${y(point.value)}%` }} />
            <span
              aria-hidden="true"
              className={`nl-chart-tip${left > 70 ? " nl-chart-tip-left" : ""}`}
              style={{ left: `${left}%` }}
            >
              <span className="nl-chart-tip-date">{point.label}</span>
              <span className="nl-chart-tip-row">
                <span>{seriesLabel}</span>
                <strong>{formatValue(point.value)}</strong>
              </span>
              {previous && (
                <span className="nl-chart-tip-row nl-chart-tip-compare">
                  <span>{previous.label}</span>
                  <strong>{formatValue(previous.value)}</strong>
                </span>
              )}
            </span>
          </>
        )}
      </div>
      <div aria-hidden="true" className={scale ? "nl-chart-axis nl-chart-scaled" : "nl-chart-axis"}>
        <span>{points[0].label}</span>
        {count > 1 && <span>{points[count - 1].label}</span>}
      </div>
      <table className="nl-visually-hidden" id={tableId}>
        <caption>{label}</caption>
        <thead>
          <tr>
            <th scope="col">Date</th>
            <th scope="col">{seriesLabel}</th>
          </tr>
        </thead>
        <tbody>
          {points.map((row) => (
            <tr key={row.label}>
              <th scope="row">{row.label}</th>
              <td>{formatValue(row.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
