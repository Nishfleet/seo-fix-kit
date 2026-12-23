const listeners = new Set();
let toasts = [];
let nextId = 1;

function emit() {
  for (const listener of listeners) listener(toasts);
}

export function toast(message, { undo = null, tone = "info" } = {}) {
  const id = nextId;
  nextId += 1;
  toasts = [...toasts.slice(-2), { id, message: String(message), undo, tone }];
  emit();
  return id;
}

export function dismissToast(id) {
  toasts = toasts.filter((item) => item.id !== id);
  emit();
}

export function subscribeToasts(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function currentToasts() {
  return toasts;
}
