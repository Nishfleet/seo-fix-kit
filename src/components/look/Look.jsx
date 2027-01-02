import { useRef } from "react";

export { EmptyState, EmptyVisual } from "../AppStates.jsx";

/** @param {{ title?: import("react").ReactNode, actions?: import("react").ReactNode, className?: string, children: import("react").ReactNode, label?: string }} props
 */
export function Panel({ title, actions, className = "", children, label }) {
  return (
    <section aria-label={label} className={`nl-panel ${className}`.trim()}>
      {(title || actions) && (
        <header className="nl-panel-head">
          {title && <h2 className="nl-panel-title">{title}</h2>}
          {actions && <div className="nl-panel-actions">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

/** @param {{ title?: import("react").ReactNode, action?: import("react").ReactNode, className?: string, children?: import("react").ReactNode, fill?: boolean, ref?: import("react").Ref<HTMLDivElement>, style?: import("react").CSSProperties }} props
 */
export function Card({ title, action, className = "", children, fill = false, ref, style }) {
  return (
    <div className={`nl-card${fill ? " nl-card-fill" : ""} ${className}`.trim()} ref={ref} style={style}>
      {(title || action) && (
        <div className="nl-card-head">
          {title && <h2 className="nl-card-title">{title}</h2>}
          {action && <div className="nl-card-action">{action}</div>}
        </div>
      )}
      {children}
    </div>
  );
}

/** @param {{ main: import("react").ReactNode, side: import("react").ReactNode, sideLabel?: string, flow?: boolean,
 *   after?: import("react").ReactNode }} props
 * flow: the main column fills to the side column's height and the side keeps its own; after: the next section, set
 * under main in the left column on wide screens and after the side column on narrow ones (implies flow).
 */
export function Columns({ main, side, sideLabel = "Next steps", flow = false, after = null }) {
  return (
    <div className={flow || after ? "nl-cols nl-cols-flow" : "nl-cols"}>
      <div className="nl-cols-main">{main}</div>
      <SideColumn label={sideLabel}>{side}</SideColumn>
      {after ? <div className="nl-cols-after">{after}</div> : null}
    </div>
  );
}

/** @param {{ label?: string, children: import("react").ReactNode }} props
 */
export function SideColumn({ label = "Next steps", children }) {
  return (
    <aside aria-label={label} className="nl-side">
      {children}
    </aside>
  );
}

/** @param {{ title: import("react").ReactNode, actions?: import("react").ReactNode, id?: string }} props
 */
export function SectionHead({ title, actions, id }) {
  return (
    <div className="nl-section-head">
      <h2 id={id}>{title}</h2>
      {actions && <div className="nl-section-actions">{actions}</div>}
    </div>
  );
}

/** @param {{ label: import("react").ReactNode, value: import("react").ReactNode, change?: import("react").ReactNode, bad?: boolean, note?: import("react").ReactNode }} props
 */
export function Figure({ label, value, change, bad = false, note }) {
  return (
    <div className="nl-figure">
      <span className="nl-figure-label">{label}</span>
      <span className="nl-figure-value">
        {value}
        {change != null && change !== "" && <span className={`nl-figure-change${bad ? " nl-bad" : ""}`}>{change}</span>}
      </span>
      {note && <span className="nl-figure-note">{note}</span>}
    </div>
  );
}

/** @param {{ label: string, value?: import("react").ReactNode, onClick?: () => void, onClear?: () => void, pressed?: boolean }} props
 */
export function FilterPill({ label, value, onClick, onClear, pressed }) {
  const main = useRef(/** @type {HTMLButtonElement | null} */ (null));
  return (
    <span className={`nl-pill${value ? " nl-pill-set" : ""}`}>
      <button aria-pressed={pressed} className="nl-pill-main" onClick={onClick} ref={main} type="button">
        <span className="nl-pill-label">{label}</span>
        {value && <span className="nl-pill-value">{value}</span>}
      </button>
      {value && onClear && (
        <button
          aria-label={`Clear ${label}`}
          className="nl-pill-clear"
          onClick={() => {
            main.current?.focus();
            onClear();
          }}
          type="button"
        >
          <span aria-hidden="true">×</span>
        </button>
      )}
    </span>
  );
}

/** @param {{ label: string, options: Array<{ value: string, label: string }>, value: string, onChange: (value: string) => void }} props
 */
export function Segmented({ label, options, value, onChange }) {
  const group = useRef(/** @type {HTMLDivElement | null} */ (null));
  const move = (event) => {
    const keys = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    const step = keys[/** @type {keyof typeof keys} */ (event.key)];
    if (!step) return;
    event.preventDefault();
    const index = options.findIndex((option) => option.value === value);
    const next = options[(index + step + options.length) % options.length];
    onChange(next.value);
    const buttons = group.current?.querySelectorAll("button");
    buttons?.[options.indexOf(next)]?.focus();
  };
  return (
    // eslint-disable-next-line jsx-a11y/interactive-supports-focus
    <div aria-label={label} className="nl-seg" onKeyDown={move} ref={group} role="radiogroup">
      {options.map((option) => (
        <button
          aria-checked={option.value === value}
          key={option.value}
          onClick={() => onChange(option.value)}
          role="radio"
          tabIndex={option.value === value ? 0 : -1}
          type="button"
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** @param {{ tone?: "good" | "warning" | "bad" | "neutral", children: import("react").ReactNode, className?: string }} props
 * A status in a list: a dot in the tone's colour, then the words. good means set up or on, neutral means not yet.
 */
export function StatusLabel({ tone = "neutral", children, className = "" }) {
  return (
    <span className={`nl-status ${className}`.trim()} data-tone={tone}>
      <i aria-hidden="true" />
      {children}
    </span>
  );
}

/** @param {{ label?: string, rows?: number, minHeight?: number }} props
 */
export function LoadingState({ label = "Loading", rows = 3, minHeight = 160 }) {
  return (
    <div aria-busy="true" aria-label={label} className="nl-loading" role="status" style={{ minHeight }}>
      {Array.from({ length: rows }, (_, index) => (
        <span aria-hidden="true" className="nl-loading-bar" key={index} style={{ width: `${88 - index * 17}%` }} />
      ))}
    </div>
  );
}

/** @param {{ title: import("react").ReactNode, actions?: import("react").ReactNode, children?: import("react").ReactNode }} props
 */
export function NoMatches({ title, actions, children }) {
  return (
    <div className="nl-nomatch" role="status">
      <span>{title}</span>
      {children}
      {actions && <span className="nl-nomatch-actions">{actions}</span>}
    </div>
  );
}
