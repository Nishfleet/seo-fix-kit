const TONES = new Set(["good", "warning", "bad", "critical", "notice"]);

/** @param {import("react").ReactNode} value */
const isZero = (value) =>
  (typeof value === "number" || typeof value === "string") && /^0\s?%?$/.test(String(value).trim());

/** @param {{ label: import("react").ReactNode, value: import("react").ReactNode, tone?: string }} props
 * tone says what a count above zero means: good, warning, bad (or critical), or notice. A zero reads as empty, whatever
 * its tone, so a row of zero counts stays quiet and the counts that matter stand out.
 */
export function Metric({ label, value, tone }) {
  const empty = isZero(value);
  return (
    <div data-metric={empty ? "empty" : tone && TONES.has(tone) ? tone : "neutral"} data-tone={tone}>
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  );
}
