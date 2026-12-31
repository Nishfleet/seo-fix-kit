/** @typedef {{ key: string, label: string }} ReportTab */

/** @type {readonly ReportTab[]} */
const NONE = [];
let open = NONE;
const listeners = new Set();

const set = (/** @type {readonly ReportTab[]} */ tabs) => {
  open = tabs;
  for (const listener of listeners) listener();
};

/** @param {ReportTab[]} tabs every tab and view of the report on screen
 * @returns {() => void} withdraws them as the report leaves */
export function publishReportTabs(tabs) {
  set(tabs);
  return () => set(NONE);
}

export const openReportTabs = () => open;

export function subscribeReportTabs(/** @type {() => void} */ listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
