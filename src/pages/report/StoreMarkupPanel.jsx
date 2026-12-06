import { KeywordRankRow } from "./ImportedDataPanels.jsx";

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

export default function StoreMarkupPanel({ audit }) {
  return (
    <section className="keyword-rank-panel" aria-labelledby="store-markup-title">
      <div className="section-heading">
        <p className="beta-eyebrow">AI shopping readiness</p>
        <h2 id="store-markup-title">
          {audit.score}/100 · {audit.grade}
        </h2>
        <p>
          How well Google Shopping, ChatGPT and Perplexity can read the {audit.products} products on your pages.
          {audit.feedProducts > 0 && (
            <> Your Fix Pack includes ready ChatGPT and Perplexity product feeds for {audit.feedProducts} products.</>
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
    </section>
  );
}
