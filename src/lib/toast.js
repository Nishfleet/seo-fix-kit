const listeners = new Set();
let toasts = [];
let hosts = [];
let nextId = 1;

/** @returns {HTMLElement | null} the element that has focus, or null when focus is on nothing or the page itself */
function focusedElement() {
  if (typeof document === "undefined") return null;
  const active = /** @type {HTMLElement | null} */ (document.activeElement);
  return active && active !== document.body && active !== document.documentElement ? active : null;
}

function emit() {
  for (const listener of listeners) listener(toasts);
}

/** @description Shows a toast. One with the same message as a toast on screen replaces it, so repeating an action
 * shows its confirmation once, newest last and with its time restarted, and so does one from the same topic, so a
 * panel's latest result (link created, then revoked) replaces its last one rather than stacking under it. The toast
 * remembers where focus was when it was raised, so leaving it (Undo, Dismiss, Esc) puts focus back on the control the
 * action came from, however focus reached the toast.
 * @param {unknown} message @param {{ undo?: (() => void) | null, tone?: string, topic?: string }} [options]
 * @returns {number} */
export function toast(message, { undo = null, tone = "info", topic = "" } = {}) {
  const id = nextId;
  nextId += 1;
  const path = typeof window === "undefined" ? "" : window.location.pathname;
  const text = String(message);
  const origin = focusedElement();
  const others = toasts.filter((item) => item.message !== text && !(topic && item.topic === topic));
  toasts = [...others.slice(-2), { id, message: text, undo, tone, path, origin, topic }];
  emit();
  return id;
}

export function dismissToast(id) {
  toasts = toasts.filter((item) => item.id !== id);
  emit();
}

/** @param {string} path keeps only the toasts raised on this path */
export function clearToastsAway(path) {
  const kept = toasts.filter((item) => item.path === path);
  if (kept.length === toasts.length) return;
  toasts = kept;
  emit();
}

export function subscribeToasts(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function currentToasts() {
  return toasts;
}

/** @param {HTMLElement} host a dialog opened as modal, which leaves the rest of the page inert and under its scrim, so
 * toasts are drawn inside it while it is open
 * @returns {() => void} hands the toasts back to the dialog under it, or to the page */
export function holdToasts(host) {
  hosts = [...hosts, host];
  emit();
  return () => {
    hosts = hosts.filter((each) => each !== host);
    emit();
  };
}

/** @returns {HTMLElement | null} */
export function currentToastHost() {
  return hosts.at(-1) || null;
}
