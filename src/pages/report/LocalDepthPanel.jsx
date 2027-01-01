import { useQuery } from "@tanstack/react-query";
import { Fragment, lazy, Suspense, useId, useState } from "react";
import { CopyButton } from "../../components/CopyButton.jsx";
import { Metric } from "../../components/Metric.jsx";
import { draftReviewReplies, postReviewReply } from "../../lib/requests.js";
import { reviewRepliesQuery } from "./report-view-queries.js";
import StatusMessage from "../../StatusMessage.jsx";
import { useFieldErrors } from "../../lib/use-field-errors.jsx";
import GbpEditor from "./GbpEditor.jsx";
import LocalBaselinePanel from "./LocalBaselinePanel.jsx";
import GooglePosts from "./GooglePosts.jsx";
import ReviewWatch from "./ReviewWatch.jsx";
import ReviewThemes from "./ReviewThemes.jsx";
import { KeywordRankRow } from "./ImportedDataPanels.jsx";
import { TableExport } from "../../components/TableExport.jsx";
import { HelpLink } from "../../components/HelpLink.jsx";
import { LISTING_STATES, blocksPublishing, isListingProblem } from "../../../shared/gbp-status.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { forCount } from "../../../shared/for-count.js";
import { settleForm } from "../../lib/settle-field.js";

const ReviewSources = lazy(() => import("./ReviewSources.jsx"));

function ProfileStatus({ statuses }) {
  if (!statuses?.length) return null;
  const tone = (state) => (blocksPublishing(state) ? "critical" : isListingProblem(state) ? "warning" : "notice");
  return (
    <>
      <h3>Profile status</h3>
      <ul className="profile-status-list">
        {statuses.map((row) => (
          <li key={row.name}>
            <span>{row.title || row.name}</span>
            <span className={`status-pill ${tone(row.state)}`}>{LISTING_STATES[row.state] || row.state}</span>
          </li>
        ))}
      </ul>
      {statuses.some((row) => blocksPublishing(row.state)) && (
        <StatusMessage tone="error">
          Scheduled posts and automatic review replies are paused for a suspended or disabled profile until Google
          restores it.
        </StatusMessage>
      )}
    </>
  );
}

const STARS = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };

function delta(now, before, unit = "") {
  if (now === null || before === null || now === before) return "no change";
  const diff = Math.round((now - before) * 10) / 10;
  return `${diff > 0 ? "+" : ""}${diff}${unit}`;
}

function VoiceSection({ voice, compare }) {
  const previous = new Map((compare?.keywords || []).map((row) => [row.keyword, row]));
  return (
    <>
      <h3>
        Share of local voice <HelpLink article="maps-rankings" label="Maps rankings" />
      </h3>
      <p className="quiet-note">
        How often you make the Google Maps top 3 across the grid around your business, and who leads where you
        don&apos;t.
        {compare && <> Compared with the run on {compare.since.slice(0, 10)}.</>}
      </p>
      <TableExport
        filename="share-of-local-voice"
        label="share of local voice"
        rows={[
          ["Keyword", "Your share (%)", "Grid points", "Top competitor", "Competitor share (%)", "Share change (pts)"],
          ...voice.keywords.map((row) => {
            const before = previous.get(row.keyword);
            return [
              row.keyword,
              row.share,
              row.points,
              row.topCompetitor?.name,
              row.topCompetitor?.share,
              before && before.shareNow !== null && before.shareBefore !== null
                ? Math.round((before.shareNow - before.shareBefore) * 10) / 10
                : ""
            ];
          })
        ]}
      />
      <div className="keyword-rank-grid">
        {voice.keywords.map((row) => {
          const before = previous.get(row.keyword);
          return (
            <KeywordRankRow
              key={row.keyword}
              tone={row.topCompetitor && row.topCompetitor.share > row.share ? "is-lost" : "is-live"}
              label={
                <>
                  You {row.share}% of {row.points} {forCount(row.points, "point", "points")}
                </>
              }
              title={row.keyword}
              detail={
                row.topCompetitor ? (
                  <>
                    Top competitor: {row.topCompetitor.name}, {row.topCompetitor.share}%
                  </>
                ) : (
                  "No competitor in the top 3"
                )
              }
              proof={
                before ? (
                  <>
                    Share {delta(before.shareNow, before.shareBefore, " pts")}. Better at {before.better}{" "}
                    {forCount(before.better, "point", "points")}, worse at {before.worse}.
                  </>
                ) : (
                  <>
                    Leads where you're not top 3:{" "}
                    {[...new Set(row.cells.map((cell) => cell.leader).filter(Boolean))].slice(0, 3).join(", ") ||
                      "none"}
                    .
                  </>
                )
              }
            />
          );
        })}
      </div>
    </>
  );
}

