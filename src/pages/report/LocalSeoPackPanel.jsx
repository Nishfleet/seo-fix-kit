import { KeywordRankRow } from "./ImportedDataPanels.jsx";
import { TableExport } from "../../components/TableExport.jsx";

const STATUS = {
  listed: (row) => (row.nap === "phone-differs" ? ["Listed, phone differs", "is-lost"] : ["Listed", "is-live"]),
  missing: () => ["Missing", "is-lost"],
  unchecked: () => ["Check by hand", ""]
};

export default function LocalSeoPackPanel({ pack }) {
  const { citations, reviews, profile } = pack;
  const rows = [...citations.missing, ...citations.listed, ...citations.unchecked];
  return (
    <section className="keyword-rank-panel" aria-labelledby="local-pack-title">
      <div className="section-heading">
        <p className="beta-eyebrow">Local SEO pack</p>
        <h2 id="local-pack-title">What the businesses beating you on Maps have that you don't</h2>
        <p>
          {citations.checked > 0 &&
            `Listed on ${citations.listed.length} of ${citations.checked} directories we checked for ${pack.businessName}. `}
          {reviews &&
            `You have ${reviews.yours} Google reviews; the businesses that take the map pack most often have up to ${reviews.leaderMost}. `}
          {reviews?.behind && `Target: ${reviews.target} reviews.`}
        </p>
        {(profile.listedName || profile.category) && (
          <p className="quiet-note">
            Your Maps listing: {profile.listedName || pack.businessName}
            {profile.category && `, ${profile.category}`}
            {profile.rating !== null && `, ${profile.rating} stars`}
            {profile.leaderCategory && `. Local leaders mostly use "${profile.leaderCategory.category}"`}.
          </p>
        )}
      </div>
      {reviews?.leaders?.length > 0 && (
        <TableExport
          filename="map-pack-leaders"
          label="map pack leaders"
          rows={[
            ["Business", "Top 3 at grid points", "Reviews", "Rating"],
            ...reviews.leaders.map((leader) => [leader.name, leader.points, leader.ratingCount, leader.rating])
          ]}
        />
      )}
      {reviews?.leaders?.length > 0 && (
        <div className="keyword-rank-grid">
          {reviews.leaders.map((leader) => (
            <KeywordRankRow
              key={leader.name}
              label={`Top 3 at ${leader.points} grid points`}
              title={leader.name}
              detail={`${leader.ratingCount ?? "?"} reviews${leader.rating ? `, ${leader.rating} stars` : ""}`}
              proof={`You: ${reviews.yours} reviews${reviews.yourRating ? `, ${reviews.yourRating} stars` : ""}.`}
              tone={reviews.yours > (leader.ratingCount || 0) ? "is-live" : "is-lost"}
            />
          ))}
        </div>
      )}
      <TableExport
        filename="directory-listings"
        label="directory listings"
        rows={[
          ["Directory", "Status", "Link"],
          ...rows.map((row) => [row.name, STATUS[row.status](row)[0], row.url || row.submit])
        ]}
      />
      {rows.length > 0 && (
        <div className="search-performance-scroll">
          <table className="search-performance-table">
            <caption className="visually-hidden">Directory listings</caption>
            <thead>
              <tr>
                <th scope="col">Directory</th>
                <th scope="col">Status</th>
                <th scope="col">Link</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const [label] = STATUS[row.status](row);
                return (
                  <tr key={row.id}>
                    <td>{row.name}</td>
                    <td>{label}</td>
                    <td translate="no">
                      <a href={row.url || row.submit} rel="noreferrer" target="_blank">
                        {row.url ? "Open listing" : "Add listing"}
                      </a>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="quiet-note">
        citations.csv in your fix files lists every directory, most important first, with your name, address, phone and
        website filled in to paste.
      </p>
    </section>
  );
}
