import { lazy, Suspense } from "react";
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

/** @param {{ icon?: string, visual?: import("react").ReactNode, tone?: "empty" | "good" | "warning" | "bad",
 *   title?: import("react").ReactNode, text?: import("react").ReactNode, action?: import("react").ReactNode,
 *   minHeight?: number, children?: import("react").ReactNode }} props
 * The one empty state in the app. visual is a small picture of the product (see EmptyVisual) shown in place of the
 * icon; tone colours that picture: empty (nothing yet), good (nothing left to do), warning or bad.
 */
export function EmptyState({ icon = "sparkle", visual, tone = "empty", title, text, action, minHeight, children }) {
  const body = children ?? text;
  return (
    <div className="app-empty-state" data-tone={tone} style={minHeight ? { minHeight } : undefined}>
      <span aria-hidden="true" className={visual ? "app-empty-icon app-empty-visual" : "app-empty-icon"}>
        {visual || <Icon name={icon} size={18} />}
      </span>
      {title || action ? (
        <div className="app-empty-body">
          {title && <p className="app-empty-title">{title}</p>}
          {body && <p className="app-empty">{body}</p>}
          {action && <div className="app-empty-action">{action}</div>}
        </div>
      ) : (
        <p className="app-empty">{body}</p>
      )}
    </div>
  );
}

const ProductArt = lazy(() => import("./look/EmptyArtNew.jsx"));
/** @param {string} kind @returns {kind is "report" | "site" | "client" | "key"} */
const isProductKind = (kind) => kind === "report" || kind === "site" || kind === "client" || kind === "key";

/** @param {{ kind?: "report" | "site" | "client" | "key" | "rows" | "bars" | "chart" | "people" }} props
 * A small picture of what the space fills with. The product kinds draw that surface in the app's own shapes: a report
 * card with its score ring and ranked problems, a site row with its status dot and trend, a client card with its
 * portal badge, an API key with its endpoint. The plain kinds are a ghost of list rows, share bars, a score line or
 * teammates.
 */
export function EmptyVisual({ kind = "rows" }) {
  if (!isProductKind(kind)) {
    return (
      <span className="app-empty-ghost" data-kind={kind}>
        <i />
        <i />
        <i />
      </span>
    );
  }
  return (
    <Suspense fallback={<svg className="app-empty-art" data-kind={kind} focusable="false" viewBox="0 0 88 60" />}>
      <ProductArt kind={kind} />
    </Suspense>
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
