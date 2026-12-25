const listeners = new Set();
let toasts = [];
let nextId = 1;

function emit() {
  for (const listener of listeners) listener(toasts);
}

export function toast(message, { undo = null, tone = "info" } = {}) {
  const id = nextId;
  nextId += 1;
  const path = typeof window === "undefined" ? "" : window.location.pathname;
  toasts = [...toasts.slice(-2), { id, message: String(message), undo, tone, path }];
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
