/** @param {{ values: number[], width?: number, height?: number, bad?: boolean, label?: string, minSpan?: number }} props
 */
export function TrendLine({ values, width = 72, height = 24, bad = false, label, minSpan = 10 }) {
  const clean = values.filter((value) => Number.isFinite(value));
  if (clean.length < 2) return null;
  const middle = (Math.min(...clean) + Math.max(...clean)) / 2;
  const span = Math.max(Math.max(...clean) - Math.min(...clean), minSpan);
  const min = middle - span / 2;
  const points = clean
    .map((value, index) => {
      const x = (index / (clean.length - 1)) * (width - 2) + 1;
      const y = height - 1 - ((value - min) / span) * (height - 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg
      aria-hidden={label ? undefined : true}
      aria-label={label}
      className={`nl-trend${bad ? " nl-trend-bad" : ""}`}
      height={height}
      role={label ? "img" : undefined}
      viewBox={`0 0 ${width} ${height}`}
      width={width}
    >
      <polyline fill="none" points={points} />
    </svg>
  );
}
