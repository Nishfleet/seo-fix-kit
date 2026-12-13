import { cleanText } from "./text.js";

/** @typedef {{ code: string, kind: string, status: number, vendor: string, label: string, title: string, message: string, nextStep: string }} ServedError */

const FALLBACK_TITLE = "We got an error page, not the site";

/** @param {any} report @returns {ServedError | null} */
export function reportServedError(report) {
  if (!report || typeof report !== "object") return null;
  const served = report.servedError || report.served_error;
  if (!served || typeof served !== "object") return null;
  const finding = (Array.isArray(report.findings) ? report.findings : []).find(
    (/** @type {any} */ item) => item?.type === "served-error"
  );
  return {
    code: cleanText(served.code || "", 40),
    kind: cleanText(served.kind || "", 40),
    status: Number(served.status) || 0,
    vendor: cleanText(served.vendor || "", 60),
    label: cleanText(served.label || "", 120),
    title: cleanText(served.title || finding?.title || FALLBACK_TITLE, 200),
    message: cleanText(served.message || served.why || finding?.why || "", 500),
    nextStep: cleanText(served.nextStep || served.next_step || finding?.fix || "", 500)
  };
}

/** @param {any} report @returns {boolean} */
export const isServedErrorReport = (report) => Boolean(reportServedError(report));

/** @param {any} report @returns {string | null} */
export const servedErrorMarker = (report) => {
  const served = reportServedError(report);
  return served ? served.code || served.kind || "served-error" : null;
};

/** @param {any} report */
export function apiServedError(report) {
  const served = reportServedError(report);
  if (!served) return null;
  return {
    code: served.code,
    kind: served.kind,
    http_status: served.status || null,
    vendor: served.vendor || null,
    title: served.title,
    message: served.message,
    next_step: served.nextStep
  };
}
