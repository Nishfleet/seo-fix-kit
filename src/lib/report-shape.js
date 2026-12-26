import { storageGet, storageSet } from "../storage.js";

/** @typedef {{ rows: number, offer: boolean, strip: "" | "paid" | "note", files: boolean, insights: number[], insightsHeight: number }} ReportShape */

const shapeKey = (/** @type {string} */ id) => `sfk-report-shape:${id}`;

/** @param {string} id a report id
 * @returns {Partial<ReportShape>} the blocks this browser last drew for the report, so its loading shape can hold
 *   their places; empty for a report not opened here before */
export function rememberedReportShape(id) {
  try {
    return JSON.parse(storageGet(shapeKey(id), "local") || "{}") || {};
  } catch {
    return {};
  }
}

/** @param {string} id a report id @param {Partial<ReportShape>} shape the blocks to remember, the rest are kept */
export function rememberReportShape(id, shape) {
  storageSet(shapeKey(id), JSON.stringify({ ...rememberedReportShape(id), ...shape }), "local");
}
