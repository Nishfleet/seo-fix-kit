import { lazy, Suspense, useCallback, useRef } from "react";
import { focusWhatReplaced, homesOf } from "../lib/focus-revealed.js";
import { loadErrorText } from "../lib/load-error.js";
import { useNewLook } from "../lib/new-look.js";
import { Icon } from "./Icon.jsx";

const EmptyArt = lazy(() => import("./look/EmptyArt.jsx"));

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
  const retried = useRef(false);
  const retryRef = useCallback((/** @type {HTMLButtonElement | null} */ node) => {
    if (!node) return undefined;
    const homes = homesOf(node);
    return () => {
      if (retried.current) focusWhatReplaced(homes);
    };
  }, []);
  return (
    <div className="app-load-error" role="alert">
      <p>{text || "This didn’t load. Check your connection."}</p>
      {onRetry && (
        <button
          className="app-button-secondary"
          onClick={() => {
            retried.current = true;
            onRetry();
          }}
          ref={retryRef}
          type="button"
        >
          {retryLabel}
        </button>
      )}
    </div>
  );
}

export function Badge({ tone = "neutral", children }) {
  return <span className={`app-badge ${tone}`}>{children}</span>;
}

/** @param {{ icon?: string, art?: import("./look/EmptyArt.jsx").EmptyArtKind, size?: "page",
 *   visual?: import("react").ReactNode, tone?: "empty" | "good" | "warning" | "bad",
 *   title?: import("react").ReactNode, text?: import("react").ReactNode, action?: import("react").ReactNode,
 *   minHeight?: number, children?: import("react").ReactNode }} props
 * The one empty state in the app. In the new look, art names the drawing of the product surface the space fills with
 * (EmptyArt), shown in place of the icon; visual is any other picture (see EmptyVisual). tone colours the picture:
 * empty (nothing yet), good (nothing left to do), warning or bad. size "page" is for an empty state that is the whole
 * page: a centred composition with a larger drawing, a heading, one sentence and one action. Without it the empty
 * state is the compact row used inside cards.
 */
export function EmptyState({
  icon = "sparkle",
  art,
  size,
  visual,
  tone = "empty",
  title,
  text,
  action,
  minHeight,
  children
}) {
  const newLook = useNewLook();
  const body = children ?? text;
  const picture =
    visual ||
    (art && newLook ? (
      <Suspense fallback={<svg className="app-empty-art" viewBox="0 0 88 60" />}>
        <EmptyArt kind={art} />
      </Suspense>
    ) : null);
  const Title = size === "page" ? "h2" : "p";
  return (
    <div className="app-empty-state" data-size={size} data-tone={tone} style={minHeight ? { minHeight } : undefined}>
      <span aria-hidden="true" className={picture ? "app-empty-icon app-empty-visual" : "app-empty-icon"}>
        {picture || <Icon name={icon} size={18} />}
      </span>
      {title || action ? (
        <div className="app-empty-body">
          {title && <Title className="app-empty-title">{title}</Title>}
          {body && <p className="app-empty">{body}</p>}
          {action && <div className="app-empty-action">{action}</div>}
        </div>
      ) : (
        <p className="app-empty">{body}</p>
      )}
    </div>
  );
}

/** @param {{ kind?: "rows" | "bars" | "chart" | "people" }} props
 * A ghost of what the space fills with: list rows, share bars, a score line or teammates.
 */
export function EmptyVisual({ kind = "rows" }) {
  return (
    <span className="app-empty-ghost" data-kind={kind}>
      <i />
      <i />
      <i />
    </span>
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
