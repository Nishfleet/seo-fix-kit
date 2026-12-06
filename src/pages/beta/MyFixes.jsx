import { useQuery } from "@tanstack/react-query";
import { Link } from "../../lib/router.jsx";
import { dueText, localDay } from "../../lib/repair-board.js";
import { loadMyFixes } from "../../lib/requests.js";

export default function MyFixes() {
  const query = useQuery({ queryKey: ["team", "my-fixes"], queryFn: loadMyFixes, staleTime: 60_000 });
  const fixes =
    /** @type {Array<{ reportId: string, issueId: string, title: string, pageLabel: string, host: string, dueOn: string }>} */ (
      query.data?.fixes || []
    );
  if (!fixes.length) return null;
  const today = query.data?.today || localDay();
  const overdue = fixes.filter((fix) => fix.dueOn && fix.dueOn < today).length;
  return (
    <section className="app-card my-fixes" aria-labelledby="my-fixes-title">
      <div className="app-card-head">
        <h2 id="my-fixes-title">My fixes</h2>
        <span className="my-fixes-count">
          {overdue ? <>{overdue} overdue · </> : ""}
          {fixes.length === 1 ? "1 assigned to you" : <>{fixes.length} assigned to you</>}
        </span>
      </div>
      <ul className="my-fixes-list">
        {fixes.slice(0, 8).map((fix) => (
          <li key={`${fix.reportId}:${fix.issueId}`}>
            <Link className="my-fixes-row" to={`/beta/reports/${encodeURIComponent(fix.reportId)}#repair`}>
              <span className="my-fixes-title">
                <strong>{fix.title}</strong>
                <small>{[fix.host, fix.pageLabel].filter(Boolean).join(" · ")}</small>
              </span>
              <span
                className={`due-chip ${fix.dueOn && fix.dueOn < today ? "overdue" : fix.dueOn === today ? "today" : ""}`}
              >
                {dueText(fix.dueOn, today) || "No due date"}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
