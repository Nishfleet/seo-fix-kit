import { staleLine } from "../../lib/stale-line.js";

/** @description The new look's inline notice: one bordered line of text with its action at the end, used for stale
 * figures and for notes about how far to trust a result.
 * @param {{ children: import("react").ReactNode, action?: import("react").ReactNode, role?: string, className?: string }} props */
export function InlineNotice({ children, action = null, role = "status", className = "" }) {
  return (
    <div className={`nl-notice ${className}`.trim()} role={role}>
      <p>{children}</p>
      {action}
    </div>
  );
}

/** @param {{ at: number, onRetry?: () => unknown }} props */
export function StaleNotice({ at, onRetry }) {
  return (
    <InlineNotice
      action={
        onRetry && (
          <button className="app-button-secondary" onClick={() => onRetry()} type="button">
            Try again
          </button>
        )
      }
      className="nl-stale"
    >
      {staleLine(at)}
    </InlineNotice>
  );
}
