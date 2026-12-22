import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "../../api.js";
import { Link } from "../../lib/router.jsx";
import { queryKeys } from "../../lib/queries.js";
import { fetchBingWebmasterStatus, fetchGoogleStatus } from "../../lib/requests.js";

/** @param {{ isPending?: boolean, isError?: boolean, data?: any }} query */
function stateOf(query) {
  if (query.isPending) return { label: "Checking…", tone: "muted" };
  if (query.isError) return { label: "Couldn’t check", tone: "muted" };
  const data = query.data || {};
  if (data.configured === false) return null;
  if (data.eligible === false) return { label: "Paid plans", tone: "muted" };
  if (data.connection?.status === "active" || data.locations?.length) return { label: "Connected", tone: "good" };
  if (data.connection) return { label: "Needs attention", tone: "warn" };
  return { label: "Not connected", tone: "muted" };
}

export function IntegrationsList() {
  const google = useQuery({ queryKey: queryKeys.google, queryFn: fetchGoogleStatus });
  const bing = useQuery({ queryKey: queryKeys.bingWebmaster, queryFn: fetchBingWebmasterStatus });
  const microsoft = useQuery({
    queryKey: ["microsoft-ads"],
    queryFn: () => apiFetch("/api/microsoft-ads", { requireOkFlag: false })
  });
  const openai = useQuery({
    queryKey: ["openai-ads"],
    queryFn: () => apiFetch("/api/openai-ads", { requireOkFlag: false })
  });
  const highlevel = useQuery({
    queryKey: ["gohighlevel"],
    queryFn: () => apiFetch("/api/gohighlevel", { requireOkFlag: false })
  });
  const rows = [
    {
      name: "Google Search Console and Analytics",
      text: "Real queries, clicks and conversions in every audit.",
      state: stateOf(google),
      to: "/beta/sites?google=open"
    },
    {
      name: "Bing Webmaster Tools",
      text: "Links pointing at your pages, checked every audit.",
      state: stateOf(bing),
      to: "/beta/sites?bing=open"
    },
    {
      name: "Microsoft Advertising",
      text: "Wasted spend and negative keywords.",
      state: stateOf(microsoft),
      to: "/beta/sites?microsoft=open"
    },
    {
      name: "ChatGPT ads",
      text: "ChatGPT ad spend next to how often ChatGPT names you.",
      state: stateOf(openai),
      to: "/beta/sites?openai=open"
    },
    {
      name: "HighLevel",
      text: "Widget leads become contacts and opportunities.",
      state: stateOf(highlevel),
      href: "#highlevel-title"
    },
    {
      name: "Your CMS",
      text: "Publish fixes to WordPress, Ghost, Contentful and more.",
      state: { label: "Per site", tone: "muted" },
      to: "/beta/sites"
    },
    {
      name: "GitHub",
      text: "Open a pull request from a report’s fixes.",
      state: { label: "From a report", tone: "muted" },
      to: "/beta/reports"
    }
  ].filter((row) => row.state);
  return (
    <section className="app-card" aria-labelledby="integrations-title">
      <div className="app-card-head">
        <div>
          <h2 id="integrations-title">Integrations</h2>
          <p className="app-card-subtle">
            What’s connected, and where to set it up.{" "}
            <a className="inline-link" href="/integrations">
              All integrations
            </a>
          </p>
        </div>
      </div>
      <ul className="settings-list integrations-list">
        {rows.map((row) => (
          <li key={row.name}>
            <span>
              <strong>{row.name}</strong>
              <span className="app-card-subtle">{row.text}</span>
            </span>
            <span className="integrations-list-end">
              <span className={`integrations-state ${row.state.tone}`}>{row.state.label}</span>
              {row.to ? (
                <Link className="inline-link" to={row.to}>
                  {row.state.tone === "good" ? "Manage" : "Set up"}
                </Link>
              ) : (
                <a className="inline-link" href={row.href}>
                  {row.state.tone === "good" ? "Manage" : "Set up"}
                </a>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
