import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { apiErrorMessage, apiRequest } from "../../api.js";
import { Badge } from "../../components/AppStates.jsx";
import { formatCount } from "../../lib/format.js";
import StatusMessage from "../../StatusMessage.jsx";
import { useFieldErrors } from "../../lib/use-field-errors.jsx";
import DataAllowanceMeter from "../../components/DataAllowanceMeter.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { forCount } from "../../../shared/for-count.js";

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
        {formatCount(summary.total)} {forCount(summary.total, "ad", "ads")}, {formatCount(summary.active)} shown in the
        last 7 days and {formatCount(summary.newLast30Days)} new in the last 30.
        {summary.longestRunning ? (
          <>
            {" "}
            The longest has run {formatCount(summary.longestRunning.days)}{" "}
            {forCount(summary.longestRunning.days, "day", "days")}.
          </>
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

function LibrarySection({ label, data }) {
  if (!data?.on) return null;
  if (data.error) return <p className="field-note">{data.error}</p>;
  if (data.note)
    return (
      <>
        <h4>{label}</h4>
        <p className="field-note">{data.note}</p>
      </>
    );
  return (
    <>
      <h4>{label}</h4>
      {data.euOnly && (
        <p className="field-note">
          {label} shares brand ads only where EU rules require it, so these are its ads shown in{" "}
          {data.countries.join(", ")}.
        </p>
      )}
      {data.ads.length ? (
        <ul className="paid-ads-copy">
          {data.ads.map((ad) => (
            <li key={ad.id}>
              {ad.title || ad.body || ad.advertiser || ad.page}
              {ad.body && ad.title ? <> · {ad.body}</> : null} · {day(ad.started || ad.firstShown)} to{" "}
              {ad.active ? "now" : day(ad.stopped || ad.lastShown)} {ad.active && <Badge tone="good">Running</Badge>}
              {(ad.snapshotUrl || ad.videoUrl) && (
                <>
                  {" "}
                  <a href={ad.snapshotUrl || ad.videoUrl} rel="noopener noreferrer" target="_blank">
                    View
                  </a>
                </>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="field-note">No ads found for this brand here.</p>
      )}
    </>
  );
}

function ChatgptAds({ path, available }) {
  const [state, setState] = useState({ status: "idle", error: "", data: null });
  async function run() {
    setState({ status: "loading", error: "", data: null });
    const { ok, payload } = await apiRequest(path, { method: "POST", body: { chatgpt: true } });
    if (!ok || !payload.ok) {
      setState({ status: "error", error: apiErrorMessage(payload, "That didn’t work. Try again."), data: null });
      return;
    }
    setState({ status: "idle", error: "", data: payload.competitorAds.chatgpt });
  }
  if (!available) return null;
  const data = state.data;
  return (
    <>
      <h3>Ads in ChatGPT answers</h3>
      <p>
        Asks ChatGPT your top 5 tracked keywords and lists the ads it shows. Each new keyword is one paid lookup;
        repeats within a week are free.
      </p>
      <BusyButton className="app-button-secondary" disabled={state.status === "loading"} onClick={run} type="button">
        {state.status === "loading" ? "Asking ChatGPT…" : data ? "Check again" : "Check ChatGPT ads"}
      </BusyButton>
      {state.status === "error" && <StatusMessage tone="error">{state.error}</StatusMessage>}
      {data &&
        (data.advertisers.length ? (
          <div className="search-performance-scroll">
            <table className="search-performance-table">
              <thead>
                <tr>
                  <th scope="col">Advertiser</th>
                  <th scope="col">Keywords</th>
                </tr>
              </thead>
              <tbody>
                {data.advertisers.map((row) => (
                  <tr key={row.domain}>
                    <th scope="row">
                      {row.domain} {row.own && <Badge tone="good">You</Badge>}
                    </th>
                    <td>{row.keywords.join(", ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="field-note">
            ChatGPT showed no ads for {data.sightings.map((row) => `“${row.keyword}”`).join(", ")}.
          </p>
        ))}
    </>
  );
}

export default function CompetitorAdsPanel({ reportId }) {
  const checks = useFieldErrors();
  const domainId = useId();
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
      <DataAllowanceMeter />
      <p>
        Who runs Google ads on the {formatCount(data.keywordsChecked)}{" "}
        {forCount(data.keywordsChecked, "keyword", "keywords")} you track, from your rank checks at no extra cost. Pick
        one to see its ad copy over time
        {data.transparencyAvailable ? " and its ads in Google’s ad library (one paid lookup)" : ""}.
      </p>
      {data.rivals.length > 0 ? (
        <Rivals onPick={look} rivals={data.rivals} />
      ) : (
        <p className="field-note">No ads have shown on your tracked keywords yet.</p>
      )}
      <form
        {...checks.formProps}
        className="content-score-form"
        onSubmit={checks.guard((event) => {
          event.preventDefault();
          look(domain);
        })}
      >
        <label>
          Competitor
          <input
            {...checks.fieldProps(domainId, "Competitor")}
            maxLength={253}
            onChange={(event) => setDomain(event.target.value)}
            placeholder="rival.com"
            required
            value={domain}
          />
        </label>
        {checks.errorFor(domainId)}
        <BusyButton className="app-button-secondary" disabled={lookup.status === "loading"} type="submit">
          {lookup.status === "loading" ? "Looking…" : "See their ads"}
        </BusyButton>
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
          <LibrarySection data={detail.libraries?.meta} label="Meta (Facebook and Instagram)" />
          <LibrarySection data={detail.libraries?.tiktok} label="TikTok" />
        </>
      )}
      <ChatgptAds available={data.transparencyAvailable && data.keywordsChecked > 0} path={path} />
    </>
  );
}
