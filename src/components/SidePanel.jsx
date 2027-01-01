import { useCallback, useEffect, useId, useLayoutEffect, useRef } from "react";
import { BusyButton } from "./BusyButton.jsx";
import { Icon } from "./Icon.jsx";
import { HostName } from "./look/HostName.jsx";
import { useRestoreFocus } from "../lib/use-restore-focus.js";
import { afterOverlayLeaves, holdHistoryEntry } from "../lib/overlay-history.js";
import { holdToasts } from "../lib/toast.js";
import { holdDismisser } from "../lib/side-panel-dismiss.js";
import "./side-panel.css";

const CLOSE_ANIMATION = "side-panel-out";
const CLOSE_FALLBACK_SLACK_MS = 220;
const STEP_KEYS = /** @type {Record<string, 1 | -1>} */ ({ j: 1, ArrowDown: 1, k: -1, ArrowUp: -1 });

/** @typedef {{ noun: string, position: string, onPrevious?: (() => void) | null, onNext?: (() => void) | null }} PanelStep */

/** @param {import("react").KeyboardEvent<HTMLDialogElement>} event @param {PanelStep} step @returns {boolean} */
function stepKey(event, step) {
  const direction = STEP_KEYS[event.key];
  if (!direction || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return false;
  const target = /** @type {HTMLElement} */ (event.target);
  if (target.closest("input, textarea, select, [contenteditable='true'], [role='slider']")) return false;
  const go = direction > 0 ? step.onNext : step.onPrevious;
  if (!go) return false;
  event.preventDefault();
  go();
  return true;
}

/** @param {string} time @returns {number} */
function toMs(time) {
  const value = parseFloat(time) || 0;
  return time.trim().endsWith("ms") ? value : value * 1000;
}

/** @param {CSSStyleDeclaration} style @param {number} index @returns {number} */
function animationLength(style, index) {
  const pick = (/** @type {string} */ list) => {
    const parts = list.split(", ");
    return parts[index % parts.length] || "0s";
  };
  return toMs(pick(style.animationDuration)) + toMs(pick(style.animationDelay));
}

/** @param {HTMLDialogElement} dialog @param {() => void} done @returns {(() => void) | null} */
function slideOut(dialog, done) {
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    done();
    return null;
  }
  dialog.setAttribute("data-closing", "");
  const style = getComputedStyle(dialog);
  const index = style.animationName.split(", ").indexOf(CLOSE_ANIMATION);
  if (index < 0) {
    done();
    return null;
  }
  const fallback = animationLength(style, index) + CLOSE_FALLBACK_SLACK_MS;
  const scrim = document.createElement("div");
  scrim.className = "side-panel-scrim";
  scrim.setAttribute("aria-hidden", "true");
  dialog.after(scrim);
  const { scrollX, scrollY } = window;
  dialog.close();
  dialog.show();
  if (window.scrollX !== scrollX || window.scrollY !== scrollY) window.scrollTo(scrollX, scrollY);
  if (document.activeElement instanceof HTMLElement && dialog.contains(document.activeElement))
    document.activeElement.blur();
  let timer = 0;
  const stop = () => {
    dialog.removeEventListener("animationend", finish);
    dialog.removeEventListener("animationcancel", finish);
    window.clearTimeout(timer);
    scrim.remove();
  };
  const finish = (/** @type {AnimationEvent | null} */ event) => {
    if (event && (event.target !== dialog || event.animationName !== CLOSE_ANIMATION)) return;
    stop();
    done();
  };
  dialog.addEventListener("animationend", finish);
  dialog.addEventListener("animationcancel", finish);
  timer = window.setTimeout(() => finish(null), fallback);
  return stop;
}

