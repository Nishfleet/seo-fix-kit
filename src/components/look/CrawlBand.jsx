import { Link } from "../../lib/router.jsx";

const KEY_LABELS = { critical: "Losing points", warning: "Warnings", fixed: "Fixed" };

/** @param {{ cells: Array<{ state: string, pages: number }>, label?: string }} props
 */
export function CrawlBand({ cells, label }) {
  return (
    <span
      aria-hidden={label ? undefined : true}
      aria-label={label}
      className="nl-band"
      role={label ? "img" : undefined}
    >
      {cells.map((cell, index) => (
        <i data-state={cell.state} key={index} />
      ))}
    </span>
  );
}

/** @param {{ rows: Array<{ key: string, label: string, href?: string, cells: Array<{ state: string, pages: number }>, pages: number, losing: number, meta?: import("react").ReactNode }>, per: number, formatCount?: (value: number) => string }} props
 */
export function CrawlBandRows({ rows, per, formatCount = (value) => value.toLocaleString("en-GB") }) {
  return (
    <div className="nl-bands">
      <ul className="nl-band-list">
        {rows.map((row) => {
          const name = `${row.label}: ${formatCount(row.pages)} pages, ${formatCount(row.losing)} losing points`;
          const body = (
            <>
              <span className="nl-band-name">{row.label}</span>
              <CrawlBand cells={row.cells} />
              <span className="nl-band-meta">{row.meta}</span>
            </>
          );
          return (
            <li key={row.key}>
              {row.href ? (
                <Link aria-label={name} className="nl-band-row" to={row.href}>
                  {body}
                </Link>
              ) : (
                <div aria-label={name} className="nl-band-row" role="group">
                  {body}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <CrawlBandKey per={per} />
    </div>
  );
}

/** @param {{ per: number }} props */
export function CrawlBandKey({ per }) {
  return (
    <p className="nl-band-key">
      <span>{per === 1 ? "Each square is a page" : `Each square is ${per} pages`}</span>
      {Object.entries(KEY_LABELS).map(([state, text]) => (
        <span key={state}>
          <i aria-hidden="true" data-state={state} />
          {text}
        </span>
      ))}
    </p>
  );
}
