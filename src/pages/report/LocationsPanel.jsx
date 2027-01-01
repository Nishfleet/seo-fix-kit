import { Metric } from "../../components/Metric.jsx";
import { TableExport } from "../../components/TableExport.jsx";
import { forCount } from "../../../shared/for-count.js";

const PAGE_LABEL = { ok: "Works", broken: "Broken", "not crawled": "Not checked" };

function matchLabel(row) {
  if (row.landing === "homepage" || row.page !== "ok" || (row.phoneOnPage === null && row.addressOnPage === null))
    return "–";
  const missing = [row.phoneOnPage === false && "phone", row.addressOnPage === false && "address"].filter(Boolean);
  return missing.length ? `Missing ${missing.join(" and ")}` : "Matches";
}

function reviewLabel(row) {
  if (row.reviews === null) return "–";
  const rating = row.rating ? `${row.rating}★ · ` : "";
  return forCount(
    row.reviews,
    `${rating}1 review${row.unanswered ? `, ${row.unanswered} unanswered` : ""}`,
    `${rating}${row.reviews} reviews${row.unanswered ? `, ${row.unanswered} unanswered` : ""}`
  );
}

export default function LocationsPanel({ audit }) {
  return (
    <section className="content-policy-panel" aria-labelledby="locations-title">
      <div className="section-heading">
        <p className="beta-eyebrow">Locations</p>
        <h2 id="locations-title">
          Your {audit.total} Google {forCount(audit.total, "listing", "listings")}, one by one
        </h2>
        <p>
          Each listing should link to its own working page that shows the same address and phone, with its reviews
          answered.
        </p>
      </div>
      <div className="performance-grid">
        <Metric label="Listings" value={audit.total} />
        <Metric label="Link to homepage" value={audit.homepage} />
        <Metric label="Broken pages" value={audit.broken} />
        <Metric label="Details don't match" value={audit.mismatched} />
      </div>
      <TableExport
        filename="locations"
        label="locations"
        rows={[
          [
            "Location",
            "Address",
            "Maps link",
            "Links to",
            "Page",
            "Address and phone",
            "Reviews",
            "Rating",
            "Unanswered"
          ],
          ...audit.rows.map((row) => [
            row.name,
            row.address,
            row.mapsUrl,
            row.landing === "homepage" ? "Homepage" : row.url,
            PAGE_LABEL[row.page] || row.page,
            matchLabel(row),
            row.reviews,
            row.rating,
            row.unanswered
          ])
        ]}
      />
      <div className="search-performance-scroll">
        <table className="search-performance-table">
          <thead>
            <tr>
              <th scope="col">Location</th>
              <th scope="col">Links to</th>
              <th scope="col">Page</th>
              <th scope="col">Address and phone</th>
              <th scope="col">Reviews</th>
            </tr>
          </thead>
          <tbody>
            {audit.rows.map((row) => (
              <tr key={`${row.name}-${row.address}`}>
                <th scope="row">
                  {row.mapsUrl ? (
                    <a href={row.mapsUrl} rel="noreferrer" target="_blank">
                      {row.name}
                    </a>
                  ) : (
                    row.name
                  )}
                  <small className="quiet-note">{row.address}</small>
                </th>
                <td>
                  {row.landing === "homepage" ? (
                    "Homepage"
                  ) : (
                    <a href={row.url} rel="noreferrer" target="_blank">
                      {new URL(row.url).pathname}
                    </a>
                  )}
                </td>
                <td>{PAGE_LABEL[row.page] || row.page}</td>
                <td>{matchLabel(row)}</td>
                <td>{reviewLabel(row)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {audit.shown < audit.total && (
        <p className="quiet-note">
          Showing the first {audit.shown} of {audit.total} {forCount(audit.total, "listing", "listings")}.
        </p>
      )}
    </section>
  );
}
