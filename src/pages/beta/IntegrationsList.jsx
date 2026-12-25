import { useQuery } from "@tanstack/react-query";
import { Icon } from "../../components/Icon.jsx";
import { StatusLabel } from "../../components/look/Look.jsx";
import { Link } from "../../lib/router.jsx";
import {
  bingStatusQuery,
  googleStatusQuery,
  highLevelStatusQuery,
  microsoftAdsStatusQuery,
  openaiAdsStatusQuery
} from "../../lib/integration-status-queries.js";

const TONES = /** @type {const} */ ({ good: "good", warn: "warning", muted: "neutral" });

/** @param {{ isError?: boolean, data?: any }} query */
function stateOf(query) {
  if (query.isError) return { label: "Couldn’t check", tone: "muted" };
  const data = query.data || {};
  if (data.configured === false) return null;
  if (data.eligible === false) return { label: "Paid plans", tone: "muted" };
  if (data.connection?.status === "active" || data.locations?.length) return { label: "Connected", tone: "good" };
  if (data.connection) return { label: "Needs attention", tone: "warn" };
  return { label: "Not connected", tone: "muted" };
}

/** @description Developers, Integrations (new look): one row per integration this server offers. Draw it once every
 * status query has answered, so a row is never shown and then taken away. */
export function IntegrationsList() {
  const google = useQuery(googleStatusQuery);
  const bing = useQuery(bingStatusQuery);
  const microsoft = useQuery(microsoftAdsStatusQuery);
  const openai = useQuery(openaiAdsStatusQuery);
  const highlevel = useQuery(highLevelStatusQuery);
  const rows = [
    {
      name: "Google Search Console and Analytics",
      icon: "search",
      text: "Real queries, clicks and conversions in every audit.",
      state: stateOf(google),
      to: "/beta/sites?google=open"
    },
    {
      name: "Bing Webmaster Tools",
      icon: "browser",
      text: "Links pointing at your pages, checked every audit.",
      state: stateOf(bing),
      to: "/beta/sites?bing=open"
    },
    {
      name: "Microsoft Advertising",
      icon: "receipt",
      text: "Wasted spend and negative keywords.",
      state: stateOf(microsoft),
      to: "/beta/sites?microsoft=open"
    },
    {
      name: "ChatGPT ads",
      icon: "sparkle",
      text: "ChatGPT ad spend next to how often ChatGPT names you.",
      state: stateOf(openai),
      to: "/beta/sites?openai=open"
    },
    {
      name: "HighLevel",
      icon: "people",
      text: "Widget leads become contacts and opportunities.",
      state: stateOf(highlevel),
      href: "#highlevel-title"
    },
    {
      name: "Your CMS",
      icon: "file",
      text: "Publish fixes to WordPress, Ghost, Contentful and more.",
      state: { label: "Per site", tone: "muted" },
      to: "/beta/sites"
    },
    {
      name: "GitHub",
      icon: "code",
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
            <span
              aria-hidden="true"
              className="integrations-mark"
              data-tone={row.state.tone === "good" ? "good" : "neutral"}
            >
              <Icon name={row.icon} size={16} />
            </span>
            <span className="integrations-text">
              <strong>{row.name}</strong>
              <span className="app-card-subtle">{row.text}</span>
            </span>
            <span className="integrations-list-end">
              <StatusLabel className="integrations-state" tone={TONES[row.state.tone]}>
                {row.state.label}
              </StatusLabel>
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
