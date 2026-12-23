import { staleLine } from "../../lib/stale-line.js";

/** @param {{ at: number, onRetry?: () => unknown }} props */
export function StaleNotice({ at, onRetry }) {
  return (
    <div className="nl-stale" role="status">
      <p>{staleLine(at)}</p>
      {onRetry && (
        <button className="app-button-secondary" onClick={() => onRetry()} type="button">
          Try again
        </button>
      )}
    </div>
  );
}
