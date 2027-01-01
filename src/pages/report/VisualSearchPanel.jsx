import { formatCount } from "../../lib/format.js";
import { KeywordRankRow } from "./ImportedDataPanels.jsx";
import { Link } from "../../lib/router.jsx";
import { forCount } from "../../../shared/for-count.js";

function changeText(change) {
  if (change === null || change === undefined) return "";
  return ` · ${change > 0 ? "+" : ""}${change}% vs the 28 days before`;
}

function tips(audit) {
  const list = [
    audit.reason === "store"
      ? "Show each product on a plain background, uncropped and at least 1200 px wide, so Lens can match a photo to it."
      : "Use original, sharp photos at least 1200 px wide; Lens favours the source of an image over copies.",
    "Put the main image in the page’s HTML, not only behind a script, and list it in your structured data.",
    audit.altShare !== null && audit.altShare < 90
      ? `Describe what each image shows in its alt text: only ${audit.altShare}% of your images have it now.`
      : "Keep alt text and the words around each image specific: product name, colour, model."
  ];
  if (audit.reason === "store")
    list.push("Keep price and availability in Product markup so Lens can show a buyable result.");
  return list;
}

export default function VisualSearchPanel({ audit }) {
  const lead =
    audit.reason === "store"
      ? "Shoppers point their camera at a product, or circle it on screen, and Google shows where to buy it."
      : `Your pages carry about ${audit.imagesPerPage} ${forCount(audit.imagesPerPage, "image", "images")} each. People who search with a photo or circle an image on screen can land on them.`;
  return (
    <section className="keyword-rank-panel" aria-labelledby="visual-search-title">
      <div className="section-heading">
        <p className="beta-eyebrow">Visual search</p>
        <h2 id="visual-search-title">Google Lens and Circle to Search</h2>
        <p>{lead}</p>
      </div>
      {audit.connected ? (
        audit.clicks || audit.impressions ? (
          <div className="keyword-rank-grid">
            <KeywordRankRow
              label={
                <>
                  {formatCount(audit.clicks)} {forCount(audit.clicks, "click", "clicks")}
                </>
              }
              title="From Lens and Circle to Search"
              detail={
                <>
                  {formatCount(audit.impressions)} {forCount(audit.impressions, "impression", "impressions")}
                  {changeText(audit.change)}
                </>
              }
              proof={(audit.pages || [])
                .filter((page) => page.clicks > 0)
                .slice(0, 3)
                .map((page) => `${page.path} ${formatCount(page.clicks)}`)
                .join(" · ")}
              tone={audit.change !== null && audit.change < 0 ? "is-lost" : "is-live"}
            />
            {(audit.pages || []).slice(0, 5).map((page) => (
              <KeywordRankRow
                key={page.path}
                label={
                  <>
                    {formatCount(page.clicks)} {forCount(page.clicks, "click", "clicks")}
                  </>
                }
                title={page.path}
                detail={
                  <>
                    {formatCount(page.impressions)} {forCount(page.impressions, "impression", "impressions")}
                  </>
                }
                proof={
                  page.previousClicks ? (
                    <>
                      {formatCount(page.previousClicks)} {forCount(page.previousClicks, "click", "clicks")} the 28 days
                      before
                    </>
                  ) : (
                    "New in visual search"
                  )
                }
                tone={page.clicks >= page.previousClicks ? "is-live" : "is-lost"}
              />
            ))}
          </div>
        ) : (
          <p>
            No visits from Lens or Circle to Search in the last 28 days yet. These steps help Google match your images.
          </p>
        )
      ) : (
        <div className="app-card-actions">
          <p>Connect Search Console to see how many visits these searches bring and which pages they land on.</p>
          <Link className="action-link" to="/beta/sites">
            Connect Search Console
          </Link>
        </div>
      )}
      <ul className="visual-search-tips">
        {tips(audit).map((tip) => (
          <li key={tip}>{tip}</li>
        ))}
      </ul>
    </section>
  );
}
