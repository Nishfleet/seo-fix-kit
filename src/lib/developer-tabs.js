export const DEVELOPER_TABS = [
  ["keys", "API keys"],
  ["webhooks", "Webhooks and chat"],
  ["widget", "Audit widget"],
  ["integrations", "Integrations"],
  ["docs", "Docs"]
];

export function developerTabFromPath(pathname = "") {
  const key = pathname.replace(/^\/beta\/developers\/?/, "").split("/")[0];
  return DEVELOPER_TABS.some(([tab]) => tab === key) ? key : "keys";
}
