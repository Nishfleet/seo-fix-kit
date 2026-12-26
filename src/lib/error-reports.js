const ENDPOINT = "/api/client-errors";
const MAX_PER_PAGE = 3;
let sent = 0;
const seen = new Set();

/** @param {unknown} value */
function asError(value) {
  if (value instanceof Error) return value;
  return new Error(typeof value === "string" ? value : "Non-error value thrown");
}

/** @param {string} source */
function isOwnScript(source) {
  if (!source) return true;
  try {
    return new URL(source, window.location.href).origin === window.location.origin;
  } catch {
    return false;
  }
}

/** @param {string} stack */
function stackIsOurs(stack) {
  const frames = stack.split("\n").filter((line) => /https?:\/\//.test(line));
  return frames.length === 0 || frames.some((line) => line.includes(window.location.origin));
}

/** @param {unknown} thrown @param {{ kind: string, source?: string, line?: number, column?: number }} where */
export function reportClientError(thrown, where) {
  try {
    const error = asError(thrown);
    const message = String(error.message || "").slice(0, 300);
    const stack = String(error.stack || "").slice(0, 1500);
    if (!message || /^Script error\.?$/i.test(message)) return;
    if (!isOwnScript(where.source || "") || !stackIsOurs(stack)) return;
    const key = `${where.kind}|${message}`;
    if (seen.has(key) || sent >= MAX_PER_PAGE) return;
    seen.add(key);
    sent += 1;
    const body = JSON.stringify({
      kind: where.kind,
      message,
      stack,
      path: window.location.pathname,
      source: where.source || "",
      line: where.line || 0,
      column: where.column || 0,
      look: document.documentElement.dataset.look || ""
    });
    const blob = new Blob([body], { type: "application/json" });
    if (navigator.sendBeacon && navigator.sendBeacon(ENDPOINT, blob)) return;
    window
      .fetch(ENDPOINT, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body,
        keepalive: true
      })
      .catch(() => {});
  } catch {
    return;
  }
}

export function listenForClientErrors() {
  window.addEventListener("error", (event) => {
    if (!(event instanceof ErrorEvent)) return;
    reportClientError(event.error ?? event.message, {
      kind: "error",
      source: event.filename,
      line: event.lineno,
      column: event.colno
    });
  });
  window.addEventListener("unhandledrejection", (event) => reportClientError(event.reason, { kind: "rejection" }));
}

export const rootErrorOptions = {
  /** @param {unknown} error */
  onUncaughtError: (error) => reportClientError(error, { kind: "react-uncaught" }),
  /** @param {unknown} error */
  onCaughtError: (error) => reportClientError(error, { kind: "react-caught" })
};
