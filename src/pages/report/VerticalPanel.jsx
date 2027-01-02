import { useState } from "react";
import { apiFetch } from "../../api.js";
import { CopyButton } from "../../components/CopyButton.jsx";
import { startGoogleConnect } from "../../lib/requests.js";
import { formatCount } from "../../lib/format.js";
import StatusMessage from "../../StatusMessage.jsx";
import { KeywordRankRow } from "./ImportedDataPanels.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { forCount } from "../../../shared/for-count.js";

function changeText(change) {
  if (change === null || change === undefined) return "";
  return ` · ${change > 0 ? "+" : ""}${change}% vs the 28 days before`;
}

function topNames(rows = []) {
  return rows
    .filter((row) => row.clicks > 0)
    .slice(0, 3)
    .map((row) => `${row.key} ${formatCount(row.clicks)}`)
    .join(" · ");
}

function SurfaceRow({ title, surface }) {
  if (!surface) return null;
  const sections = topNames(surface.sections);
  const authors = topNames(surface.authors);
  return (
    <KeywordRankRow
      label={
        <>
          {formatCount(surface.clicks)} {forCount(surface.clicks, "click", "clicks")}
        </>
      }
      title={title}
      detail={
        <>
          {formatCount(surface.impressions)} {forCount(surface.impressions, "impression", "impressions")}
          {changeText(surface.change)}
        </>
      }
      proof={[sections && `Sections: ${sections}`, authors && `Authors: ${authors}`].filter(Boolean).join(". ")}
      tone={surface.change !== null && surface.change < 0 ? "is-lost" : "is-live"}
    />
  );
}

function IndexingPing({ indexing, reportId }) {
  const [state, setState] = useState({ status: "idle", message: "", needsScope: false });
  const send = async () => {
    setState({ status: "sending", message: "", needsScope: false });
    try {
      const result = await apiFetch(`/api/reports/${encodeURIComponent(reportId)}/indexing-ping`, {
        method: "POST",
        body: {},
        requireOkFlag: false,
        fallbackError: "Google wasn’t notified. Try again."
      });
      setState({
        status: result.failed ? "error" : "done",
        message: result.failed
          ? `Sent ${result.sent}. Google refused ${result.failed}: ${result.errors?.[0]?.error || ""}`
          : forCount(
              result.sent,
              "Google was asked to recrawl 1 page.",
              `Google was asked to recrawl ${result.sent} pages.`
            ),
        needsScope: false
      });
    } catch (error) {
      setState({ status: "error", message: error.message, needsScope: Boolean(error.payload?.needsScope) });
    }
  };
  const pages = [
    indexing.jobs && forCount(indexing.jobs, "1 job page", `${formatCount(indexing.jobs)} job pages`),
    indexing.livestreams &&
      forCount(indexing.livestreams, "1 livestream page", `${formatCount(indexing.livestreams)} livestream pages`)
  ]
    .filter(Boolean)
    .join(" and ");
  return (
    <div>
      <h3>Tell Google about job and livestream changes</h3>
      <p>
        Google lets job and livestream sites ask for a recrawl within minutes through the Indexing API. Send {pages}
        {indexing.expired ? (
          <>
            , including {formatCount(indexing.expired)} expired {forCount(indexing.expired, "job", "jobs")} to drop
          </>
        ) : (
          ""
        )}
        .
      </p>
      <div className="app-card-actions">
        {state.needsScope ? (
          <button className="app-button-secondary" type="button" onClick={() => startGoogleConnect(["indexing"])}>
            Allow Google pings
          </button>
        ) : (
          <BusyButton
            className="app-button-secondary"
            disabled={state.status === "sending"}
            type="button"
            onClick={send}
          >
            {state.status === "sending" ? "Sending…" : "Notify Google"}
          </BusyButton>
        )}
      </div>
      {state.message && (
        <StatusMessage tone={state.status === "error" ? "error" : "success"}>{state.message}</StatusMessage>
      )}
    </div>
  );
}

export default function VerticalPanel({ audit, reportId }) {
  const verticals = audit.verticals || [];
  const feed = audit.discoverNews;
  return (
    <section className="keyword-rank-panel" aria-labelledby="vertical-title">
      <div className="section-heading">
        <p className="beta-eyebrow">Industry checks</p>
        <h2 id="vertical-title">
          {verticals.length ? verticals.map((item) => item.label).join(" · ") : "Discover and Google News"}
        </h2>
        <p>Google has extra rules for these kinds of pages. We checked each one we found.</p>
      </div>
      {verticals.length > 0 && (
        <div className="keyword-rank-grid">
          {verticals.map((item) => (
            <KeywordRankRow
              key={item.id}
              label={
                <>
                  {formatCount(item.pages)} {item.pages === 1 ? "page" : "pages"}
                </>
              }
              title={item.label}
              detail={item.open ? <>{item.open} to fix</> : "All clear"}
              proof={item.issues.join(" · ")}
              tone={item.open ? "is-lost" : "is-live"}
            />
          ))}
        </div>
      )}
      {audit.images && (
        <p>
          We read the files of {formatCount(audit.images.sampled)} {forCount(audit.images.sampled, "image", "images")}:{" "}
          {formatCount(audit.images.rights)} keep their rights metadata, {formatCount(audit.images.ai)} are labelled as
          AI-made and {formatCount(audit.images.c2pa)} carry Content Credentials.
        </p>
      )}
      {feed && (
        <>
          <h3>Discover and Google News</h3>
          <div className="keyword-rank-grid">
            <SurfaceRow title="Discover" surface={feed.discover} />
            <SurfaceRow title="Google News" surface={feed.googleNews} />
          </div>
        </>
      )}
      {audit.indexing && reportId && <IndexingPing indexing={audit.indexing} reportId={reportId} />}
      {audit.preferredSource && (
        <div>
          <h3>Google favorites button</h3>
          <p>
            Readers who add you to their Google favorites see more of your stories in Top Stories, AI features and
            Discover.
          </p>
          <div className="app-card-actions">
            <CopyButton label="Copy button code" value={audit.preferredSource.snippet} />
            <a className="action-link" href={audit.preferredSource.url} rel="noopener noreferrer" target="_blank">
              Try the link
            </a>
          </div>
        </div>
      )}
    </section>
  );
}
