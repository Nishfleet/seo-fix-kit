import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { apiErrorMessage, apiRequest } from "../../api.js";
import { Badge } from "../../components/AppStates.jsx";
import { formatCount } from "../../lib/format.js";
import StatusMessage from "../../StatusMessage.jsx";

const day = (value) => String(value || "").slice(0, 10) || "—";

function LibraryLinks({ links }) {
  return (
    <>
      <a href={links.google} rel="noopener noreferrer" target="_blank">
        Google ads
      </a>{" "}
      ·{" "}
      <a href={links.meta} rel="noopener noreferrer" target="_blank">
        Meta ads
      </a>
    </>
  );
}

function Rivals({ rivals, onPick }) {
  return (
    <div className="search-performance-scroll">
      <table className="search-performance-table">
        <thead>
          <tr>
            <th scope="col">Advertiser</th>
            <th scope="col">Your keywords</th>
            <th scope="col">Share of checks</th>
            <th scope="col">Latest ad</th>
            <th scope="col">Ad libraries</th>
          </tr>
        </thead>
        <tbody>
          {rivals.map((rival) => (
            <tr key={rival.domain}>
              <th scope="row">
                <button className="action-link" onClick={() => onPick(rival.domain)} type="button">
                  {rival.domain}
                </button>
              </th>
              <td>{formatCount(rival.keywordCount)}</td>
              <td>{rival.share}%</td>
              <td>{rival.sample?.title || "—"}</td>
              <td>
                <LibraryLinks links={rival.links} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CopyHistory({ rows }) {
  if (!rows.length)
    return <p className="field-note">None of its ads showed on your tracked keywords in the last 180 days.</p>;
  return (
    <div className="search-performance-scroll">
      <table className="search-performance-table">
        <thead>
          <tr>
            <th scope="col">Ad</th>
            <th scope="col">Keywords</th>
            <th scope="col">First seen</th>
            <th scope="col">Last seen</th>
            <th scope="col">Times seen</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={`${row.title}-${row.description}`}>
              <th scope="row">
                <strong>{row.title}</strong>
                <br />
                {row.description}
              </th>
              <td>{row.keywords.join(", ")}</td>
              <td>{day(row.firstSeen)}</td>
              <td>{day(row.lastSeen)}</td>
              <td>{formatCount(row.timesSeen)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Transparency({ data }) {
  const { summary, ads } = data;
  if (!ads.length) return <p className="field-note">Google’s ad library shows no ads for this domain here.</p>;
  return (
    <>
      <p className="field-note">
        {formatCount(summary.total)} ads, {formatCount(summary.active)} shown in the last 7 days and{" "}
        {formatCount(summary.newLast30Days)} new in the last 30.
        {summary.longestRunning ? (
          <> The longest has run {formatCount(summary.longestRunning.days)} days.</>
        ) : null}{" "}
        {data.cached ? "From a recent check, at no cost." : "One paid lookup."}
      </p>
      <div className="search-performance-scroll">
        <table className="search-performance-table">
          <thead>
            <tr>
              <th scope="col">Ad</th>
              <th scope="col">Format</th>
              <th scope="col">First shown</th>
              <th scope="col">Last shown</th>
              <th scope="col">Days running</th>
            </tr>
          </thead>
          <tbody>
            {ads.map((ad) => (
              <tr key={ad.creativeId}>
                <th scope="row">
                  {ad.previewUrl ? (
                    <a href={ad.previewUrl} rel="noopener noreferrer" target="_blank">
                      {ad.advertiser || ad.creativeId}
                    </a>
                  ) : (
                    ad.advertiser || ad.creativeId
                  )}{" "}
                  {ad.active && <Badge tone="good">Running</Badge>}
                </th>
                <td>{ad.format}</td>
                <td>{day(ad.firstShown)}</td>
                <td>{day(ad.lastShown)}</td>
                <td>{ad.daysRunning ? formatCount(ad.daysRunning) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export default function CompetitorAdsPanel({ reportId }) {
  const path = `/api/reports/${encodeURIComponent(reportId)}/competitor-ads`;
  const overview = useQuery({
    queryKey: ["competitor-ads", reportId],
    queryFn: async () => {
      const { ok, payload } = await apiRequest(path, { method: "POST", body: {} });
      return ok && payload.ok ? payload.competitorAds : null;
    }
  });
  const [domain, setDomain] = useState("");
  const [lookup, setLookup] = useState({ status: "idle", error: "", data: null });
  async function look(value) {
    const competitor = String(value || "").trim();
    if (!competitor) return;
    setDomain(competitor);
    setLookup({ status: "loading", error: "", data: null });
    const { ok, payload } = await apiRequest(path, { method: "POST", body: { competitor } });
    if (!ok || !payload.ok) {
      setLookup({ status: "error", error: apiErrorMessage(payload, "That didn’t work. Try again."), data: null });
      return;
    }
    setLookup({ status: "idle", error: "", data: payload.competitorAds.competitor });
  }
  const data = overview.data;
  if (!data) return null;
  const detail = lookup.data;
  return (
    <>
      <h3>Competitors’ ads</h3>
      <p>
        Who runs Google ads on the {formatCount(data.keywordsChecked)} keywords you track, from your rank checks at no
        extra cost. Pick one to see its ad copy over time
        {data.transparencyAvailable ? " and its ads in Google’s ad library (one paid lookup)" : ""}.
      </p>
      {data.rivals.length > 0 ? (
        <Rivals onPick={look} rivals={data.rivals} />
      ) : (
        <p className="field-note">No ads have shown on your tracked keywords yet.</p>
      )}
      <form
        className="content-score-form"
        onSubmit={(event) => {
          event.preventDefault();
          look(domain);
        }}
      >
        <label>
          Competitor
          <input
            maxLength={253}
            onChange={(event) => setDomain(event.target.value)}
            placeholder="rival.com"
            required
            value={domain}
          />
        </label>
        <button className="app-button-secondary" disabled={lookup.status === "loading"} type="submit">
          {lookup.status === "loading" ? "Looking…" : "See their ads"}
        </button>
      </form>
      {lookup.status === "error" && <StatusMessage tone="error">{lookup.error}</StatusMessage>}
      {detail && (
        <>
          <h4>
            {detail.domain} · <LibraryLinks links={detail.links} />
          </h4>
          <CopyHistory rows={detail.serpCopy} />
          {detail.transparency ? (
            <Transparency data={detail.transparency} />
          ) : (
            detail.transparencyNote && <p className="field-note">{detail.transparencyNote}</p>
          )}
        </>
      )}
    </>
  );
}
