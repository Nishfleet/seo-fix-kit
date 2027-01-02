import { settingsTabPath, settingsTabs } from "../pages/billing/settings-tabs.js";
import { CLIENT_TABS } from "./client-tabs.js";
import { DEVELOPER_TABS } from "./developer-tabs.js";

const APPEARANCE = "theme dark light mode language";

const SETTINGS_KEYWORDS = {
  general: "sign-in email address",
  billing: "plan payments invoice receipt subscription",
  notifications: "email alerts push updates",
  team: "invite teammate members roles sso",
  security: "passkey password sign in sessions devices recovery",
  appearance: APPEARANCE,
  privacy: "data export download delete account"
};

const DEVELOPER_KEYWORDS = {
  keys: "token",
  webhooks: "webhook slack teams discord google chat alerts",
  widget: "embed form",
  integrations: "connect connections apps wordpress github",
  docs: "api reference quick start mcp"
};

const CLIENT_KEYWORDS = {
  prospects: "prospect leads outreach",
  proposals: "proposal quote",
  widget: "embed form enquiries"
};

/** @param {{ look: boolean, agency: boolean }} options agency: whether the Clients page draws its tabs for this account
 * @returns the Settings, Developers and Clients tabs as search results, from the lists the pages draw their tabs from */
export function tabJumpItems({ look, agency }) {
  const items = (section, hint, tabs, keywords, path) =>
    tabs.map(([key, label]) => ({
      id: `section-${section}-${key}`,
      label,
      hint,
      keywords: keywords[key],
      path: path(key)
    }));
  const settingsKeywords = look
    ? { ...SETTINGS_KEYWORDS, general: `${SETTINGS_KEYWORDS.general} appearance ${APPEARANCE} time zone` }
    : SETTINGS_KEYWORDS;
  return [
    ...items("settings", "Settings", settingsTabs(look), settingsKeywords, settingsTabPath),
    ...items("developers", "Developers", DEVELOPER_TABS, DEVELOPER_KEYWORDS, (key) => `/beta/developers/${key}`),
    ...(agency
      ? items(
          "clients",
          "Clients",
          CLIENT_TABS.filter(([key]) => key !== "clients"),
          CLIENT_KEYWORDS,
          (key) => `/beta/agency?tab=${key}`
        )
      : [])
  ];
}
