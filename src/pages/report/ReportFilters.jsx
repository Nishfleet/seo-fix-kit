import { useRef } from "react";
import { ReportMenu } from "./ReportMenu.jsx";

/** @param {{
 *   label: string,
 *   value: string,
 *   options: { key: string, label: string, count?: number }[],
 *   onChange: (key: string) => void,
 *   clearable?: boolean,
 *   children?: import("react").ReactNode
 * }} props
 */
export function PillMenu({ label, value, options, onChange, clearable = true, children = null }) {
  const trigger = useRef(/** @type {HTMLElement | null} */ (null));
  const current = options.find((option) => option.key === value);
  const set = clearable ? Boolean(current && current.key !== options[0]?.key) : false;
  return (
    <span className={`nl-pill rnl-pill${set ? " nl-pill-set" : ""}`}>
      <ReportMenu
        className="rnl-pill-menu"
        panelClassName="report-menu-panel rnl-pill-panel"
        panelProps={{ role: "group", "aria-label": label }}
        summary={
          <summary className="rnl-pill-summary" ref={trigger}>
            <span className="nl-pill-label">{label}</span>
            {(set || !clearable) && current && <span className="nl-pill-value">{current.label}</span>}
          </summary>
        }
      >
        {options.map((option) => (
          <button
            aria-pressed={option.key === value}
            className="report-menu-item rnl-pill-option"
            data-menu-close
            key={option.key}
            onClick={() => onChange(option.key)}
            type="button"
          >
            <span>{option.label}</span>
            {Number.isFinite(option.count) && <span className="rnl-pill-count">{option.count}</span>}
          </button>
        ))}
        {children}
      </ReportMenu>
      {set && (
        <button
          aria-label={`Clear ${label}`}
          className="nl-pill-clear"
          onClick={() => {
            trigger.current?.focus();
            onChange(options[0].key);
          }}
          type="button"
        >
          <span aria-hidden="true">×</span>
        </button>
      )}
    </span>
  );
}
