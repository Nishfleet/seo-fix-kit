import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { CodeBlock } from "../../components/CodeBlock.jsx";
import { formatCount, formatDay } from "../../lib/format.js";
import { queryKeys } from "../../lib/queries.js";
import { Link } from "../../lib/router.jsx";
import { sitePath } from "../../lib/site-paths.js";
import { endSplitTest, loadCmsFixes, saveGoal, startSplitTest } from "../../lib/requests.js";
import { KeywordRankRow } from "./ImportedDataPanels.jsx";
import { TableExport } from "../../components/TableExport.jsx";
import { proofQuery } from "./report-view-queries.js";
import { useFieldErrors } from "../../lib/use-field-errors.jsx";
import { busyControl } from "../../lib/busy-control.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { handOnFocus } from "../../lib/focus-revealed.js";
import { forCount } from "../../../shared/for-count.js";
import { toast } from "../../lib/toast.js";

const GOAL_LABELS = {
  clicks: "Google clicks a month",
  keyEvents: "Leads or sales a month",
  revenue: "Revenue a month"
};
const GOAL_UNMEASURED = {
  clicks: "Connect Search Console to measure",
  keyEvents: "Connect Google Analytics to measure",
  revenue: "Connect Google Analytics to measure"
};
const WORKED_IF_METRIC = { impressions: "times shown in Google", ctr: "click rate", clicks: "clicks" };

/** @param {{ metric: string, result: string }} test */
function workedIfLine(test) {
  const metric = WORKED_IF_METRIC[test.metric] || "clicks";
  if (test.result === "met") return `Worked: ${metric} up by at least 10%.`;
  if (test.result === "not_met") return `Didn’t work yet: ${metric} not up by 10%.`;
  if (test.result === "early_met") return `Early sign it worked: ${metric} up, but under 21 days of data.`;
  if (test.result === "early_not_met") return `Too early to say: ${metric} not up yet, under 21 days of data.`;
  if (test.result === "too_little_data") return `Too little search data to judge ${metric} yet.`;
  return "";
}

const VERDICTS = {
  up: ["More clicks after the fix", "is-live"],
  down: ["Fewer clicks after the fix", "is-lost"],
  flat: ["No clear change yet", ""],
  too_little_data: ["Too few clicks to judge yet", ""],
  winner: ["Changed pages won", "is-live"],
  loser: ["Changed pages lost", "is-lost"],
  no_difference: ["No real difference", ""]
};

const signed = (value) => (value == null ? "new" : `${value >= 0 ? "+" : ""}${value}%`);

