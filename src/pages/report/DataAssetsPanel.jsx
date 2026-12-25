import { useEffect, useState } from "react";
import { Metric } from "../../components/Metric.jsx";
import { TableExport } from "../../components/TableExport.jsx";
import { formatCount } from "../../lib/format.js";
import { fetchDataAssets, runLinkOutreach } from "../../lib/requests.js";
import StatusMessage from "../../StatusMessage.jsx";

/** @param {{ reportId: string, rival: { url: string, title?: string, domain: string } }} props */
function RivalPageGap({ reportId, rival }) {
  const [state, setState] = useState(
    /** @type {{ busy: boolean, gap: any, error: string }} */ ({ busy: false, gap: null, error: "" })
  );

  async function compare() {
    setState({ busy: true, gap: null, error: "" });
    try {
      const payload = await runLinkOutreach(reportId, "rival-gap", {
        rivalUrl: rival.url,
        rivalTitle: rival.title || ""
      });
      setState({ busy: false, gap: payload.gap, error: "" });
    } catch (error) {
      setState({ busy: false, gap: null, error: error.message });
    }
  }

  const { gap } = state;
  return (
    <div>
      {!gap && (
        <button className="app-button-secondary" disabled={state.busy} onClick={compare} type="button">
          {state.busy ? "Comparing…" : `What my page lacks next to ${rival.domain}'s`}
        </button>
      )}
      {state.error && <StatusMessage tone="error">{state.error}</StatusMessage>}
      {gap && (
        <div>
          <p>
            {gap.ourPage ? (
              <>
                Your page {gap.ourPage} next to {gap.rivalUrl}:
              </>
            ) : (
              <>You have no page on this yet. To earn the same links, a new page needs what {gap.rivalUrl} has:</>
            )}
          </p>
          {gap.missing.length ? (
            <ul>
              {gap.missing.map((row) => (
                <li key={row.key}>
                  Theirs has {row.rival}
                  {gap.ourPage ? `; yours has ${row.ours}` : ""}.
                </li>
              ))}
            </ul>
          ) : (
            <p>Your page already has everything theirs gives writers to quote.</p>
          )}
        </div>
      )}
    </div>
  );
}

/** @param {{ reportId: string }} props */
export function DataAssetsPanel({ reportId }) {
  const [assets, setAssets] = useState(/** @type {any} */ (null));

  useEffect(() => {
    let live = true;
    fetchDataAssets(reportId).then(
      (payload) => live && setAssets(payload.assets || null),
      () => live && setAssets(null)
    );
    return () => {
      live = false;
    };
  }, [reportId]);

  if (assets?.status !== "ready" || !assets.ideas?.length) return null;
  const { summary, ideas } = assets;

  return (
    <section className="link-engine-panel" aria-labelledby="data-assets-title">
      <div className="section-heading">
        <p className="beta-eyebrow">Linkable data assets</p>
        <h2 id="data-assets-title">Data worth publishing so links come to you</h2>
        <p>
          Writers link to original numbers. These ideas use data {assets.site} already has: prices in your product
          markup, listings from your crawl, the searches in Search Console that ask for numbers, and the competitor
          pages that earn links for the same idea.
        </p>
      </div>
      <div className="performance-grid">
        <Metric label="Asset ideas" value={formatCount(summary.ideas)} />
        <Metric label="Built on your crawl" value={formatCount(summary.fromCrawl)} />
        <Metric label="Backed by searches" value={formatCount(summary.fromSearchConsole)} />
        <Metric label="Rivals earn links" value={formatCount(summary.withCompetitorProof)} />
      </div>
      <TableExport
        filename="data-asset-ideas"
        label="data asset ideas"
        rows={[
          ["Title", "Type", "Score", "Own data", "Demand", "Who links", "Outline"],
          ...ideas.map((idea) => [
            idea.title,
            idea.typeLabel,
            idea.score,
            idea.feeds.flatMap((feed) => feed.evidence).join("; "),
            idea.signal,
            idea.linkers.join("; "),
            idea.outline.join("; ")
          ])
        ]}
      />
      <div className="keyword-rank-grid">
        {ideas.map((idea) => (
          <article key={idea.id} className={`keyword-rank-row ${idea.feeds.length >= 2 ? "is-live" : ""}`}>
            <div>
              <span>
                {idea.typeLabel} · score {idea.score}/100
              </span>
              <strong>{idea.title}</strong>
              {idea.feeds.map((feed) => (
                <small key={feed.label}>
                  {feed.label}: {feed.evidence.join(". ")}.
                </small>
              ))}
            </div>
            <p>{idea.signal}.</p>
            <details>
              <summary>Who links and what to publish</summary>
              <p>Who links: {idea.linkers.join("; ")}.</p>
              {idea.competitorProof?.[0] && <RivalPageGap reportId={reportId} rival={idea.competitorProof[0]} />}
              <ol>
                {idea.outline.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ol>
            </details>
          </article>
        ))}
      </div>
      <p className="quiet-note">{assets.policy}</p>
    </section>
  );
}
