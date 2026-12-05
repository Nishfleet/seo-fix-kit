export const APP_SECTIONS = [
  { key: "overview", icon: "home", label: "Overview", path: "/beta" },
  { key: "reports", icon: "file", label: "Reports", path: "/beta/reports" },
  { key: "sites", icon: "browser", label: "Sites", path: "/beta/sites" },
  { key: "aiVisibility", icon: "sparkle", label: "AI visibility", path: "/beta/ai-visibility" },
  { key: "agency", icon: "queue", label: "Clients", path: "/beta/agency" },
  { key: "developers", icon: "code", label: "Alerts & API", path: "/beta/developers" },
  { key: "billing", icon: "card", label: "Billing", path: "/beta/billing" }
];

export function sectionFromPath(pathname = "") {
  if (pathname === "/beta/admin") return "admin";
  if (pathname.startsWith("/beta/billing")) return "billing";
  if (pathname.startsWith("/beta/reports/")) return "report";
  if (pathname === "/beta/reports") return "reports";
  if (pathname === "/beta/sites") return "sites";
  if (pathname === "/beta/ai-visibility") return "aiVisibility";
  if (pathname === "/beta/agency") return "agency";
  if (pathname === "/beta/developers") return "developers";
  return "overview";
}
