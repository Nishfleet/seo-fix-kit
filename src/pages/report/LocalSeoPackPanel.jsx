import { KeywordRankRow } from "./ImportedDataPanels.jsx";
import { TableExport } from "../../components/TableExport.jsx";
import { forCount } from "../../../shared/for-count.js";

const STATUS = {
  listed: (row) => (row.nap === "phone-differs" ? ["Listed, phone differs", "is-lost"] : ["Listed", "is-live"]),
  missing: () => ["Missing", "is-lost"],
  unchecked: () => ["Check by hand", ""]
};

const pace = (perMonth) => (perMonth === null || perMonth === undefined ? "" : `, +${perMonth} a month`);

export default function LocalSeoPackPanel({ pack, reviewTrend = null }) {
  const { citations, reviews, profile } = pack;
  const trend = new Map((reviewTrend?.rivals || []).map((rival) => [rival.name, rival.perMonth]));
  const rows = [...citations.missing, ...citations.listed, ...citations.unchecked];
  return (
    <section className="keyword-rank-panel" aria-labelledby="local-pack-title">
      <div className="section-heading">
        <p className="beta-eyebrow">Local SEO pack</p>
        <h2 id="local-pack-title">What the businesses beating you on Maps have that you don't</h2>
        <p>
          {citations.checked > 0 && (
            <>
              Listed on {citations.listed.length} of {citations.checked}{" "}
              {forCount(citations.checked, "directory", "directories")} we checked for {pack.businessName}.{" "}
            </>
          )}
          {reviews && (
            <>
              You have {reviews.yours} Google {forCount(reviews.yours, "review", "reviews")}; the businesses that take
              the map pack most often have up to {reviews.leaderMost}.{" "}
            </>
          )}
          {reviews?.behind && (
            <>
              Target: {reviews.target} {forCount(reviews.target, "review", "reviews")}.
            </>
          )}
        </p>
        {reviewTrend && (
          <p className="quiet-note">
            New reviews over the last {reviewTrend.days} {forCount(reviewTrend.days, "day", "days")}: you about{" "}
            {reviewTrend.yours.perMonth ?? "?"} a month
            {reviewTrend.rivals.length > 0 && (
              <>
                ;{" "}
                {reviewTrend.rivals
                  .slice(0, 3)
                  .map((rival) => `${rival.name} about ${rival.perMonth}`)
                  .join(", ")}
              </>
            )}
            .
          </p>
        )}
        {(profile.listedName || profile.category) && (
          <p className="quiet-note">
            Your Maps listing: {profile.listedName || pack.businessName}
            {profile.category && <>, {profile.category}</>}
            {profile.rating !== null && (
              <>
                , {profile.rating} {forCount(profile.rating, "star", "stars")}
              </>
            )}
            {profile.leaderCategory && <>. Local leaders mostly use "{profile.leaderCategory.category}"</>}.
          </p>
        )}
      </div>
      {reviews?.leaders?.length > 0 && (
        <TableExport
          filename="map-pack-leaders"
          label="map pack leaders"
          rows={[
            ["Business", "Top 3 at grid points", "Reviews", "New reviews a month", "Rating"],
            ...reviews.leaders.map((leader) => [
              leader.name,
              leader.points,
              leader.ratingCount,
              trend.get(leader.name) ?? "",
              leader.rating
            ])
          ]}
        />
      )}
      {reviews?.leaders?.length > 0 && (
        <div className="keyword-rank-grid">
          {reviews.leaders.map((leader) => (
            <KeywordRankRow
              key={leader.name}
              label={
                <>
                  Top 3 at {leader.points} grid {forCount(leader.points, "point", "points")}
                </>
              }
              title={leader.name}
              detail={
                <>
                  {leader.ratingCount ?? "?"} {forCount(leader.ratingCount ?? "?", "review", "reviews")}
                  {pace(trend.get(leader.name))}
                  {leader.rating ? (
                    <>
                      , {leader.rating} {forCount(leader.rating, "star", "stars")}
                    </>
                  ) : (
                    ""
                  )}
                </>
              }
              proof={
                <>
                  You: {reviews.yours} {forCount(reviews.yours, "review", "reviews")}
                  {pace(reviewTrend?.yours?.perMonth)}
                  {reviews.yourRating ? (
                    <>
                      , {reviews.yourRating} {forCount(reviews.yourRating, "star", "stars")}
                    </>
                  ) : (
                    ""
                  )}
                  .
                </>
              }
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
      {citations.gap?.sources?.length > 0 && (
        <>
          <h3>Where your Maps rivals are listed and you aren&apos;t</h3>
          <p className="quiet-note">
            Sites that mention {citations.gap.rivalsChecked.join(", ")} by name and phone, but not you, most shared
            first.
          </p>
          <TableExport
            filename="rival-citations"
            label="rival citations"
            rows={[
              ["Site", "Rivals listed", "Example listing", "Add yours"],
              ...citations.gap.sources.map((row) => [
                row.name,
                row.rivals.join(", "),
                row.example,
                row.submit || `https://${row.domain}/`
              ])
            ]}
          />
          <div className="search-performance-scroll">
            <table className="search-performance-table">
              <caption className="visually-hidden">Where your Maps rivals are listed</caption>
              <thead>
                <tr>
                  <th scope="col">Site</th>
                  <th scope="col">Rivals listed</th>
                  <th scope="col">Link</th>
                </tr>
              </thead>
              <tbody>
                {citations.gap.sources.map((row) => (
                  <tr key={row.domain}>
                    <td translate="no">{row.name}</td>
                    <td>{row.rivals.join(", ")}</td>
                    <td translate="no">
                      <a href={row.example} rel="noreferrer" target="_blank">
                        See a rival&apos;s listing
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <p className="quiet-note">
        citations.csv in your fix files lists every directory, most important first, with your name, address, phone and
        website filled in to paste.
      </p>
    </section>
  );
}
