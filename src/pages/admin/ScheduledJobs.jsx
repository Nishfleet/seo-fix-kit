import { formatDate } from "../../lib/format.js";

const STATE_LABELS = { failed: "Failed", degraded: "Items failing", cut_short: "Cut short", running: "Running" };

const ageText = (minutes) => (minutes === null || minutes === undefined ? "never" : `${minutes} min ago`);

/** @param {{ summary?: { lanes?: Array<{ lane: string, startedMinutesAgo: number | null, finishedMinutesAgo: number | null, staleReason: string }>, jobs?: Array<{ name: string, state: string, processed: number, failed: number, error: string, lastOkAt: string }>, problems?: string[] } }} props
 */
export function ScheduledJobs({ summary }) {
  const lanes = summary?.lanes || [];
  const jobs = summary?.jobs || [];
  const problems = summary?.problems || [];
  const staleLanes = lanes.filter((lane) => lane.staleReason).length;
  return (
    <section className="admin-panel fix-queue-panel" aria-labelledby="scheduled-jobs-title">
      <div className="section-heading queue-heading">
        <div>
          <p className="beta-eyebrow">Scheduled jobs</p>
          <h2 id="scheduled-jobs-title">Cron lanes and jobs</h2>
        </div>
        <div className="queue-summary">
          <span>Stale lanes {staleLanes}</span>
          <span>Jobs not ok {jobs.length}</span>
          <span>Alerts {problems.length}</span>
        </div>
      </div>
      {problems.length > 0 && (
        <ul>
          {problems.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      <div className="fix-queue-list">
        {lanes.map((lane) => (
          <article className="fix-queue-card" key={lane.lane}>
            <div className="fix-queue-main">
              <div>
                <span className={`status-pill${lane.staleReason ? " critical" : " notice"}`}>
                  {lane.staleReason ? "Stale" : "Fresh"}
                </span>
                <h3>{lane.lane}</h3>
                <p>
                  Started {ageText(lane.startedMinutesAgo)} · finished {ageText(lane.finishedMinutesAgo)}
                </p>
              </div>
            </div>
          </article>
        ))}
        {jobs.map((job) => (
          <article className="fix-queue-card" key={job.name}>
            <div className="fix-queue-main">
              <div>
                <span className={`status-pill${job.state === "failed" ? " critical" : " warning"}`}>
                  {STATE_LABELS[job.state] || job.state}
                </span>
                <h3>{job.name}</h3>
                <p>
                  {job.failed} of {job.processed} items failed · last ok{" "}
                  {job.lastOkAt ? formatDate(job.lastOkAt) : "never"}
                </p>
                {job.error && <p>{job.error}</p>}
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
