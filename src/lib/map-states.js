/** @typedef {"critical" | "warning" | "notice" | "fixed" | "clean"} MapState */

/** @type {ReadonlyArray<{ key: MapState, label: string, token: string }>} */
export const MAP_STATES = [
  { key: "critical", label: "Losing points", token: "--square-critical" },
  { key: "warning", label: "Warnings", token: "--square-warning" },
  { key: "notice", label: "Notices only", token: "--square-notice" },
  { key: "fixed", label: "Fixed", token: "--square-fixed" },
  { key: "clean", label: "No problems", token: "--square-fine" }
];

/** @param {string} key */
export function mapStateLabel(key) {
  const state = MAP_STATES.find((entry) => entry.key === (key === "fine" ? "clean" : key));
  return state ? state.label : key;
}
