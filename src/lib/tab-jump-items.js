import { settingsTabPath, settingsTabs } from "../pages/billing/settings-tabs.js";
import { CLIENT_TABS } from "./client-tabs.js";
import { DEVELOPER_TABS } from "./developer-tabs.js";

const APPEARANCE = "theme dark light system mode";
const REGION = "language region time zone timezone date format email report language";

const SETTINGS_KEYWORDS = {
  general: "sign-in email address change email",
  billing:
    "plan pricing upgrade pro agency workspace white label payments payment history invoice receipt subscription cancel card free trial fix packs paid data usage limit credits add-ons referral discount student nonprofit",
  notifications:
    "email updates site alerts audit results tips offers marketing unsubscribe lost links new links fixes due push",
  team: "invite teammate members roles require a passkey for teammates sso single sign-on",
  security:
    "passkey password sign in sessions devices where you're signed in sign out everywhere allowed networks ip allowlist recovery contact account activity history",
  appearance: `${APPEARANCE} ${REGION}`,
  privacy: "data export download my data delete account share search terms anonymously"
};

const DEVELOPER_KEYWORDS = {
  keys: "token access read only expiry spend limit",
  webhooks: "webhook slack microsoft teams discord google chat alerts channel endpoint url secret",
  widget: "embed code form preview",
  integrations:
    "connect connections apps google search console analytics ga4 bing webmaster tools microsoft advertising ads chatgpt openai highlevel crm cms wordpress ghost contentful github pull request",
  docs: "api reference quick start mcp server endpoints curl"
};

const CLIENT_KEYWORDS = {
  prospects: "prospect leads outreach find businesses to pitch check a list csv upload who needs you most",
  proposals: "proposal quote price booking follow up",
  widget: "embed form enquiries problems your widget shows crm webhook hubspot pipedrive zapier"
};

const SITE_CONNECTIONS =
  "google search console analytics ga4 plausible fathom matomo posthog umami core web vitals speed microsoft clarity server logs access log callrail phone calls ai crawlers ai search history bing agent desk issue trackers google sheets linear jira bigquery looker studio youtube marketplaces vercel netlify deploy";

/** @param {{ look: boolean, agency: boolean, sites?: { host?: string, status?: string }[], reports?: { id: string, reportPath?: string }[], onSignOut?: () => void }} options
 *   agency: whether this account has the Agency Workspace; sites and reports: the account's, newest report first
 * @returns the search results for what sits inside a page and for the actions: connections of a site, report branding,
 *   adding a site or a client, and signing out */
export function deepJumpItems({ look, agency, sites = [], reports = [], onSignOut }) {
  const verified = sites.filter((site) => site.status === "verified" && site.host);
  const latest = reports[0];
  const report = latest ? latest.reportPath || `/beta/reports/${latest.id}` : "";
  const connectionsOf = (host) => `/beta/sites/${encodeURIComponent(host)}#connections`;
  const connections =
    verified.length > 1
      ? verified.map(({ host }) => ({
          id: `section-site-connections-${host}`,
          label: "Site connections",
          hint: host,
          keywords: `${SITE_CONNECTIONS} ${host}`,
          path: connectionsOf(host)
        }))
      : [
          {
            id: "section-site-connections",
            label: "Site connections",
            hint: "Go to",
            keywords: SITE_CONNECTIONS,
            path: verified.length ? connectionsOf(verified[0].host) : "/beta/sites"
          }
        ];
  return [
    ...connections,
    ...(agency && report
      ? [
          {
            id: "section-branding",
            label: "Report branding",
            hint: "Share and white-label",
            keywords: "white label logo colours agency name",
            path: look ? `${report}?panel=branding#share` : `${report}#share`
          }
        ]
      : []),
    {
      id: "add-site",
      label: "Add a site",
      hint: "Action",
      keywords: "new domain verify",
      path: "/beta/sites#add-site"
    },
    ...(agency
      ? [
          {
            id: "add-client",
            label: "Add a client",
            hint: "Action",
            keywords: "new intake",
            path: "/beta/agency#add-client"
          }
        ]
      : []),
    ...(onSignOut
      ? [
          {
            id: "sign-out",
            label: "Sign out",
            hint: "Action",
            asks: ["sign out", "sign-out", "signout", "log out", "log-out", "logout"],
            run: onSignOut
          }
        ]
      : [])
  ];
}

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
    ? { ...SETTINGS_KEYWORDS, general: `${SETTINGS_KEYWORDS.general} appearance ${APPEARANCE} ${REGION}` }
    : SETTINGS_KEYWORDS;
  return [
    ...items("settings", "Settings", settingsTabs(look), settingsKeywords, settingsTabPath),
    ...items("developers", "Developers", DEVELOPER_TABS, DEVELOPER_KEYWORDS, (key) => `/beta/developers/${key}`),
    ...(agency
      ? [
          ...items(
            "clients",
            "Clients",
            CLIENT_TABS.filter(([key]) => key !== "clients"),
            CLIENT_KEYWORDS,
            (key) => `/beta/agency?tab=${key}`
          ),
          {
            id: "section-clients-settings",
            label: "Client emails",
            hint: "Clients",
            keywords: "sender name reply-to new client form intake link",
            path: "/beta/agency?tab=settings"
          }
        ]
      : [])
  ];
}
