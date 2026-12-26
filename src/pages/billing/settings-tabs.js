export const SETTINGS_TABS = [
  ["general", "General"],
  ["billing", "Billing"],
  ["notifications", "Notifications"],
  ["team", "Team"],
  ["security", "Security"],
  ["appearance", "Appearance and language"],
  ["privacy", "Privacy and data"]
];

const KEYS = new Set(SETTINGS_TABS.map(([key]) => key));

export function settingsTabFromPath(pathname = "") {
  if (pathname.startsWith("/beta/billing")) return "billing";
  const key = pathname.replace(/^\/beta\/settings\/?/, "").split("/")[0];
  return KEYS.has(key) ? key : "general";
}

export const settingsTabPath = (key) => `/beta/settings/${key}`;

/** @description How many skeleton rows each card of a tab draws while it loads, one entry per card the tab shows once
 * loaded, so the placeholder has the loaded shape. Push notifications only add a second card on Notifications where
 * they are set up, so that tab loads as one card. */
const SKELETON_CARDS = {
  security: [8, 2, 3],
  notifications: [4],
  privacy: [3]
};

/** @param {string} tab @returns {number[]} */
export const settingsSkeletonCards = (tab) => SKELETON_CARDS[tab] || [3, 2, 2];
