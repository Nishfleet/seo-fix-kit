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
