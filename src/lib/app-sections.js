import { SOCIAL_LEADS_ENABLED } from "../../shared/feature-switches.js";

export const APP_SECTIONS = [
  { key: "overview", icon: "home", label: "Home", path: "/beta", tab: true, keywords: "overview dashboard fix next" },
  {
    key: "reports",
    icon: "file",
    label: "Reports",
    path: "/beta/reports",
    tab: true,
    keywords: "saved audits fix packs"
  },
  {
    key: "sites",
    icon: "browser",
    label: "Sites",
    path: "/beta/sites",
    tab: true,
    keywords: "domains verify ownership weekly checks large crawl connected accounts"
  },
  {
    key: "aiVisibility",
    icon: "sparkle",
    label: "AI visibility",
    path: "/beta/ai-visibility",
    keywords: "ai answers questions mentions citations brand name competitors perplexity chatgpt gemini track a site"
  },
  ...(SOCIAL_LEADS_ENABLED
    ? [
        {
          key: "leads",
          icon: "message",
          label: "Leads",
          path: "/beta/leads",
          keywords: "people asking for seo help social"
        }
      ]
    : []),
  {
    key: "agency",
    icon: "queue",
    newLookIcon: "people",
    label: "Clients",
    path: "/beta/agency",
    keywords: "agency client portal link archived"
  },
  {
    key: "developers",
    icon: "code",
    label: "Developers",
    path: "/beta/developers",
    group: "build",
    keywords: "alerts api keys webhooks widget"
  },
  {
    key: "billing",
    icon: "settings",
    label: "Settings",
    path: "/beta/settings",
    group: "build",
    keywords: "billing plan payments security appearance language account"
  }
];

export function sectionFromPath(pathname = "") {
  if (pathname === "/beta/admin") return "admin";
  if (pathname === "/beta/look") return "look";
  if (pathname.startsWith("/beta/billing") || pathname.startsWith("/beta/settings")) return "billing";
  if (pathname.startsWith("/beta/reports/")) return "report";
  if (pathname === "/beta/reports") return "reports";
  if (pathname === "/beta/sites") return "sites";
  if (/^\/beta\/sites\/[^/]*\/?$/.test(pathname)) return "site";
  if (pathname === "/beta/ai-visibility") return "aiVisibility";
  if (pathname === "/beta/leads" && SOCIAL_LEADS_ENABLED) return "leads";
  if (pathname === "/beta/agency") return "agency";
  if (pathname === "/beta/developers" || pathname.startsWith("/beta/developers/")) return "developers";
  return "overview";
}
