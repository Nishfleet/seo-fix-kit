import { useEffect, useState } from "react";
import { Metric } from "../../components/Metric.jsx";
import { TableExport } from "../../components/TableExport.jsx";
import { formatCount } from "../../lib/format.js";
import { fetchDataAssets } from "../../lib/requests.js";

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
