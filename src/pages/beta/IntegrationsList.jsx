import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { StatusLabel } from "../../components/look/Look.jsx";
import { Link } from "../../lib/router.jsx";
import {
  bingStatusQuery,
  googleStatusQuery,
  highLevelStatusQuery,
  microsoftAdsStatusQuery,
  openaiAdsStatusQuery
} from "../../lib/integration-status-queries.js";
import { rememberIntegrationRows } from "../../lib/report-shape.js";
import { INTEGRATION_ROWS, IntegrationsCard } from "./IntegrationsCard.jsx";

const TONES = /** @type {const} */ ({ good: "good", warn: "warning", muted: "neutral" });

const MARKS = /** @type {const} */ ({
  google: { letters: "G", color: "#4285f4" },
  bing: { letters: "b", color: "#00809d" },
  microsoft: { letters: "M", color: "#0067b8" },
  openai: { letters: "C", color: "#0d8a6a" },
  highlevel: { letters: "HL", color: "#1b6fd8" },
  cms: { letters: "W", color: "#21759b" },
  github: { letters: "GH", color: "#24292f" }
});

/** @param {{ kind: keyof typeof MARKS }} props
 * The partner's mark: its initials on a tile in its brand colour, drawn here rather than copied from a logo file. */
function PartnerMark({ kind }) {
  const { letters, color } = MARKS[kind];
  return (
    <svg data-mark={kind} focusable="false" viewBox="0 0 32 32">
      <rect fill={color} height="32" rx="8" width="32" />
      <text
        dominantBaseline="central"
        fill="#fff"
        fontSize={letters.length > 1 ? 12 : 16}
        fontWeight="700"
        textAnchor="middle"
        x="16"
        y="16.5"
      >
        {letters}
      </text>
    </svg>
  );
}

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
  const setUps = {
    google: { state: stateOf(google), to: "/beta/sites?google=open" },
    bing: { state: stateOf(bing), to: "/beta/sites?bing=open" },
    microsoft: { state: stateOf(microsoft), to: "/beta/sites?microsoft=open" },
    openai: { state: stateOf(openai), to: "/beta/sites?openai=open" },
    highlevel: { state: stateOf(highlevel), href: "#highlevel-title" },
    cms: { state: { label: "Per site", tone: "muted" }, to: "/beta/sites" },
    github: { state: { label: "From a report", tone: "muted" }, to: "/beta/reports" }
  };
  const rows = INTEGRATION_ROWS.map((row) => ({ to: "", href: "", ...row, ...setUps[row.mark] })).filter(
    (row) => row.state
  );
  const shown = rows.map((row) => row.mark).join(" ");
  useEffect(() => rememberIntegrationRows(shown.split(" ")), [shown]);
  return (
    <IntegrationsCard>
      {rows.map((row) => (
        <li key={row.name}>
          <span aria-hidden="true" className="integrations-mark" data-tone={TONES[row.state.tone]}>
            <PartnerMark kind={/** @type {keyof typeof MARKS} */ (row.mark)} />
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
    </IntegrationsCard>
  );
}
