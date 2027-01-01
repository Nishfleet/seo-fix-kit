import { MAP_STATES } from "../../lib/map-states.js";
import { perSquareLabel } from "../../lib/crawl-band.js";
import { Link } from "../../lib/router.jsx";

const cellState = (key) => (key === "clean" ? "fine" : key);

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

/** @description A row that links is named by the words on it; `name` labels only a row that links nowhere.
 * @param {{ rows: Array<{ key: string, label: string, href?: string, cells?: Array<{ state: string, pages: number }>, visual?: import("react").ReactNode, pages: number, losing: number, meta?: import("react").ReactNode, name?: string, sub?: string }>, head?: import("react").ReactNode, showKey?: boolean, per: number, keyNote?: string, formatCount?: (value: number) => string }} props
 */
export function CrawlBandRows({
  rows,
  per,
  head,
  keyNote,
  showKey = true,
  formatCount = (value) => value.toLocaleString("en-GB")
}) {
  return (
    <div className="nl-bands">
      {head}
      <ul className="nl-band-list">
        {rows.map((row) => {
          const name =
            row.name ||
            `${row.label}: ${formatCount(row.pages)} ${row.pages === 1 ? "page" : "pages"}, ${formatCount(row.losing)} with critical problems`;
          const body = (
            <>
              <span className="nl-band-name" title={row.label}>
                <span className="nl-host-cell">{row.label}</span>
                {row.sub && <small className="nl-band-sub">{row.sub}</small>}
              </span>
              {row.visual || <CrawlBand cells={row.cells || []} />}
              <span className="nl-band-meta">{row.meta}</span>
            </>
          );
          return (
            <li key={row.key}>
              {row.href ? (
                <Link className="nl-band-row" to={row.href}>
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
      {showKey && (
        <CrawlBandKey
          note={keyNote}
          per={per}
          states={[...new Set(rows.flatMap((row) => (row.cells || []).map((cell) => cell.state)))]}
        />
      )}
    </div>
  );
}

/** @param {{ per: number, states?: string[], note?: string }} props */
export function CrawlBandKey({ per, states, note }) {
  return (
    <p className="nl-band-key">
      <span>{note || perSquareLabel(per)}</span>
      {MAP_STATES.filter((state) => !states || states.includes(cellState(state.key))).map((state) => (
        <span key={state.key}>
          <i aria-hidden="true" data-state={cellState(state.key)} />
          {state.label}
        </span>
      ))}
    </p>
  );
}
