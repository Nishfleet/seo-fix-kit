/** @param {{ values: number[], width?: number, height?: number, bad?: boolean, label?: string }} props
 */
export function TrendLine({ values, width = 72, height = 24, bad = false, label }) {
  const clean = values.filter((value) => Number.isFinite(value));
  if (clean.length < 2) return null;
  const min = Math.min(...clean);
  const max = Math.max(...clean);
  const span = max - min || 1;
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
