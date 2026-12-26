import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { clearToastsAway, currentToasts, dismissToast, subscribeToasts } from "../lib/toast.js";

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

/** @param {{ item: { id: number, message: string, undo: (() => void) | null, tone: string, origin?: HTMLElement | null }, first?: import("react").RefObject<HTMLButtonElement | null>, onEnter: (item: { origin?: HTMLElement | null }, event: import("react").FocusEvent) => void, onLeave: () => void }} props */
function ToastItem({ item, first, onEnter, onLeave }) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const paused = hovered || focused;
  const left = useRef(item.undo ? ACTION_TOAST_MS : TOAST_MS);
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
    event.stopPropagation();
    close();
  };
  return (
    <div
      className={`toast toast-${item.tone}`}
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

/** @param {{ path?: string }} props toasts raised on another path are cleared when the path changes, so a confirmation
 * or an Undo never outlives the screen it belongs to */
export function Toaster({ path = "" }) {
  const items = useSyncExternalStore(subscribeToasts, currentToasts, currentToasts);
  const region = useRef(/** @type {HTMLElement | null} */ (null));
  const newest = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const cameFrom = useRef(/** @type {HTMLElement | null} */ (null));
  const hasToasts = items.length > 0;

  useEffect(() => {
    if (path) clearToastsAway(path);
  }, [path]);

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

  return (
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
}
