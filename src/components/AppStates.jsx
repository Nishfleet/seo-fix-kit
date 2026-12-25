import { loadErrorText } from "../lib/load-error.js";
import { Icon } from "./Icon.jsx";

export function SkeletonRows({ rows = 3, label = "Loading" }) {
  return (
    <div className="app-skeleton" role="status" aria-label={label}>
      {Array.from({ length: rows }, (_, index) => (
        <span key={index} />
      ))}
    </div>
  );
}

/** @description New-look placeholders shaped like the cards a page will draw: one card per entry, each with a heading
 * bar and that many lines.
 * @param {{ cards: number[], label: string }} props */
export function CardSkeletons({ cards, label }) {
  return cards.map((rows, index) => (
    <section
      aria-hidden={index ? true : undefined}
      aria-label={index ? undefined : label}
      className="app-card nl-skel-section"
      key={index}
    >
      <div aria-hidden="true" className="app-card-head">
        <span className="nl-loading-bar nl-skel-head" />
      </div>
      <div aria-hidden="true" className="nl-loading">
        {Array.from({ length: rows }, (_, row) => (
          <span className="nl-loading-bar" key={row} style={{ width: `${72 - (row % 4) * 18}%` }} />
        ))}
      </div>
    </section>
  ));
}

/** @param {{ message?: string, error?: unknown, what?: string, onRetry?: () => unknown, retryLabel?: string }} props
 * `retryLabel` names what the button does when another retry action shares the screen, such as "Reload reports". */
export function LoadError({ message, error, what, onRetry, retryLabel = "Try again" }) {
  const text = error === undefined ? message : loadErrorText(error, what);
  return (
    <div className="app-load-error" role="alert">
      <p>{text || "This didn’t load. Check your connection."}</p>
      {onRetry && (
        <button className="app-button-secondary" onClick={onRetry} type="button">
          {retryLabel}
        </button>
      )}
    </div>
  );
}

export function Badge({ tone = "neutral", children }) {
  return <span className={`app-badge ${tone}`}>{children}</span>;
}

export function EmptyState({ icon = "sparkle", children }) {
  return (
    <div className="app-empty-state">
      <span aria-hidden="true" className="app-empty-icon">
        <Icon name={icon} size={18} />
      </span>
      <p className="app-empty">{children}</p>
    </div>
  );
}

/** @param {{ title: string, query: { error?: unknown, refetch: () => unknown }, className?: string }} props */
export function PanelLoadError({ title, query, className = "log-analysis-panel" }) {
  return (
    <section className={className} aria-label={title}>
      <h2>{title}</h2>
      <LoadError error={query.error || null} onRetry={() => query.refetch()} />
    </section>
  );
}
