export function Sparkline({ points }) {
  const width = 120;
  const height = 32;
  const scores = points.map((point) => point.score);
  const low = Math.max(0, Math.min(...scores) - 5);
  const high = Math.min(100, Math.max(...scores) + 5);
  const span = Math.max(1, high - low);
  const xy = points.map((point, index) => [
    points.length === 1 ? width / 2 : 3 + (index * (width - 6)) / (points.length - 1),
    3 + (height - 6) * (1 - (point.score - low) / span)
  ]);
  const [lastX, lastY] = xy[xy.length - 1];
  const change = scores[scores.length - 1] - scores[0];
  const tone = change > 0 ? "up" : change < 0 ? "down" : "flat";
  return (
    <svg
      aria-hidden="true"
      className={`progress-spark ${tone}`}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      width={width}
    >
      <polyline fill="none" points={xy.map(([x, y]) => `${x},${y}`).join(" ")} />
      <circle cx={lastX} cy={lastY} r="3" />
    </svg>
  );
}
