import DataAllowanceMeter from "../../components/DataAllowanceMeter.jsx";
import { TableExport } from "../../components/TableExport.jsx";
import { formatDay } from "../../lib/format.js";
import { forCount } from "../../../shared/for-count.js";

function cellTone(rank) {
  if (rank === null) return "is-unknown";
  if (rank > 0 && rank <= 3) return "is-top";
  if (rank > 0 && rank <= 10) return "is-mid";
  return "is-low";
}

function GridMap({ row, size }) {
  return (
    <table
      className={size >= 9 ? "rank-grid is-dense" : "rank-grid"}
      style={{ "--grid-size": size }}
      aria-label={forCount(
        row.cells.length,
        `Google Maps rank for "${row.keyword}" at 1 point`,
        `Google Maps rank for "${row.keyword}" at ${row.cells.length} points`
      )}
    >
      <tbody>
        {Array.from({ length: size }, (_, r) => (
          <tr key={r}>
            {row.cells
              .filter((cell) => cell.row === r)
              .sort((a, b) => a.col - b.col)
              .map((cell) => (
                <td
                  key={cell.col}
                  className={
                    cell.row === (size - 1) / 2 && cell.col === (size - 1) / 2
                      ? `${cellTone(cell.rank)} is-centre`
                      : cellTone(cell.rank)
                  }
                  title={cell.top3.length ? `Top 3 here: ${cell.top3.join(", ")}` : undefined}
                >
                  {cell.rank === null ? "?" : cell.rank > 0 ? cell.rank : "20+"}
                </td>
              ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function LocalRankGridPanel({ grid }) {
  const span = (grid.size - 1) * grid.spacingKm;
  return (
    <section className="keyword-rank-panel" aria-labelledby="rank-grid-title">
      <div className="section-heading">
        <p className="beta-eyebrow">Google Maps rank grid · {grid.market}</p>
        <h2 id="rank-grid-title">Where {grid.business.name} shows on Google Maps nearby</h2>
        <p>
          We searched Google Maps from {grid.size * grid.size} {forCount(grid.size * grid.size, "point", "points")} in a{" "}
          {span} km by {span} km square around your listing, {grid.spacingKm} km apart. The centre square is your
          business. Green is the top 3 (the local pack), amber is 4 to 10, red is lower or not listed. Checked{" "}
          {formatDay(grid.checkedAt)}.
        </p>
      </div>
      <DataAllowanceMeter />
      <TableExport
        filename="maps-rank-grid"
        label="Maps rank grid"
        rows={[
          ["Keyword", "Grid row", "Grid column", "Rank", "Top 3 here"],
          ...grid.keywords.flatMap((row) =>
            row.cells.map((cell) => [
              row.keyword,
              cell.row + 1,
              cell.col + 1,
              cell.rank === null ? "" : cell.rank > 0 ? cell.rank : "20+",
              cell.top3.join("; ")
            ])
          )
        ]}
      />
      <div className="rank-grid-list">
        {grid.keywords.map((row) => (
          <article key={row.keyword} className="rank-grid-card">
            <h3>{row.keyword}</h3>
            <GridMap row={row} size={grid.size} />
            <p>
              Top 3 at {row.summary.top3} of {row.summary.points} {forCount(row.summary.points, "point", "points")},
              listed at {row.summary.found}.
              {row.summary.averageRank !== null && <> Average rank {row.summary.averageRank}.</>}
            </p>
            {row.rivals.length > 0 && (
              <p className="quiet-note">
                Who takes the top 3 instead:{" "}
                {row.rivals
                  .map((rival) =>
                    forCount(rival.points, `${rival.name} (1 point)`, `${rival.name} (${rival.points} points)`)
                  )
                  .join(", ")}
                .
              </p>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
