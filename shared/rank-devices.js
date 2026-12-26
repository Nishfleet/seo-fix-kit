export const RANK_DEVICES = Object.freeze(["desktop", "mobile", "both"]);
export const DEVICE_LABELS = Object.freeze({ desktop: "Desktop", mobile: "Mobile", both: "Desktop and mobile" });

/** @param {unknown} value
 * @returns {string} */
export const cleanDevices = (value) =>
  RANK_DEVICES.includes(/** @type {string} @description includes only matches a listed string */ (value))
    ? /** @type {string} @description it is one of the listed strings */ (value)
    : "desktop";

/** @param {string} market */
export const mobileMarket = (market) => `${market}:mobile`;

/** @param {unknown} devices
 * @param {unknown} cap
 * @param {boolean} [mobileReady] */
export function devicePlan(devices, cap, mobileReady = true) {
  const chosen = cleanDevices(devices);
  const total = Math.max(0, Math.floor(Number(cap) || 0));
  if (!mobileReady || chosen === "desktop")
    return { devices: "desktop", primary: "desktop", keywords: total, mobile: 0 };
  if (chosen === "mobile") return { devices: "mobile", primary: "mobile", keywords: total, mobile: 0 };
  const keywords = Math.ceil(total / 2);
  return { devices: "both", primary: "desktop", keywords, mobile: total - keywords };
}
