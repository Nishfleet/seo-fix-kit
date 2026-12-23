import { useEffect, useId, useRef } from "react";
import { Icon } from "./Icon.jsx";
import { useRestoreFocus } from "../lib/use-restore-focus.js";

/** @param {{
 *   title: import("react").ReactNode,
 *   onClose: () => void,
 *   children: import("react").ReactNode,
 *   footer?: import("react").ReactNode,
 *   eyebrow?: import("react").ReactNode,
 *   className?: string
 * }} props
 */
export function SidePanel({ title, onClose, children, footer = null, eyebrow = null, className = "" }) {
  useRestoreFocus();
  const ref = useRef(null);
  const bodyRef = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return undefined;
    if (!dialog.open) dialog.showModal();
    const outside = (event) => event.target === dialog && dialog.close();
    dialog.addEventListener("click", outside);
    return () => dialog.removeEventListener("click", outside);
  }, []);

  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [title]);

  return (
    <dialog
      aria-labelledby={titleId}
      className={`side-panel${className ? ` ${className}` : ""}`}
      onClose={onClose}
      ref={ref}
    >
      <div className="side-panel-head">
        <div>
          {eyebrow && <p className="side-panel-eyebrow">{eyebrow}</p>}
          <h2 id={titleId}>{title}</h2>
        </div>
        <button aria-label="Close" className="side-panel-close" onClick={() => ref.current?.close()} type="button">
          <Icon name="x" size={18} />
        </button>
      </div>
      <div className="side-panel-body" ref={bodyRef}>
        {children}
      </div>
      {footer && <div className="side-panel-foot">{footer}</div>}
    </dialog>
  );
}
