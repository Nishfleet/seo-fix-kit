import { extractionCsvRows } from "../../../shared/custom-extraction.js";
import { TableExport } from "../../components/TableExport.jsx";
import { formatCount } from "../../lib/format.js";

function pathOf(url) {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}` || "/";
  } catch {
    return url;
  }
}

export default function ExtractionPanel({ extraction }) {
  const rules = extraction.rules || [];
  const pages = extraction.pages || [];
  return (
    <section className="crawl-inventory-panel" aria-labelledby="extraction-title">
      <div className="section-heading">
        <p className="beta-eyebrow">Custom extraction</p>
        <h2 id="extraction-title">
          What your {rules.length === 1 ? "rule" : <>{rules.length} rules</>} found on {formatCount(pages.length)}{" "}
          {pages.length === 1 ? "page" : "pages"}
        </h2>
        <p>Read from each page after it loaded in a browser. The CSV has every page and every match count.</p>
      </div>
      <TableExport filename="extraction" label="extraction results" rows={extractionCsvRows(extraction)} />
      {rules.map((rule, index) => {
        const matched = pages.filter((row) => row.results[index]?.values.length);
        return (
          <div className="crawl-inventory-grid" key={`${rule.label}-${index}`}>
            <article className="crawl-inventory-row">
              <span>
                Found on {formatCount(rule.pagesMatched)} of {formatCount(pages.length)}
              </span>
              <strong>{rule.name}</strong>
              <small>{rule.label}</small>
              {rule.error && <p>Problem: {rule.error}</p>}
            </article>
            {matched.slice(0, 12).map((row) => (
              <article className="crawl-inventory-row" key={`${index}-${row.url}`}>
                <span>{formatCount(row.results[index].count)} found</span>
                <strong>{row.results[index].values.join(" | ")}</strong>
                <small>{pathOf(row.url)}</small>
              </article>
            ))}
          </div>
        );
      })}
    </section>
  );
}
