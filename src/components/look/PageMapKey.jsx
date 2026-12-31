import { perSquareLabel } from "../../lib/crawl-band.js";
import { formatCount } from "../../lib/format.js";
import { legendStates } from "../../lib/map-states.js";

/** @param {{ per: number, counts: Partial<Record<import("../../lib/map-states.js").MapState, number>> | null }} props
 * The one page-map key (the report's section squares and every page map): the scale first, then each state with
 * its square, name and page count. Fixed shows only when a page was fixed. With no counts yet, the names show alone.
 */
export function PageMapKey({ per, counts }) {
  return (
    <div className="nl-map-key">
      <span className="nl-map-key-scale">{perSquareLabel(per)}</span>
      <ul aria-label="Key" className="nl-map-key-list">
        {legendStates(counts || {}).map((state) => (
          <li key={state.key}>
            <i aria-hidden="true" data-tone={state.key} />
            {state.label}{" "}
            {counts && <span className="nl-map-key-count">{formatCount(Number(counts[state.key]) || 0)}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
