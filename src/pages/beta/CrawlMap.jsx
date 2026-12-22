import { Link } from "../../lib/router.jsx";
import { TONES, countBy, crawlMapSections, sectionSummary } from "../../lib/crawl-map.js";

export function CrawlMap({ pages, previous, reportPath }) {
  const sections = crawlMapSections(pages, previous);
  if (!sections.length) return null;
  const counts = countBy(sections);
  const tones = TONES.filter(([key]) => key !== "fixed" || previous);
  return (
    <section className="crawl-map" aria-labelledby="crawl-map-title">
      <div className="crawl-map-head">
        <h2 id="crawl-map-title">Every page, by section</h2>
        {reportPath && (
          <Link className="app-card-link" to={`${reportPath}#pages`}>
            Open the pages in the report
          </Link>
        )}
      </div>
      <ul className="crawl-map-sections">
        {sections.map((section) => (
          <li key={section.label} aria-label={sectionSummary(section)}>
            <span className="crawl-map-label" aria-hidden="true">
              <code>{section.label}</code>
              <span>{section.pages.length.toLocaleString("en-US")} pages</span>
            </span>
            <span className="crawl-map-squares" aria-hidden="true">
              {section.pages.map((page, index) => (
                <span className={`crawl-map-square ${page.tone}`} key={`${page.path}-${index}`} title={page.path} />
              ))}
            </span>
          </li>
        ))}
      </ul>
      <ul className="crawl-map-legend" aria-label="Key">
        {tones.map(([key, label]) => (
          <li key={key}>
            <span className={`crawl-map-square ${key}`} aria-hidden="true" />
            {label} <span className="crawl-map-count">{counts[key].toLocaleString("en-US")}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
