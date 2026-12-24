import { useCallback, useEffect, useId, useRef } from "react";
import { Icon } from "./Icon.jsx";
import { useRestoreFocus } from "../lib/use-restore-focus.js";
import "./side-panel.css";

const CLOSE_ANIMATION = "side-panel-out";
const CLOSE_FALLBACK_MS = 400;

/** @description Plays the slide-out on a drawer that is no longer modal: it leaves the top layer first, so the page
 * behind takes clicks at once and a click on a row while the drawer slides away opens that row.
 * @param {HTMLDialogElement} dialog @param {() => void} done @returns {(() => void) | null} */
function slideOut(dialog, done) {
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    done();
    return null;
  }
  dialog.setAttribute("data-closing", "");
  if (!getComputedStyle(dialog).animationName.split(", ").includes(CLOSE_ANIMATION)) {
    done();
    return null;
  }
  dialog.close();
  dialog.show();
  let timer = 0;
  const stop = () => {
    dialog.removeEventListener("animationend", finish);
    dialog.removeEventListener("animationcancel", finish);
    window.clearTimeout(timer);
  };
  const finish = (/** @type {AnimationEvent | null} */ event) => {
    if (event && (event.target !== dialog || event.animationName !== CLOSE_ANIMATION)) return;
    stop();
    done();
  };
  dialog.addEventListener("animationend", finish);
  dialog.addEventListener("animationcancel", finish);
  timer = window.setTimeout(() => finish(null), CLOSE_FALLBACK_MS);
  return stop;
}

/** @param {{
 *   title: import("react").ReactNode,
 *   onClose: () => void,
 *   children: import("react").ReactNode,
 *   footer?: import("react").ReactNode,
 *   eyebrow?: import("react").ReactNode,
 *   nav?: import("react").ReactNode,
 *   className?: string,
 *   bodyClassName?: string,
 *   label?: string,
 *   focusSelf?: boolean,
 *   onKeyDown?: (event: import("react").KeyboardEvent<HTMLDialogElement>) => void
 * }} props
 */
export function SidePanel({
  title,
  onClose,
  children,
  footer = null,
  eyebrow = null,
  nav = null,
  className = "",
  bodyClassName = "",
  label = undefined,
  focusSelf = false,
  onKeyDown = undefined
}) {
  useRestoreFocus();
  const ref = useRef(/** @type {HTMLDialogElement | null} */ (null));
  const bodyRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const closeRef = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const closing = useRef(/** @type {null | true | (() => void)} */ (null));
  const closedHere = useRef(false);
  const onCloseRef = useRef(onClose);
  const titleId = useId();

  const requestClose = useCallback(() => {
    const dialog = ref.current;
    if (!dialog?.open || closing.current) return;
    closing.current = true;
    const stop = slideOut(dialog, () => {
      closing.current = null;
      dialog.removeAttribute("data-closing");
      if (dialog.open) {
        closedHere.current = true;
        dialog.close();
      }
      onCloseRef.current();
    });
    if (stop && closing.current) closing.current = stop;
  }, []);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return undefined;
    if (!dialog.open) dialog.showModal();
    const first = dialog.querySelector("[data-autofocus]") || (focusSelf ? dialog : closeRef.current);
    if (first instanceof HTMLElement) first.focus();
    const outside = (/** @type {MouseEvent} */ event) => {
      if (event.target === dialog) requestClose();
    };
    dialog.addEventListener("click", outside);
    return () => {
      dialog.removeEventListener("click", outside);
      if (typeof closing.current === "function") closing.current();
      closing.current = null;
    };
  }, [requestClose, focusSelf]);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const dialog = ref.current;
    const stop = closing.current;
    if (dialog && stop) {
      closing.current = null;
      if (typeof stop === "function") stop();
      dialog.removeAttribute("data-closing");
      if (dialog.open && !dialog.matches(":modal")) {
        dialog.close();
        dialog.showModal();
      }
    }
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [title]);

  return (
    <dialog
      aria-label={label}
      aria-labelledby={label ? undefined : titleId}
      className={`side-panel${className ? ` ${className}` : ""}`}
      onCancel={(event) => {
        if (!event.cancelable) return;
        event.preventDefault();
        requestClose();
      }}
      onClose={(event) => {
        if (event.currentTarget.open) return;
        if (closedHere.current) {
          closedHere.current = false;
          return;
        }
        event.currentTarget.removeAttribute("data-closing");
        onClose();
      }}
      onKeyDown={onKeyDown}
      ref={ref}
      tabIndex={focusSelf ? -1 : undefined}
    >
      <div className="side-panel-head">
        <div className="side-panel-titles">
          {nav && <div className="side-panel-nav">{nav}</div>}
          {eyebrow && <p className="side-panel-eyebrow">{eyebrow}</p>}
          <h2 id={titleId}>{title}</h2>
        </div>
        <button aria-label="Close" className="side-panel-close" onClick={requestClose} ref={closeRef} type="button">
          <Icon name="x" size={18} />
        </button>
      </div>
      <div className={`side-panel-body${bodyClassName ? ` ${bodyClassName}` : ""}`} ref={bodyRef}>
        {children}
      </div>
      {footer && <div className="side-panel-foot">{footer}</div>}
    </dialog>
  );
}
