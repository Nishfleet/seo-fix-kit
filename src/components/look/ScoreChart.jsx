import { useId, useState } from "react";
import { chartDomain, scaleDomain } from "../../lib/chart-domain.js";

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
 *   scale?: boolean,
 *   minSpan?: number,
 *   extremes?: boolean,
 *   overlay?: import("react").ReactNode
 * }} props
 * `extremes` marks the lowest and highest values on a chart with no scale, and shows the latest value when the
 * chart takes keyboard focus. `minSpan` is the smallest value range the plot covers. `overlay` sits over the plot,
 * outside the slider so its own controls stay reachable, and spans the same width: a child placed at a fraction of its
 * width lines up with the point at that fraction of the series.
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
  scale = false,
  minSpan = 0,
  extremes = false,
  overlay = null
}) {
  const [active, setActive] = useState(/** @type {number | null} */ (null));
  const tableId = useId();
  const count = points.length;
  const values = [...points.map((point) => point.value), ...(compare || []).map((point) => point.value)];
  const [rawLow, rawHigh] = chartDomain(values, domain, minSpan);
  const scaled = scale ? scaleDomain(rawLow, rawHigh) : null;
  const [low, high] = scaled ? scaled.domain : [rawLow, rawHigh];
  const x = (index, total = count) => (total <= 1 ? 50 : (index / (total - 1)) * 100);
  const y = (value) => 100 - ((value - low) / (high - low || 1)) * 100;
  const line = (series) =>
    series.map((point, index) => `${x(index, series.length).toFixed(2)},${y(point.value).toFixed(2)}`).join(" ");
  if (!count) return null;
  const ticks = scaled ? scaled.ticks : [];
  const pick = (clientX, rect) => {
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    setActive(Math.round(ratio * (count - 1)));
  };
  const onKeyDown = (event) => {
    const last = count - 1;
    const current = active ?? last;
    const moves = { ArrowLeft: current - 1, ArrowRight: current + 1, Home: 0, End: last };
    if (event.key === "Escape") {
      if (active != null) event.preventDefault();
      setActive(null);
      return;
    }
    if (!(event.key in moves)) return;
    event.preventDefault();
    setActive(Math.min(last, Math.max(0, moves[/** @type {keyof typeof moves} */ (event.key)])));
  };
  const point = active == null ? null : points[active];
  const series = points.map((at) => at.value);
  const highAt = series.indexOf(Math.max(...series));
  const lowAt = series.lastIndexOf(Math.min(...series));
  const edge = (index) => (x(index) < 8 ? " nl-chart-extreme-start" : x(index) > 92 ? " nl-chart-extreme-end" : "");
  const marked = extremes && !point && count > 1 ? [...new Set([highAt, lowAt])] : [];
  const previous =
    active == null || !compare ? null : compare[Math.round((active / Math.max(1, count - 1)) * (compare.length - 1))];
  const left = active == null ? 0 : x(active);
  const announce = (index) => {
    const at = points[index];
    const before = compare ? compare[Math.round((index / Math.max(1, count - 1)) * (compare.length - 1))] : null;
    return `${at.label}: ${seriesLabel} ${formatValue(at.value)}${before ? `, ${compareLabel} ${formatValue(before.value)}` : ""}`;
  };
  const plot = (
    <div
      aria-describedby={tableId}
      aria-label={label}
      aria-valuemax={count - 1}
      aria-valuemin={0}
      aria-valuenow={active ?? count - 1}
      aria-valuetext={announce(active ?? count - 1)}
      className={scale ? "nl-chart-plot nl-chart-scaled" : "nl-chart-plot"}
      onBlur={() => setActive(null)}
      onFocus={(event) => {
        if (extremes && event.currentTarget.matches(":focus-visible")) setActive(count - 1);
      }}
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
          <polyline className="nl-chart-compare" fill="none" points={line(compare)} vectorEffect="non-scaling-stroke" />
        )}
        {count > 1 && <polygon className="nl-chart-area" points={`0,100 ${line(points)} 100,100`} />}
        <polyline className="nl-chart-line" fill="none" points={line(points)} vectorEffect="non-scaling-stroke" />
      </svg>
      {marked.map((index) => (
        <span
          aria-hidden="true"
          className={`nl-chart-extreme${index === highAt ? " nl-chart-extreme-high" : ""}${edge(index)}`}
          key={index}
          style={{ left: `${x(index)}%`, top: `${y(points[index].value)}%` }}
        >
          {formatValue(points[index].value)}
        </span>
      ))}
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
  );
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
      {overlay ? (
        <div className="nl-chart-overlaid">
          {plot}
          <div className={scale ? "nl-chart-overlay nl-chart-scaled" : "nl-chart-overlay"}>{overlay}</div>
        </div>
      ) : (
        plot
      )}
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