/** @param {{
 *   title: import("react").ReactNode,
 *   onClose: () => void,
 *   children: import("react").ReactNode,
 *   footer?: import("react").ReactNode,
 *   eyebrow?: import("react").ReactNode,
 *   step?: PanelStep | null,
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
  step = null,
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
  const leaveEntry = useRef(/** @type {() => void} */ (() => {}));
  const onCloseRef = useRef(onClose);
  const afterClose = useRef(/** @type {null | (() => void)} */ (null));
  const titleId = useId();
  const titleRef = useRef(/** @type {HTMLHeadingElement | null} */ (null));
  const toasts = useRef(/** @type {(() => void) | null} */ (null));
  const takeToasts = useCallback(() => {
    if (ref.current) toasts.current ||= holdToasts(ref.current);
  }, []);
  const leaveToasts = useCallback(() => {
    toasts.current?.();
    toasts.current = null;
  }, []);

  const requestClose = useCallback(() => {
    const dialog = ref.current;
    if (!dialog?.open || closing.current) return;
    closing.current = true;
    leaveEntry.current();
    leaveToasts();
    const stop = slideOut(dialog, () => {
      closing.current = null;
      dialog.removeAttribute("data-closing");
      if (dialog.open) {
        closedHere.current = true;
        dialog.close();
      }
      const tell = () => {
        onCloseRef.current();
        afterClose.current?.();
        afterClose.current = null;
      };
      if (!afterOverlayLeaves(tell)) tell();
    });
    if (stop && closing.current) closing.current = stop;
  }, [leaveToasts]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return undefined;
    if (!dialog.open) dialog.showModal();
    takeToasts();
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
      leaveToasts();
    };
  }, [requestClose, focusSelf, takeToasts, leaveToasts]);

  useLayoutEffect(() => {
    const dialog = ref.current;
    return () =>
      queueMicrotask(() => {
        if (!dialog?.open || !dialog.isConnected || !dialog.closest("[hidden]")) return;
        closedHere.current = true;
        dialog.close();
        onCloseRef.current();
      });
  }, []);

  useEffect(() => {
    const dismiss = (/** @type {() => void} */ after) => {
      afterClose.current = after;
      requestClose();
    };
    return holdDismisser(dismiss);
  }, [requestClose]);

  useEffect(() => {
    leaveEntry.current = holdHistoryEntry(requestClose);
    return () => queueMicrotask(leaveEntry.current);
  }, [requestClose]);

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
      leaveEntry.current = holdHistoryEntry(requestClose);
      takeToasts();
      if (dialog.open && !dialog.matches(":modal")) {
        dialog.close();
        dialog.showModal();
      }
    }
    if (dialog && (!dialog.open || stop)) {
      if (!dialog.open) dialog.showModal();
      const first = dialog.querySelector("[data-autofocus]") || (focusSelf ? dialog : closeRef.current);
      if (first instanceof HTMLElement) first.focus();
    }
    if (dialog?.open && !dialog.contains(document.activeElement)) titleRef.current?.focus();
    const body = bodyRef.current;
    if (body) {
      body.scrollTop = 0;
      const active = document.activeElement;
      if (active instanceof HTMLElement && active !== body && body.contains(active))
        active.scrollIntoView({ block: "nearest" });
    }
  }, [title, focusSelf, requestClose, takeToasts]);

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
      onKeyDown={(event) => {
        if (step && stepKey(event, step)) return;
        onKeyDown?.(event);
        if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing) return;
        event.preventDefault();
        requestClose();
      }}
      ref={ref}
      tabIndex={focusSelf ? -1 : undefined}
    >
      <div className="side-panel-head">
        <div className="side-panel-titles">
          {eyebrow && <p className="side-panel-eyebrow">{eyebrow}</p>}
          <h2 id={titleId} ref={titleRef} tabIndex={-1}>
            {typeof title === "string" ? <HostName host={title} /> : title}
          </h2>
        </div>
        {step && (
          <div className="side-panel-nav">
            <span className="side-panel-nav-position">{step.position}</span>
            <BusyButton
              aria-keyshortcuts="ArrowUp K"
              aria-label={`Previous ${step.noun}`}
              className="nl-icon-button"
              disabled={!step.onPrevious}
              onClick={() => step.onPrevious?.()}
              type="button"
            >
              <Icon className="side-panel-up" name="chevron" size={16} />
            </BusyButton>
            <BusyButton
              aria-keyshortcuts="ArrowDown J"
              aria-label={`Next ${step.noun}`}
              className="nl-icon-button"
              disabled={!step.onNext}
              onClick={() => step.onNext?.()}
              type="button"
            >
              <Icon className="side-panel-down" name="chevron" size={16} />
            </BusyButton>
          </div>
        )}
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
