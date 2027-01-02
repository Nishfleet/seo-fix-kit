import { storageGet, storageSet } from "../storage.js";
import { BETA_EMAIL_KEY } from "./constants.js";

/** @typedef {{ title: string, share: boolean, change: string, fixes: string, problems: string, rest: string, path: boolean, empty: boolean, why: string }} HeroWords the words of the report's score card */

/** @typedef {{ hero: HeroWords, mapSquares: number[], areas: number, offer: boolean, strip: "" | "paid" | "note", files: boolean, moving: boolean, tiles: string[][][], meta: string, shareLink: boolean, listed: [string?, string?], pages: number, teaser: boolean, compared: boolean, pageLimit: number }} ReportShape */

/** @typedef {{ id: string, url?: string, createdAt?: string, pagesScanned?: number, facts?: { mapSquares?: number[], areas?: number }, paid?: boolean, fixFiles?: boolean, locked?: boolean, pageLimit?: number, scoreChange?: number | null }} ListedReport what a report list or the account summary says of a report */

const shapeKey = (/** @type {string} */ id) => `sfk-report-shape:${id}`;

/** @param {string} id a report id @returns {string} where the heights of the report's blocks are remembered */
export const reportHeightsKey = (id) => (id ? `sfk-report-heights:${id}` : "");

/** @param {string} key a storage key
 * @returns {any} the blocks remembered under it, an empty object when there are none */
function remembered(key) {
  try {
    return JSON.parse(storageGet(key, "local") || "{}") || {};
  } catch {
    return {};
  }
}

/** @param {string} id a report id
 * @returns {Partial<ReportShape>} the blocks this browser last drew for the report, so its loading shape can hold
 *   their places; empty for a report not opened or listed here before */
export const rememberedReportShape = (id) => remembered(shapeKey(id));

/** @param {string} id a report id @param {Partial<ReportShape>} shape the blocks to remember, the rest are kept */
export function rememberReportShape(id, shape) {
  storageSet(shapeKey(id), JSON.stringify({ ...rememberedReportShape(id), ...shape }), "local");
}

/** @param {ListedReport[]} [reports] listed reports, remembered so one not opened here yet loads with its own header
 *   and in the shape its page count, saved facts, lock and payment give it */
export function rememberListedReports(reports = []) {
  for (const { id, url, createdAt, pagesScanned, facts, paid, fixFiles, locked, pageLimit, scoreChange } of reports)
    rememberReportShape(id, {
      listed: [url, createdAt],
      pages: pagesScanned,
      pageLimit: pageLimit || 0,
      ...(typeof scoreChange === "number" ? { compared: true } : {}),
      ...facts,
      ...(typeof locked === "boolean" ? { teaser: locked } : {}),
      ...(fixFiles ? { offer: false } : {}),
      ...(paid ? { strip: "paid", offer: false, teaser: false } : {})
    });
}

const offerKey = () => `sfk-report-offer:${storageGet(BETA_EMAIL_KEY) || ""}`;

/** @returns {boolean} false when the account's last opened report was paid for, so one never opened here draws the
 *   same layout; true on a browser that has opened none, which is what a new account gets */
export const rememberedOpenedOffer = () => remembered(offerKey()).offer !== false;

/** @param {boolean} offer whether the report on screen offers the Fix Pack */
export function rememberOpenedOffer(offer) {
  storageSet(offerKey(), JSON.stringify({ offer }), "local");
}

const lockedKey = () => `sfk-reports-locked:${storageGet(BETA_EMAIL_KEY) || ""}`;

/** @param {boolean} locked whether the account's reports open locked, as the session says */
export function rememberReportsLocked(locked) {
  storageSet(lockedKey(), JSON.stringify({ locked }), "local");
}

/** @param {string} id a report id
 * @returns {boolean} whether it opens as a locked report: never for an account that sees every report, else as this
 *   browser last saw the report, and for one it has not seen, as the account's reports open */
export function expectsLockedReport(id) {
  const { locked } = remembered(lockedKey());
  if (locked === false) return false;
  return rememberedReportShape(id).teaser ?? locked === true;
}

const listKey = (/** @type {string} */ list) => `sfk-list-shape:${storageGet(BETA_EMAIL_KEY) || ""}:${list}`;

/** @param {string} list a list of the signed-in account
 * @returns {boolean} false when it last loaded with something in it, so its loading shape can draw the rows; one never
 *   seen here draws as its empty state, which is what a new account gets */
export const rememberedEmptyList = (list) => remembered(listKey(list)).empty !== false;

/** @param {string} list a list of the signed-in account @param {boolean} empty */
export function rememberEmptyList(list, empty) {
  storageSet(listKey(list), JSON.stringify({ empty }), "local");
}

const INTEGRATIONS_KEY = "sfk-integrations-rows";

/** @param {string[]} marks the integration rows this server offers, so their loading shape draws those and no others */
export function rememberIntegrationRows(marks) {
  storageSet(INTEGRATIONS_KEY, JSON.stringify(marks), "local");
}

/** @returns {string[] | null} null when not known yet */
export function rememberedIntegrationRows() {
  const marks = remembered(INTEGRATIONS_KEY);
  return Array.isArray(marks) ? marks : null;
}
