import { formatCount } from "../../lib/format.js";
import { KeywordRankRow } from "./ImportedDataPanels.jsx";
import { forCount } from "../../../shared/for-count.js";

const HINTS = {
  schema: "Add Product markup to every product page.",
  offer: "Give each offer a price, currency and stock status.",
  identifiers: "Add the GTIN, or the brand and maker part number.",
  content: "Add a product image and a description of 50 words or more.",
  policies: "Mark up your shipping and returns once on your Organization.",
  ratings: "Show customer ratings with aggregateRating.",
  variants: "Group sizes and colours in a ProductGroup.",
  crawlers: "Let OAI-SearchBot, PerplexityBot and Googlebot read your store.",
  feed: "Match your Merchant Center feed to each page's price and stock."
};

function FreeListings({ listings }) {
  return (
    <>
      <h3>Free Shopping listings</h3>
      <p>
        {formatCount(listings.clicks)} {forCount(listings.clicks, "click", "clicks")} from{" "}
        {formatCount(listings.impressions)} {forCount(listings.impressions, "impression", "impressions")} (
        {listings.ctr}%) over the last {listings.days} {forCount(listings.days, "day", "days")}, across{" "}
        {listings.products} {forCount(listings.products, "product", "products")}.
      </p>
      <div className="keyword-rank-grid">
        {listings.top.map((row) => (
          <KeywordRankRow
            key={row.offerId}
            label={forCount(row.clicks, "1 click", `${formatCount(row.clicks)} clicks`)}
            title={row.title}
            detail={forCount(
              row.impressions,
              `1 impression · ${row.ctr}% click rate`,
              `${formatCount(row.impressions)} impressions · ${row.ctr}% click rate`
            )}
            proof={row.link ? row.label : ""}
            tone="is-live"
          />
        ))}
        {listings.unclicked.map((row) => (
          <KeywordRankRow
            key={row.offerId}
            label="0 clicks"
            title={row.title}
            detail={forCount(row.impressions, "1 impression", `${formatCount(row.impressions)} impressions`)}
            proof="Seen but never clicked. Check the title, main image and price."
            tone="is-lost"
          />
        ))}
      </div>
    </>
  );
}

export default function StoreMarkupPanel({ audit }) {
  if (audit.status !== "ready")
    return (
      <section className="keyword-rank-panel" aria-labelledby="store-markup-title">
        <div className="section-heading">
          <p className="beta-eyebrow">Google Shopping</p>
          <h2 id="store-markup-title">How your free listings perform</h2>
        </div>
        <FreeListings listings={audit.freeListings} />
      </section>
    );
  return (
    <section className="keyword-rank-panel" aria-labelledby="store-markup-title">
      <div className="section-heading">
        <p className="beta-eyebrow">AI shopping readiness</p>
        <h2 id="store-markup-title">
          {audit.score}/100 · {audit.grade}
        </h2>
        <p>
          How well Google Shopping, ChatGPT and Perplexity can read the {audit.products}{" "}
          {forCount(audit.products, "product", "products")} on your pages.
          {audit.feedProducts > 0 && (
            <>
              {" "}
              Your Fix Pack includes ready ChatGPT and Perplexity product feeds for {audit.feedProducts}{" "}
              {forCount(audit.feedProducts, "product", "products")}.
            </>
          )}
          {!audit.merchantChecked && " Connect Merchant Center to check your feed against each page."}
        </p>
      </div>
      <div className="keyword-rank-grid">
        {audit.parts.map((part) => (
          <KeywordRankRow
            key={part.id}
            label={
              <>
                {part.points} of {part.max}
              </>
            }
            title={part.label}
            detail={part.points === part.max ? "Done" : "Needs work"}
            proof={part.points === part.max ? "" : HINTS[part.id]}
            tone={part.points === part.max ? "is-live" : "is-lost"}
          />
        ))}
      </div>
      {audit.freeListings && <FreeListings listings={audit.freeListings} />}
    </section>
  );
}