function ForecastSection({ forecast }) {
  return (
    <>
      <div className="section-heading">
        <p className="beta-eyebrow">Forecast</p>
        <h2 id="proof-title">
          +{formatCount(forecast.totals.gainAtTop3)} {forCount(forecast.totals.gainAtTop3, "click", "clicks")} a month
          if these searches reach the top 3
        </h2>
        <p>
          {forecast.note}{" "}
          {forecast.totals.withAiOverview > 0 && <>{forecast.totals.withAiOverview} show an AI Overview.</>} At #1: +
          {formatCount(forecast.totals.gainAtTop1)} a month.
        </p>
      </div>
      <TableExport
        filename="click-forecast"
        label="click forecast"
        rows={[
          ["Search", "Page", "Position now", "AI Overview", "Extra clicks a month by target position"],
          ...forecast.rows.map((row) => [
            row.query,
            row.url,
            row.position,
            row.aiOverview ? "Yes" : "No",
            row.targets.map((target) => `#${target.position}: +${target.gain}`).join("; ")
          ])
        ]}
      />
      <div className="keyword-rank-grid">
        {forecast.rows.slice(0, 8).map((row) => (
          <KeywordRankRow
            key={`${row.query}-${row.url}`}
            label={<>Now #{row.position}</>}
            title={row.query}
            detail={row.targets.map((target) => `#${target.position}: +${formatCount(target.gain)}/mo`).join(" · ")}
            proof={row.aiOverview ? "AI Overview shown, so the forecast is lowered." : ""}
            tone="is-live"
          />
        ))}
      </div>
    </>
  );
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** @param {string} text @returns {string | null} the day as YYYY-MM-DD, "" for no day, or null when it can't be read */
function parseDay(text) {
  const value = String(text || "").trim();
  if (!value) return "";
  const iso = value.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const dayFirst = value.match(/^(\d{1,2})(?:st|nd|rd|th)?[\s./-]+([a-z]+\.?|\d{1,2})[\s.,/-]+(\d{4})$/i);
  const parts = iso
    ? [Number(iso[1]), Number(iso[2]), Number(iso[3])]
    : dayFirst
      ? [
          Number(dayFirst[3]),
          /^\d+$/.test(dayFirst[2])
            ? Number(dayFirst[2])
            : MONTHS.indexOf(dayFirst[2].toLowerCase().replace(".", "").slice(0, 3)) + 1,
          Number(dayFirst[1])
        ]
      : null;
  if (!parts) return null;
  const [year, month, day] = parts;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (month < 1 || date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day)
    return null;
  return date.toISOString().slice(0, 10);
}

/** @param {string} iso */
const dayLabel = (iso) => {
  const [year, month, day] = iso.split("-").map(Number);
  const name = MONTHS[month - 1];
  return `${day} ${name[0].toUpperCase()}${name.slice(1)} ${year}`;
};

const exampleDay = () => dayLabel(new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10));

function GoalForm({ reportId, onSaved }) {
  const checks = useFieldErrors();
  const [metric, setMetric] = useState("clicks");
  const [target, setTarget] = useState("");
  const [by, setBy] = useState("");
  const [badDate, setBadDate] = useState(false);
  const save = useMutation({
    mutationFn: (/** @type {string} */ day) =>
      saveGoal(reportId, { metric, target: Number(target) || 0, by: day || null }),
    onSuccess: () => {
      toast("Goal saved.");
      return onSaved();
    }
  });
  const held = busyControl(save.isPending);
  return (
    <form
      {...checks.formProps}
      className="cms-connect-option proof-goal-form"
      onSubmit={checks.guard((event) => {
        event.preventDefault();
        const day = parseDay(by);
        setBadDate(day === null);
        if (day === null) return document.getElementById("goal-by")?.focus();
        if (day) setBy(dayLabel(day));
        save.mutate(day);
      })}
    >
      <label htmlFor="goal-metric">Goal</label>
      <select id="goal-metric" onChange={(event) => setMetric(event.target.value)} value={metric} {...held}>
        {Object.entries(GOAL_LABELS).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
      <label htmlFor="goal-target">Target</label>
      <input
        {...checks.fieldProps("goal-target", "Target")}
        inputMode="numeric"
        min="0"
        onChange={(event) => setTarget(event.target.value)}
        required
        type="number"
        value={target}
        {...held}
      />
      {checks.errorFor("goal-target")}
      <label htmlFor="goal-by">By (optional)</label>
      <input
        aria-describedby={badDate ? "goal-by-error" : undefined}
        aria-invalid={badDate || undefined}
        autoComplete="off"
        id="goal-by"
        onBlur={() => {
          const day = parseDay(by);
          if (day) setBy(dayLabel(day));
          setBadDate(day === null);
        }}
        onChange={(event) => {
          setBy(event.target.value);
          if (badDate && parseDay(event.target.value) !== null) setBadDate(false);
        }}
        placeholder={exampleDay()}
        type="text"
        value={by}
        {...held}
      />
      {badDate && (
        <p className="cms-note cms-error" id="goal-by-error" role="alert">
          {`Write the date like ${exampleDay()}.`}
        </p>
      )}
      <BusyButton
        className="app-button"
        disabled={save.isPending}
        onMouseDown={(event) => event.preventDefault()}
        type="submit"
      >
        Save goal
      </BusyButton>
      {save.error && (
        <p className="cms-note cms-error" role="alert">
          {save.error.message}
        </p>
      )}
    </form>
  );
}

/** @param {{ candidates?: Array<{ key: string, value: unknown, pageUrl: string }> }} [fixes] */
const splitTestOps = (fixes) =>
  (fixes?.candidates || []).filter((op) => op.value !== null && /^(title|description)$/.test(op.key));

function SplitTestStart({ reportId, connected, onStarted }) {
  const [script, setScript] = useState("");
  const fixes = useQuery({ queryKey: queryKeys.cmsFixes(reportId), queryFn: () => loadCmsFixes(reportId) });
  const ops = splitTestOps(fixes.data);
  const enough = new Set(ops.map((op) => op.pageUrl)).size >= 2;
  const start = useMutation({
    mutationFn: () => startSplitTest(reportId, { name: `Titles and descriptions, ${formatDay(Date.now())}`, ops }),
    onSuccess: (data) => {
      setScript(data.script);
      onStarted();
    }
  });
  if (!connected)
    return (
      <p className="quiet-note">
        A split test is measured with Google Search Console data. Connect Search Console to start one.
      </p>
    );
  if (fixes.isPending) return null;
  if (fixes.data && !enough && !script)
    return (
      <p className="quiet-note">
        A split test needs title or description fixes on at least two pages. This report has none to test yet.
      </p>
    );
  return (
    <div className="split-test-start">
      <p className="quiet-note">
        Ship the title and description fixes to half of the pages at the edge and keep the other half as they are. After
        a few weeks of Search Console data you see whether the change won.
      </p>
      <BusyButton className="app-button" disabled={start.isPending} onClick={() => start.mutate()} type="button">
        Start a split test
      </BusyButton>
      {(start.error || fixes.error) && (
        <p className="cms-note cms-error" role="alert">
          {(start.error || fixes.error).message}
        </p>
      )}
      {script && (
        <>
          <p>Deploy this Cloudflare Worker on your site’s route. It changes only the test pages.</p>
          <CodeBlock code={script} />
        </>
      )}
    </div>
  );
}

export default function ProofPanel({ reportId, forecast, host = "" }) {
  const client = useQueryClient();
  const proof = useQuery(proofQuery(reportId));
  const refresh = () => client.invalidateQueries({ queryKey: queryKeys.proof(reportId) });
  const stop = useMutation({
    mutationFn: (testId) => endSplitTest(reportId, testId),
    onSuccess: refresh,
    onError: (error) => toast(error.message, { tone: "error" })
  });
  const data = proof.data?.locked ? null : proof.data;
  if (!forecast && !data) return null;
  return (
    <section className="keyword-rank-panel" aria-labelledby="proof-title">
      {forecast ? (
        <ForecastSection forecast={forecast} />
      ) : (
        <div className="section-heading">
          <p className="beta-eyebrow">Proof</p>
          <h2 id="proof-title">What your fixes did</h2>
        </div>
      )}
      {data && !data.connected && (
        <p className="cms-note">
          Connect Google Search Console on the Sites page to measure clicks before and after each fix.
          {host && (
            <>
              {" "}
              <Link className="rr6-connect-link" to={`${sitePath(host)}#connections`}>
                Connect Search Console →
              </Link>
            </>
          )}
        </p>
      )}
      {data?.impact?.length > 0 && (
        <>
          <h3>Before and after each fix</h3>
          <TableExport
            filename="fix-impact"
            label="before and after each fix"
            rows={[
              [
                "Fix",
                "Applied",
                "Status",
                "Clicks before",
                "Clicks after",
                "Change",
                "Days after",
                "Verdict",
                "Key events before",
                "Key events after",
                "Calls before",
                "Calls after"
              ],
              ...data.impact.map((row) => [
                row.label,
                String(row.appliedAt || "").slice(0, 10),
                row.status,
                data.connected ? row.before?.clicks : "",
                data.connected ? row.after?.clicks : "",
                data.connected ? row.clicksChange : "",
                row.daysAfter,
                data.connected && row.status === "measured" ? VERDICTS[row.verdict]?.[0] : "",
                row.before?.keyEvents,
                row.after?.keyEvents,
                row.calls?.before,
                row.calls?.after
              ])
            ]}
          />
          <div className="keyword-rank-grid">
            {data.impact.map((row) => (
              <KeywordRankRow
                key={row.id}
                label={formatDay(row.appliedAt)}
                title={row.label}
                detail={
                  !data.connected ? (
                    "Connect Search Console to measure"
                  ) : row.status === "waiting" ? (
                    <>
                      Measuring until {row.readyOn}.{row.workedIf ? <> {row.workedIf.text}</> : null}
                    </>
                  ) : (
                    <>
                      {formatCount(row.before.clicks)} → {formatCount(row.after.clicks)}{" "}
                      {forCount(row.after.clicks, "click", "clicks")} ({signed(row.clicksChange)}) over {row.daysAfter}{" "}
                      {forCount(row.daysAfter, "day", "days")}
                    </>
                  )
                }
                proof={
                  row.status === "measured" ? (
                    <>
                      {data.connected && (
                        <>
                          {row.workedIf ? <>{workedIfLine(row.workedIf)} </> : null}
                          {VERDICTS[row.verdict][0]}.
                        </>
                      )}
                      {data.hasAnalytics ? (
                        <>
                          {" "}
                          Leads and sales: {row.before.keyEvents} → {row.after.keyEvents}.
                        </>
                      ) : (
                        ""
                      )}
                      {row.calls ? (
                        <>
                          {" "}
                          Calls from CallRail (organic): {row.calls.before} → {row.calls.after}.
                        </>
                      ) : (
                        ""
                      )}
                    </>
                  ) : (
                    ""
                  )
                }
                tone={data.connected && row.status === "measured" ? VERDICTS[row.verdict][1] : ""}
              />
            ))}
          </div>
        </>
      )}
      {data && (
        <>
          <h3>Goals</h3>
          <div className="keyword-rank-grid proof-goals">
            {data.goals.map((goal) => (
              <KeywordRankRow
                key={goal.metric}
                label={goal.current === null ? null : <>{goal.percent}%</>}
                title={GOAL_LABELS[goal.metric]}
                detail={
                  goal.current === null ? (
                    GOAL_UNMEASURED[goal.metric]
                  ) : (
                    <>
                      {formatCount(goal.current)} of {formatCount(goal.target)} in the last 30 days
                    </>
                  )
                }
                proof={
                  goal.daysLeft != null ? (
                    <>
                      {goal.daysLeft} {goal.daysLeft === 1 ? "day" : "days"} left.
                    </>
                  ) : (
                    ""
                  )
                }
                tone={goal.percent >= 100 ? "is-live" : ""}
              />
            ))}
          </div>
          <GoalForm onSaved={refresh} reportId={reportId} />
          <h3>Split tests</h3>
          {data.splitTests.map((test) => (
            <KeywordRankRow
              key={test.id}
              label={
                <>
                  {test.testPages} test · {test.controlPages} control {forCount(test.controlPages, "page", "pages")}
                </>
              }
              title={test.name}
              detail={
                test.status === "running" ? (
                  <>Running, first result on {test.readyOn}</>
                ) : (
                  <>Uplift {signed(test.uplift)} against the control pages</>
                )
              }
              proof={
                test.status === "measured" ? (
                  VERDICTS[test.verdict][0]
                ) : test.endedAt ? (
                  ""
                ) : (
                  <button ref={handOnFocus} className="action-link" onClick={() => stop.mutate(test.id)} type="button">
                    Stop test
                  </button>
                )
              }
              tone={test.status === "measured" ? VERDICTS[test.verdict][1] : ""}
            />
          ))}
          <SplitTestStart connected={data.connected} onStarted={refresh} reportId={reportId} />
        </>
      )}
    </section>
  );
}
