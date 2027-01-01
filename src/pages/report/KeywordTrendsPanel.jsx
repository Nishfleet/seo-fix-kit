import "./keyword-trends.css";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { monthLabel, TREND_MAX_KEYWORDS, TREND_RANGES, TREND_SOURCE_LABELS } from "../../../shared/keyword-trends.js";
import { formatCount } from "../../lib/format.js";
import StatusMessage from "../../StatusMessage.jsx";
import { keywordTrendsQuery } from "./report-view-queries.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { forCount } from "../../../shared/for-count.js";
import { useViewFilter } from "../../lib/use-view-filter.js";

const COLORS = [1, 2, 3, 4, 5].map((n) => `var(--series-${n})`);
const WIDTH = 720;
const HEIGHT = 260;
const PAD = { top: 16, right: 120, bottom: 28, left: 40 };
const MEASURES = [
  { key: "interest", label: "Search interest" },
  { key: "position", label: "Your position" }
];

const plotWidth = WIDTH - PAD.left - PAD.right;
const plotHeight = HEIGHT - PAD.top - PAD.bottom;

function assignSlots(keywords, previous) {
  const slots = new Map();
  for (const keyword of keywords) if (previous.has(keyword)) slots.set(keyword, previous.get(keyword));
  for (const keyword of keywords) {
    if (slots.has(keyword)) continue;
    const used = new Set(slots.values());
    slots.set(
      keyword,
      COLORS.findIndex((_, index) => !used.has(index))
    );
  }
  return slots;
}

function scaleFor(measure, series) {
  if (measure === "interest") return { min: 0, max: 100, ticks: [0, 25, 50, 75, 100], invert: false };
  const worst = Math.max(10, ...series.flatMap((row) => row.position.filter(Boolean)));
  const max = Math.ceil(worst / 10) * 10;
  const shares = max >= 40 ? [0.25, 0.5, 0.75, 1] : [0.5, 1];
  return { min: 1, max, ticks: [1, ...shares.map((share) => Math.round(max * share))], invert: true };
}

function lineRuns(values, bridgeGaps) {
  const runs = [];
  let current = [];
  values.forEach((value, index) => {
    if (value !== null) current.push(index);
    else if (!bridgeGaps && current.length) {
      runs.push(current);
      current = [];
    }
  });
  if (current.length) runs.push(current);
  return runs;
}

function lastPoint(values) {
  for (let index = values.length - 1; index >= 0; index -= 1) if (values[index] !== null) return index;
  return -1;
}

const describe = (measure, row, index) => {
  const value = row[measure][index];
  if (value === null) return "no data";
  if (measure === "position") return `#${value}`;
  return forCount(row.volume[index], `${value} (1 search)`, `${value} (${formatCount(row.volume[index])} searches)`);
};

