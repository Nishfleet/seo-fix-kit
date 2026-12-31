import { StatusLabel } from "../../components/look/Look.jsx";
import { repairStatusLabel } from "../../lib/labels.js";

/** @type {Record<string, "good" | "warning" | "bad" | "neutral">} the tone of each repair status: in hand is amber,
 *   applied or fixed is green, regressed is red, and open or ignored stays neutral */
const STATUS_TONES = {
  in_progress: "warning",
  drafted: "warning",
  approved: "warning",
  applied: "good",
  fixed: "good",
  regressed: "bad"
};

/** @param {{ status: string }} props a row's repair status in the new look, the same colour wherever it shows; the
 *   board's loading rows draw the same element, so a row arriving keeps the height its loading shape held */
export function RowStatus({ status }) {
  return (
    <StatusLabel className={`status-pill ${status}`} tone={STATUS_TONES[status]}>
      {repairStatusLabel(status)}
    </StatusLabel>
  );
}
