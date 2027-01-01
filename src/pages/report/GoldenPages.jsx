import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "../../lib/queries.js";
import { loadGoldenPages } from "../../lib/requests.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { forCount } from "../../../shared/for-count.js";

const percent = (value) => `${Math.round((Number(value) || 0) * 1000) / 10}%`;
const number = (value) => new Intl.NumberFormat().format(Math.round(Number(value) || 0));

function pathOf(url) {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
}

function signed(value, format) {
  const text = format(Math.abs(value));
  return value > 0 ? `+${text}` : value < 0 ? `−${text}` : text;
}

function Measurement({ item }) {
  if (item.status === "not-applied") return <span>Baseline saved. Apply the new title to start measuring.</span>;
  if (item.status === "waiting")
    return (
      <span>
        Applied. The first reading comes a week after Google picks it up ({item.days || 0}{" "}
        {forCount(item.days, "day", "days")} so far).
      </span>
    );
  const label =
    item.status === "done" ? "After 28 days" : forCount(item.days, "After 1 day", `After ${item.days} days`);
  return (
    <span>
      {label}: {percent(item.after.ctr)} click rate, was {percent(item.before.ctr)} (
      {signed(item.change.ctrPoints * 100, (value) =>
        forCount(Math.round(value * 10) / 10, "1 point", `${Math.round(value * 10) / 10} points`)
      )}
      , {signed(item.change.clicksPer28Days, number)}{" "}
      {forCount(Math.abs(item.change.clicksPer28Days), "click", "clicks")} per 28 days)
    </span>
  );
}

/** @param {string} reportId */
const goldenPagesQuery = (reportId) => ({
  queryKey: [...queryKeys.cmsFixes(reportId), "golden"],
  queryFn: () => loadGoldenPages(reportId)
});

/** @param {import("@tanstack/react-query").QueryClient} queryClient @param {{ reportId: string }} props
 * @returns {Promise<unknown>} settles once the golden pages are loaded */
export const warm = (queryClient, { reportId }) => queryClient.ensureQueryData(goldenPagesQuery(reportId));

export default function GoldenPages({ reportId, busy, onWrite }) {
  const { data } = useQuery({ ...goldenPagesQuery(reportId), enabled: Boolean(reportId) });
  const golden = data?.golden;
  if (!data?.unlocked || !golden) return null;
  const writable = golden.pages.filter((page) => page.crawled);
  const measured = new Map((data.baselines || []).map((item) => [item.pageUrl, item]));
  const missed = golden.pages.reduce((sum, page) => sum + page.missedClicks, 0);
  return (
    <section className="golden-pages" aria-labelledby="golden-pages-title">
      <div className="golden-pages-head">
        <div>
          <h4 id="golden-pages-title">Pages that show up but don’t get clicked</h4>
          <p className="cms-note">
            {golden.pages.length ? (
              <>
                {golden.pages.length} page{golden.pages.length === 1 ? "" : "s"}{" "}
                {golden.pages.length === 1 ? "gets" : "get"} about {number(missed)} fewer{" "}
                {forCount(missed, "click", "clicks")} than your own site gets at the same positions. Each one is indexed
                and has a clean canonical. We write the new title and description from the searches it already appears
                for.
              </>
            ) : (
              "Every page in Google’s top 10 gets the clicks your site usually gets at that position."
            )}
          </p>
        </div>
        {writable.length > 0 && (
          <BusyButton
            className="app-button"
            disabled={busy}
            onClick={() => onWrite(writable.map((page) => page.pageUrl))}
            type="button"
          >
            {busy ? "Writing…" : <>Write {writable.length} from top searches</>}
          </BusyButton>
        )}
      </div>
      {golden.pages.length > 0 && (
        <ul className="golden-pages-list">
          {golden.pages.map((page) => {
            const tracked = measured.get(page.url);
            return (
              <li key={page.url}>
                <div className="golden-pages-row">
                  <strong>{pathOf(page.url)}</strong>
                  <span className="golden-pages-gap">
                    {number(page.missedClicks)} {forCount(page.missedClicks, "click", "clicks")} short
                  </span>
                </div>
                <p className="golden-pages-meta">
                  Position {page.position} · {percent(page.ctr)} click rate against {percent(page.expectedCtr)} for your
                  site · {number(page.impressions)} {forCount(page.impressions, "impression", "impressions")}
                </p>
                <p className="golden-pages-meta">Top searches: {page.queries.map((query) => query.query).join(", ")}</p>
                {!page.crawled && (
                  <p className="golden-pages-meta">
                    Not in this crawl, so it can’t be written yet. Crawl it next time.
                  </p>
                )}
                {tracked && (
                  <p className="golden-pages-meta">
                    <Measurement item={tracked} />
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {golden.blocked.length > 0 && (
        <details className="golden-pages-blocked">
          <summary>{golden.blocked.length} held back until indexing or canonicals are fixed</summary>
          <ul>
            {golden.blocked.map((page) => (
              <li key={page.url}>
                {pathOf(page.url)}: {page.reason}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