function TrendChart({ trends, measure, slots }) {
  const [active, setActive] = useState(null);
  const svg = useRef(null);
  const { months, series } = trends;
  const scale = scaleFor(measure, series);
  const x = (index) => PAD.left + (months.length < 2 ? plotWidth / 2 : (index * plotWidth) / (months.length - 1));
  const y = (value) => {
    const share = (value - scale.min) / (scale.max - scale.min || 1);
    return PAD.top + plotHeight * (scale.invert ? share : 1 - share);
  };
  const labelled = series.length <= 4;
  const ends = series
    .map((row) => ({ row, index: lastPoint(row[measure]) }))
    .filter((end) => end.index >= 0)
    .map((end) => ({ ...end, y: y(end.row[measure][end.index]) }))
    .sort((a, b) => a.y - b.y);
  for (let index = 1; index < ends.length; index += 1) ends[index].y = Math.max(ends[index].y, ends[index - 1].y + 14);
  const januaries = months.map((month, index) => ({ month, index })).filter(({ month }) => month.endsWith("-01"));
  const yearTicks =
    !januaries.length || januaries[0].index >= 6 ? [{ month: months[0], index: 0 }, ...januaries] : januaries;
  const step = Math.max(1, Math.ceil(yearTicks.length / 8));

  function pick(clientX) {
    const box = svg.current?.getBoundingClientRect();
    if (!box?.width || !months.length) return;
    const local = ((clientX - box.left) / box.width) * WIDTH;
    const ratio = months.length < 2 ? 0 : (local - PAD.left) / plotWidth;
    setActive(Math.max(0, Math.min(months.length - 1, Math.round(ratio * (months.length - 1)))));
  }

  function onKey(event) {
    const moves = { ArrowLeft: -1, ArrowRight: 1, Home: -Infinity, End: Infinity };
    if (!(event.key in moves)) return;
    event.preventDefault();
    const start = active ?? months.length - 1;
    setActive(Math.max(0, Math.min(months.length - 1, start + moves[event.key])));
  }

  const tipLeft = active === null ? 0 : (x(active) / WIDTH) * 100;
  return (
    <div className="keyword-trends-plot">
      <svg
        aria-label={`${MEASURES.find((row) => row.key === measure).label} by month for ${series.map((row) => row.keyword).join(", ")}. Use the arrow keys to read each month.`}
        onBlur={() => setActive(null)}
        onKeyDown={onKey}
        onPointerLeave={() => setActive(null)}
        onPointerMove={(event) => pick(event.clientX)}
        ref={svg}
        role="img"
        tabIndex={0}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      >
        {scale.ticks.map((tick) => (
          <g className="keyword-trends-grid" key={tick}>
            <line x1={PAD.left} x2={PAD.left + plotWidth} y1={y(tick)} y2={y(tick)} />
            <text x={PAD.left - 8} y={y(tick) + 4}>
              {measure === "position" ? <>#{tick}</> : tick}
            </text>
          </g>
        ))}
        {yearTicks
          .filter((_, index) => index % step === 0)
          .map(({ month, index }) => (
            <text className="keyword-trends-axis" key={month} x={x(index)} y={HEIGHT - 8}>
              {index === 0 && !month.endsWith("-01") ? monthLabel(month) : month.slice(0, 4)}
            </text>
          ))}
        {active !== null && (
          <line
            className="keyword-trends-crosshair"
            x1={x(active)}
            x2={x(active)}
            y1={PAD.top}
            y2={PAD.top + plotHeight}
          />
        )}
        {series.map((row) =>
          lineRuns(row[measure], measure === "position").map((run) =>
            run.length === 1 ? (
              <circle
                cx={x(run[0])}
                cy={y(row[measure][run[0]])}
                style={{ fill: COLORS[slots.get(row.keyword)] }}
                key={`${row.keyword}-${run[0]}`}
                r="3"
              />
            ) : (
              <path
                className="keyword-trends-line"
                d={`M${run.map((index) => `${x(index)},${y(row[measure][index])}`).join("L")}`}
                key={`${row.keyword}-${run[0]}`}
                style={{ stroke: COLORS[slots.get(row.keyword)] }}
              />
            )
          )
        )}
        {active !== null &&
          series.map((row) =>
            row[measure][active] === null ? null : (
              <circle
                className="keyword-trends-dot"
                cx={x(active)}
                cy={y(row[measure][active])}
                style={{ fill: COLORS[slots.get(row.keyword)] }}
                key={row.keyword}
                r="4"
              />
            )
          )}
        {labelled &&
          ends.map((end) => (
            <text className="keyword-trends-label" key={end.row.keyword} x={x(end.index) + 8} y={end.y + 4}>
              {end.row.keyword.length > 16 ? <>{end.row.keyword.slice(0, 15)}…</> : end.row.keyword}
            </text>
          ))}
      </svg>
      {active !== null && (
        <div
          className="keyword-trends-tip"
          role="status"
          style={{ left: `${tipLeft}%`, transform: `translateX(${tipLeft > 60 ? "-105%" : "5%"})` }}
        >
          <strong>{monthLabel(months[active])}</strong>
          {series.map((row) => (
            <span key={row.keyword}>
              <i style={{ background: COLORS[slots.get(row.keyword)] }} />
              {row.keyword}: {describe(measure, row, active)}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function TrendTable({ trends }) {
  return (
    <details className="keyword-trends-table">
      <summary>Show as a table</summary>
      <div className="scroll-x">
        <table className="log-bots">
          <caption>Monthly searches and your average position</caption>
          <thead>
            <tr>
              <th scope="col">Month</th>
              {trends.series.map((row) => (
                <th key={row.keyword} scope="col">
                  {row.keyword}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {trends.months
              .map((month, index) => ({ month, index }))
              .reverse()
              .map(({ month, index }) => (
                <tr key={month}>
                  <th scope="row">{monthLabel(month)}</th>
                  {trends.series.map((row) => (
                    <td key={row.keyword}>
                      {row.volume[index] === null ? "–" : formatCount(row.volume[index])}
                      {row.position[index] !== null && <> · #{row.position[index]}</>}
                    </td>
                  ))}
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function change(value) {
  if (value === null) return "Not enough history for a year-on-year change";
  if (value === 0) return "Flat on last year";
  return `${value > 0 ? "Up" : "Down"} ${Math.abs(value)}% on last year`;
}

export default function KeywordTrendsPanel({ reportId }) {
  const [picked, setPicked] = useViewFilter("demand-keywords", "");
  const [years, setYears] = useViewFilter(
    "demand-years",
    "0",
    TREND_RANGES.map((row) => String(row.years))
  );
  const [measure, setMeasure] = useViewFilter(
    "demand-measure",
    "interest",
    MEASURES.map((row) => row.key)
  );
  const query = { keywords: picked ? picked.split("\n") : [], years: Number(years) };
  const loaded = useQuery({ ...keywordTrendsQuery(reportId, query), placeholderData: keepPreviousData });
  const [shown, setShown] = useState({ trends: null, slots: new Map() });
  if (loaded.data && loaded.data !== shown.trends)
    setShown({ trends: loaded.data, slots: assignSlots(loaded.data.keywords || [], shown.slots) });

  const { trends, slots } = shown;
  if (!trends?.choices?.length) return null;
  const failure = loaded.isError ? loaded.error.message : "";
  const chosen = new Set(trends.keywords);

  function toggle(keyword) {
    const next = chosen.has(keyword)
      ? trends.keywords.filter((item) => item !== keyword)
      : [...trends.keywords, keyword].slice(0, TREND_MAX_KEYWORDS);
    if (next.length) setPicked(next.join("\n"));
  }

  const ranked = trends.series.some((row) => row.position.some((value) => value !== null));
  return (
    <section className="keyword-trends-panel" aria-labelledby="keyword-trends-title">
      <div className="section-heading">
        <p className="beta-eyebrow">Search demand · {trends.market}</p>
        <h2 id="keyword-trends-title">How demand for your keywords moves</h2>
        <p>
          Built from the monthly searches we have stored for you, kept even after the data providers drop old months.
          100 is the busiest month of the keywords you pick. No extra data cost.
        </p>
      </div>
      {failure && <StatusMessage tone="error">{failure}</StatusMessage>}
      <div className="keyword-trends-controls">
        <div className="severity-filter" role="group" aria-label="What to chart">
          {MEASURES.map((row) => (
            <BusyButton
              aria-pressed={measure === row.key}
              data-tone="all"
              disabled={row.key === "position" && !ranked}
              key={row.key}
              onClick={() => setMeasure(row.key)}
              type="button"
            >
              {row.label}
            </BusyButton>
          ))}
        </div>
        <div className="severity-filter" role="group" aria-label="Time range">
          {TREND_RANGES.map((row) => (
            <button
              aria-pressed={query.years === row.years}
              data-tone="all"
              key={row.years}
              onClick={() => setYears(String(row.years))}
              type="button"
            >
              {row.label}
            </button>
          ))}
        </div>
      </div>
      <div
        className="severity-filter keyword-trends-chips"
        role="group"
        aria-label={`Keywords, up to ${TREND_MAX_KEYWORDS}`}
      >
        {trends.choices.map((keyword) => (
          <BusyButton
            aria-pressed={chosen.has(keyword)}
            data-tone={chosen.has(keyword) ? "series" : "all"}
            disabled={!chosen.has(keyword) && trends.keywords.length >= TREND_MAX_KEYWORDS}
            key={keyword}
            onClick={() => toggle(keyword)}
            style={chosen.has(keyword) ? { "--tone": COLORS[slots.get(keyword)] } : undefined}
            type="button"
          >
            {keyword}
          </BusyButton>
        ))}
      </div>
      {trends.status === "ready" && trends.series.some((row) => row.monthsOfData > 0) ? (
        <>
          <TrendChart
            measure={measure === "position" && !ranked ? "interest" : measure}
            slots={slots}
            trends={trends}
          />
          <ul className="keyword-trends-summary">
            {trends.series.map((row) => (
              <li key={row.keyword}>
                <i style={{ background: COLORS[slots.get(row.keyword)] }} />
                <strong>{row.keyword}</strong>
                <span>
                  {change(row.yearOverYear)}
                  {row.peakMonth ? <>. Busiest in {row.peakMonth}</> : ""}. {formatCount(row.monthsOfData)}{" "}
                  {forCount(row.monthsOfData, "month", "months")} stored
                  {row.source && TREND_SOURCE_LABELS[row.source] ? <>, from {TREND_SOURCE_LABELS[row.source]}</> : ""}.
                </span>
              </li>
            ))}
          </ul>
          <TrendTable trends={trends} />
        </>
      ) : (
        <p className="quiet-note">
          No monthly searches stored for these keywords yet. They fill in after the next keyword volume check.
        </p>
      )}
    </section>
  );
}