const PERFORMANCE_ROWS = [
  ["views", "Profile views"],
  ["calls", "Calls"],
  ["websiteClicks", "Website clicks"],
  ["directions", "Direction requests"],
  ["messages", "Messages"],
  ["bookings", "Bookings"]
];

const YEAR_ROWS = [
  ["calls", "Calls"],
  ["websiteClicks", "Website clicks"],
  ["directions", "Direction requests"]
];

function changeLabel(value) {
  if (value === null || value === undefined) return "";
  return value === 0 ? "no change" : `${value > 0 ? "+" : ""}${value}%`;
}

function PerformanceSection({ performance }) {
  const rows = PERFORMANCE_ROWS.filter(([field]) => performance.current[field] || performance.previous[field]);
  return (
    <>
      <h3>What your Google profile sent you</h3>
      <p className="quiet-note">
        The last {performance.days} {forCount(performance.days, "day", "days")} to {performance.through}, against the{" "}
        {performance.days} {forCount(performance.days, "day", "days")} before, from Google Business Profile.
      </p>
      {rows.length > 0 && (
        <div className="search-performance-scroll">
          <table className="search-performance-table">
            <thead>
              <tr>
                <th scope="col">Action</th>
                <th scope="col">
                  Last {performance.days} {forCount(performance.days, "day", "days")}
                </th>
                <th scope="col">Before</th>
                <th scope="col">Change</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([field, label]) => (
                <tr key={field}>
                  <th scope="row">{label}</th>
                  <td>{performance.current[field]}</td>
                  <td>{performance.previous[field]}</td>
                  <td>{changeLabel(performance.change[field])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {performance.yearOverYear && (
        <>
          <h3>
            {performance.yearOverYear.months} against {performance.yearOverYear.priorMonths}
          </h3>
          <div className="search-performance-scroll">
            <table className="search-performance-table">
              <thead>
                <tr>
                  <th scope="col">Action</th>
                  <th scope="col">{performance.yearOverYear.months}</th>
                  <th scope="col">{performance.yearOverYear.priorMonths}</th>
                  <th scope="col">Change</th>
                </tr>
              </thead>
              <tbody>
                {YEAR_ROWS.map(([field, label]) => (
                  <tr key={field}>
                    <th scope="row">{label}</th>
                    <td>{performance.yearOverYear.current[field]}</td>
                    <td>{performance.yearOverYear.previous[field]}</td>
                    <td>{changeLabel(performance.yearOverYear.change[field])}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {performance.searchTerms.length > 0 && (
        <>
          <h3>Searches that showed your profile</h3>
          <div className="search-performance-scroll">
            <table className="search-performance-table">
              <thead>
                <tr>
                  <th scope="col">Search</th>
                  <th scope="col">People, last 3 months</th>
                </tr>
              </thead>
              <tbody>
                {performance.searchTerms.map((row) => (
                  <tr key={row.term}>
                    <th scope="row">{row.term}</th>
                    <td>{row.count ?? `Fewer than ${row.below}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}

function AskMapsSection({ askMaps }) {
  return (
    <>
      <h3>Ask Maps readiness: {askMaps.score}%</h3>
      <p className="quiet-note">
        Google Maps answers questions about your business with Gemini, using what your profile says.
      </p>
      <TableExport
        filename="ask-maps-readiness"
        label="Ask Maps readiness"
        rows={[
          ["Check", "Status", "Detail"],
          ...askMaps.checks.map((check) => [
            check.label,
            check.ok ? "Done" : check.ok === false ? "To do" : "Couldn't check",
            check.detail
          ])
        ]}
      />
      <div className="keyword-rank-grid">
        {askMaps.checks.map((check) => (
          <KeywordRankRow
            key={check.key}
            tone={check.ok ? "is-live" : check.ok === false ? "is-lost" : ""}
            label={check.ok ? "Done" : check.ok === false ? "To do" : "Couldn't check"}
            title={check.label}
            detail={check.detail}
            proof=""
          />
        ))}
      </div>
    </>
  );
}

function ReviewReplies({ reportId, standalone = false }) {
  const checks = useFieldErrors();
  const reviewId = useId();
  const loaded = useQuery(reviewRepliesQuery(reportId)).data;
  const [failure, setFailure] = useState("");
  const [drafts, setDrafts] = useState({});
  const [posted, setPosted] = useState({});
  const [drafting, setDrafting] = useState(false);
  const [posting, setPosting] = useState({});
  const [pasted, setPasted] = useState({ comment: "", stars: "5" });
  const state = {
    reviews: loaded?.reviews || [],
    connected: Boolean(loaded?.connected),
    waiting: Number(loaded?.waiting || 0),
    error: failure
  };

  async function draft(reviews) {
    setDrafting(true);
    setFailure("");
    try {
      const payload = await draftReviewReplies(reportId, reviews);
      settleForm(setDrafts, drafts, Object.fromEntries(payload.replies.map((row) => [row.id, row.reply])));
    } catch (error) {
      setFailure(error.message);
    }
    setDrafting(false);
  }

  async function post(id) {
    setPosting((current) => ({ ...current, [id]: true }));
    setFailure("");
    try {
      await postReviewReply(reportId, id, drafts[id]);
      setPosted((current) => ({ ...current, [id]: true }));
    } catch (error) {
      setFailure(error.message);
    }
    setPosting((current) => ({ ...current, [id]: false }));
  }

  if (!loaded) return null;
  const pastedId = "pasted-1";
  const Wrap = standalone ? StandaloneSection : Fragment;
  return (
    <Wrap>
      <h3>
        Reply to reviews <HelpLink article="get-reviews" label="Reviews" />
      </h3>
      <p className="quiet-note">
        We draft a reply for each review. Nothing is posted until you read it, edit it if you like, and press Post.
      </p>
      {state.connected && <ReviewWatch reportId={reportId} />}
      {state.connected && <ReviewThemes reportId={reportId} />}
      <Suspense fallback={null}>
        <ReviewSources reportId={reportId} />
      </Suspense>
      {state.error && <StatusMessage tone="error">{state.error}</StatusMessage>}
      {state.connected && !state.reviews.length && (
        <StatusMessage>
          {state.waiting
            ? `Every recent review has a reply. Google is still checking ${state.waiting === 1 ? "one of them" : `${state.waiting} of them`} before it shows.`
            : "Every recent review has a reply."}
        </StatusMessage>
      )}
      {state.connected && state.reviews.length > 0 && state.waiting > 0 && (
        <p className="quiet-note">
          Google is still checking {state.waiting === 1 ? "one reply" : `${state.waiting} replies`} before showing{" "}
          {state.waiting === 1 ? "it" : "them"}.
        </p>
      )}
      {state.connected && state.reviews.length > 0 && (
        <>
          <BusyButton
            className="app-button-secondary"
            disabled={drafting}
            onClick={() => draft(state.reviews)}
            type="button"
          >
            {drafting ? (
              "Drafting…"
            ) : (
              <>
                Draft {state.reviews.length} {forCount(state.reviews.length, "reply", "replies")}
              </>
            )}
          </BusyButton>
          <div className="keyword-rank-grid">
            {state.reviews.map((review) => (
              <article key={review.id} className="keyword-rank-row">
                <div>
                  <span>
                    {STARS[review.starRating] || "?"} {forCount(STARS[review.starRating], "star", "stars")} ·{" "}
                    {review.reviewer || "A customer"}
                  </span>
                  <small>{review.comment || "No text, rating only."}</small>
                  {review.replyState === "rejected" && (
                    <small className="review-policy-warning">
                      Google rejected your reply{review.rejectedReason ? ` (${review.rejectedReason})` : ""}. Write a
                      new one and post it again.
                    </small>
                  )}
                </div>
                {drafts[review.id] !== undefined && (
                  <div className="content-score-form">
                    <label>
                      Your reply
                      <textarea
                        rows={4}
                        value={drafts[review.id]}
                        onChange={(event) => setDrafts((current) => ({ ...current, [review.id]: event.target.value }))}
                      />
                    </label>
                    {posted[review.id] ? (
                      <StatusMessage tone="success">Posted on Google.</StatusMessage>
                    ) : (
                      <BusyButton
                        className="app-button"
                        disabled={posting[review.id] || !drafts[review.id].trim()}
                        onClick={() => post(review.id)}
                        type="button"
                      >
                        {posting[review.id] ? "Posting…" : "Post reply"}
                      </BusyButton>
                    )}
                  </div>
                )}
              </article>
            ))}
          </div>
        </>
      )}
      {!state.connected && (
        <form
          {...checks.formProps}
          className="content-score-form"
          onSubmit={checks.guard((event) => {
            event.preventDefault();
            draft([{ id: pastedId, comment: pasted.comment, stars: Number(pasted.stars) }]);
          })}
        >
          <label>
            Paste a review
            <textarea
              {...checks.fieldProps(reviewId, "Review")}
              maxLength={2000}
              rows={3}
              required
              value={pasted.comment}
              onChange={(event) => setPasted((current) => ({ ...current, comment: event.target.value }))}
            />
          </label>
          {checks.errorFor(reviewId)}
          <label>
            Stars
            <select
              value={pasted.stars}
              onChange={(event) => setPasted((current) => ({ ...current, stars: event.target.value }))}
            >
              {["5", "4", "3", "2", "1"].map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </label>
          <BusyButton className="app-button-secondary" disabled={drafting} type="submit">
            {drafting ? "Drafting…" : "Draft a reply"}
          </BusyButton>
          {drafts[pastedId] && (
            <div className="content-score-form">
              <p>{drafts[pastedId]}</p>
              <CopyButton label="Copy reply" value={drafts[pastedId]} />
            </div>
          )}
          <p className="quiet-note">Connect Google Business Profile on the Sites page to post replies from here.</p>
        </form>
      )}
    </Wrap>
  );
}

function StandaloneSection({ children }) {
  return (
    <section className="keyword-rank-panel" aria-labelledby="local-depth-title">
      <div className="section-heading">
        <p className="beta-eyebrow">Local depth</p>
        <h2 id="local-depth-title">Answer your Google reviews</h2>
      </div>
      {children}
    </section>
  );
}

export default function LocalDepthPanel({ depth, reportId }) {
  const ready = depth?.status === "ready";
  if (!ready) return reportId ? <ReviewReplies reportId={reportId} standalone /> : null;
  return (
    <section className="keyword-rank-panel" aria-labelledby="local-depth-title">
      <div className="section-heading">
        <p className="beta-eyebrow">Local depth</p>
        <h2 id="local-depth-title">Your Google profile, map share and reviews</h2>
      </div>
      {
        <div className="performance-grid">
          {depth.voice && <Metric label="Share of local voice" value={`${depth.voice.share}%`} />}
          {depth.askMaps && <Metric label="Ask Maps readiness" value={`${depth.askMaps.score}%`} />}
          {depth.aiAnswers && (
            <Metric
              label="AI answers that name you"
              value={`${depth.aiAnswers.prompts.filter((row) => row.named).length} of ${depth.aiAnswers.prompts.length}`}
            />
          )}
          {depth.reviewTrend?.yours?.perMonth !== null && depth.reviewTrend?.yours?.perMonth !== undefined && (
            <Metric label="New reviews a month" value={depth.reviewTrend.yours.perMonth} />
          )}
          {depth.performance && !depth.performance.metricsMissing && (
            <Metric label="Calls, clicks and directions" value={depth.performance.current.actions} />
          )}
          <Metric label="Profile changes" value={depth.changes.length + depth.googleUpdated.length} />
        </div>
      }
      {depth.changes.length > 0 && (
        <StatusMessage tone="error">
          Changed since {depth.previousAt.slice(0, 10)}:{" "}
          {depth.changes
            .map((change) => (change.before ? `${change.label} "${change.before}" → "${change.after}"` : change.label))
            .join("; ")}
          .
        </StatusMessage>
      )}
      <ProfileStatus statuses={depth.statuses} />
      {depth.performance && <PerformanceSection performance={depth.performance} />}
      {reportId && <LocalBaselinePanel reportId={reportId} />}
      {depth.voice && <VoiceSection voice={depth.voice} compare={depth.compare} />}
      {depth.askMaps && <AskMapsSection askMaps={depth.askMaps} />}
      {depth.aiAnswers && (
        <>
          <h3>Local AI answers</h3>
          <TableExport
            filename="local-ai-answers"
            label="local AI answers"
            rows={[
              ["Prompt", "Engine", "Names you", "Cites your site", "Competitors named", "Excerpt"],
              ...depth.aiAnswers.prompts.map((row) => [
                row.prompt,
                row.engine,
                row.named ? "Yes" : "No",
                row.citesSite ? "Yes" : "No",
                row.rivalsNamed.join("; "),
                row.excerpt
              ])
            ]}
          />
          <div className="keyword-rank-grid">
            {depth.aiAnswers.prompts.map((row) => (
              <KeywordRankRow
                key={row.prompt}
                tone={row.named ? "is-live" : "is-lost"}
                label={
                  <>
                    {row.engine} · {row.named ? "names you" : "doesn't name you"}
                  </>
                }
                title={row.prompt}
                detail={row.rivalsNamed.length ? <>Names: {row.rivalsNamed.join(", ")}</> : row.excerpt.slice(0, 160)}
                proof={row.citesSite ? "Cites your site." : ""}
              />
            ))}
          </div>
        </>
      )}
      {depth.sameAddress.length > 0 && (
        <p className="quiet-note">
          Also listed at your address:{" "}
          {depth.sameAddress.map((row) => `${row.name}${row.category ? ` (${row.category})` : ""}`).join(", ")}.
        </p>
      )}
      {reportId && <ReviewReplies reportId={reportId} />}
      {reportId && depth.askMaps && <GbpEditor reportId={reportId} />}
      {reportId && depth.askMaps && <GooglePosts reportId={reportId} />}
    </section>
  );
}
