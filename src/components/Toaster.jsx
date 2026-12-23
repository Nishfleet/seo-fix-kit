import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { currentToasts, dismissToast, subscribeToasts } from "../lib/toast.js";

export const TOAST_MS = 5000;

function ToastItem({ item }) {
  const [paused, setPaused] = useState(false);
  const left = useRef(TOAST_MS);
  useEffect(() => {
    if (paused) return undefined;
    const started = Date.now();
    const timer = window.setTimeout(() => dismissToast(item.id), left.current);
    return () => {
      window.clearTimeout(timer);
      left.current = Math.max(1000, left.current - (Date.now() - started));
    };
  }, [item.id, paused]);
  return (
    <div
      className={`toast toast-${item.tone}`}
      onBlur={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <span className="toast-text">{item.message}</span>
      {item.undo && (
        <button
          className="toast-action"
          onClick={() => {
            dismissToast(item.id);
            item.undo();
          }}
          type="button"
        >
          Undo
        </button>
      )}
      <button aria-label="Dismiss" className="toast-close" onClick={() => dismissToast(item.id)} type="button">
        ×
      </button>
    </div>
  );
}

export function Toaster() {
  const items = useSyncExternalStore(subscribeToasts, currentToasts, currentToasts);
  return (
    <section aria-label="Notifications" aria-live="polite" className="toaster">
      {items.map((item) => (
        <ToastItem item={item} key={item.id} />
      ))}
    </section>
  );
}
