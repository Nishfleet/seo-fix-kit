import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { clearToastsAway, currentToastHost, currentToasts, dismissToast, subscribeToasts } from "../lib/toast.js";

export const TOAST_MS = 5000;
export const ACTION_TOAST_MS = 12000;
export const TOAST_SHORTCUT = "Alt+T";

/** @param {KeyboardEvent} event @returns {boolean} */
const isShortcut = (event) => event.altKey && !event.ctrlKey && !event.metaKey && event.code === "KeyT";

/** @param {{ current: HTMLElement | null }} cameFrom puts focus back where it was before it entered the toasts */
function returnFocus(cameFrom) {
  const target = cameFrom.current;
  cameFrom.current = null;
  if (target?.isConnected && target !== document.body) target.focus({ preventScroll: true });
}

/** @param {HTMLElement} region moves the toasts to the top of the screen while, at the foot, they would cover the
 * control that holds focus */
function keepClearOfFocus(region) {
  const focused = document.activeElement;
  if (!focused || focused === document.body || region.contains(focused)) return;
  const control = focused.getBoundingClientRect();
  const covers = () => {
    const box = region.getBoundingClientRect();
    return control.top < box.bottom && control.bottom > box.top && control.left < box.right && control.right > box.left;
  };
  delete region.dataset.at;
  if (covers()) region.dataset.at = "top";
}

/** @param {{ item: { id: number, message: string, undo: (() => void) | null, tone: string, origin?: HTMLElement | null }, first?: import("react").RefObject<HTMLButtonElement | null>, onEnter: (item: { origin?: HTMLElement | null }, event: import("react").FocusEvent) => void, onLeave: () => void }} props */
function ToastItem({ item, first, onEnter, onLeave }) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [entered, setEntered] = useState(false);
  const paused = hovered || focused;
  const left = useRef(item.undo || item.tone === "error" ? ACTION_TOAST_MS : TOAST_MS);
  useEffect(() => {
    if (paused) return undefined;
    const started = Date.now();
    const timer = window.setTimeout(() => dismissToast(item.id), left.current);
    return () => {
      window.clearTimeout(timer);
      left.current = Math.max(2000, left.current - (Date.now() - started));
    };
  }, [item.id, paused]);
  const close = () => {
    onLeave();
    dismissToast(item.id);
  };
  /** @param {import("react").KeyboardEvent} event */
  const closeOnEscape = (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    close();
  };
  return (
    <div
      className={`toast toast-${item.tone}`}
      data-entered={entered || undefined}
      onAnimationEnd={(event) => {
        if (event.target === event.currentTarget) setEntered(true);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(/** @type {Node | null} */ (event.relatedTarget))) setFocused(false);
      }}
      onFocus={(event) => {
        setFocused(true);
        onEnter(item, event);
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <span className="toast-text">{item.message}</span>
      {item.undo && (
        <button
          className="toast-action"
          onClick={() => {
            const undo = item.undo;
            close();
            undo?.();
          }}
          onKeyDown={closeOnEscape}
          ref={first}
          type="button"
        >
          Undo
        </button>
      )}
      <button
        aria-label="Dismiss"
        className="toast-close"
        onClick={close}
        onKeyDown={closeOnEscape}
        ref={item.undo ? undefined : first}
        type="button"
      >
        ×
      </button>
    </div>
  );
}

/** @returns {{ home: import("react").RefObject<HTMLDivElement>, holder: HTMLDivElement }} one element for the toasts,
 * moved into the open modal dialog and back, so what it holds is kept and its live region is already in the dialog
 * before anything is said there */
function useToastHolder() {
  const host = useSyncExternalStore(subscribeToasts, currentToastHost, currentToastHost);
  const home = useRef(/** @type {HTMLDivElement | null} */ (null));
  const [holder] = useState(() => Object.assign(document.createElement("div"), { className: "toaster-holder" }));
  useLayoutEffect(() => {
    const place = host || home.current;
    if (place && holder.parentNode !== place) place.appendChild(holder);
  }, [host, holder]);
  useLayoutEffect(() => () => holder.remove(), [holder]);
  return { home, holder };
}

/** @param {{ path?: string }} props toasts raised on another path are cleared when the path changes, so a confirmation
 * or an Undo never outlives the screen it belongs to */
export function Toaster({ path = "" }) {
  const items = useSyncExternalStore(subscribeToasts, currentToasts, currentToasts);
  const region = useRef(/** @type {HTMLElement | null} */ (null));
  const newest = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const cameFrom = useRef(/** @type {HTMLElement | null} */ (null));
  const hasToasts = items.length > 0;
  const { home, holder } = useToastHolder();

  useEffect(() => {
    if (path) clearToastsAway(path);
  }, [path]);

  useEffect(() => {
    const element = region.current;
    if (!element) return undefined;
    if (!items.length) {
      delete element.dataset.at;
      return undefined;
    }
    let frame = 0;
    const look = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => keepClearOfFocus(element));
    };
    look();
    document.addEventListener("focusin", look);
    window.addEventListener("scroll", look, { passive: true });
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("focusin", look);
      window.removeEventListener("scroll", look);
    };
  }, [items]);

  useEffect(() => {
    if (!hasToasts) return undefined;
    /** @param {KeyboardEvent} event */
    const onKey = (event) => {
      if (!isShortcut(event) || !newest.current) return;
      event.preventDefault();
      const active = /** @type {HTMLElement | null} */ (document.activeElement);
      if (region.current?.contains(active)) {
        returnFocus(cameFrom);
        return;
      }
      cameFrom.current = active;
      const target = newest.current;
      target.dataset.shortcutFocus = "";
      target.addEventListener("blur", () => delete target.dataset.shortcutFocus, { once: true });
      target.focus({ focusVisible: true });
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [hasToasts]);

  const notices = (
    <section
      aria-keyshortcuts={TOAST_SHORTCUT}
      aria-label={`Notifications (${TOAST_SHORTCUT} to reach)`}
      aria-live="polite"
      className="toaster"
      onBlur={(event) => {
        if (!event.currentTarget.contains(/** @type {Node | null} */ (event.relatedTarget))) cameFrom.current = null;
      }}
      ref={region}
    >
      {items.map((item, index) => (
        <ToastItem
          first={index === items.length - 1 ? newest : undefined}
          item={item}
          key={item.id}
          onEnter={(entered, event) => {
            if (cameFrom.current || region.current?.contains(/** @type {Node | null} */ (event.relatedTarget))) return;
            if (entered.origin?.isConnected) cameFrom.current = entered.origin;
          }}
          onLeave={() => {
            if (region.current?.contains(document.activeElement)) returnFocus(cameFrom);
          }}
        />
      ))}
    </section>
  );
  return (
    <>
      <div className="toaster-holder" ref={home} />
      {createPortal(notices, holder)}
    </>
  );
}
