import { useEffect, useState } from "react";
import { fetchReviewWatch, saveReviewWatch, undoAutoReply } from "../../lib/requests.js";
import { REVIEW_WATCH_MODES } from "../../../shared/review-watch.js";
import StatusMessage from "../../StatusMessage.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { busyControl } from "../../lib/busy-control.js";
import { handOnFocus } from "../../lib/focus-revealed.js";
import { forCount } from "../../../shared/for-count.js";

export default function ReviewWatch({ reportId }) {
  const [state, setState] = useState({ status: "loading", watch: null, replies: [], error: "" });
  const [savingMode, setSavingMode] = useState(false);
  const [removing, setRemoving] = useState(() => /** @type {Set<string>} */ (new Set()));

  useEffect(() => {
    let live = true;
    fetchReviewWatch(reportId).then(
      (payload) =>
        live &&
        setState({
          status: payload.locked ? "hidden" : "ready",
          watch: payload.watch,
          replies: payload.replies || [],
          error: ""
        }),
      () => live && setState({ status: "hidden", watch: null, replies: [], error: "" })
    );
    return () => {
      live = false;
    };
  }, [reportId]);

  async function change(mode) {
    setSavingMode(true);
    try {
      const payload = await saveReviewWatch(reportId, mode);
      setState((current) => ({ ...current, watch: payload.watch, error: "" }));
    } catch (error) {
      setState((current) => ({ ...current, error: error.message }));
    }
    setSavingMode(false);
  }

  async function undo(reviewId) {
    setRemoving((current) => new Set(current).add(reviewId));
    try {
      await undoAutoReply(reportId, reviewId);
      setState((current) => ({
        ...current,
        error: "",
        replies: current.replies.map((row) => (row.reviewId === reviewId ? { ...row, status: "removed" } : row))
      }));
    } catch (error) {
      setState((current) => ({ ...current, error: error.message }));
    }
    setRemoving((current) => new Set([...current].filter((id) => id !== reviewId)));
  }

  if (state.status !== "ready") return null;
  const mode = state.watch?.mode || "off";
  return (
    <div className="content-score-form">
      <label>
        New review alerts
        <select onChange={(event) => change(event.target.value)} value={mode} {...busyControl(savingMode)}>
          {Object.entries(REVIEW_WATCH_MODES).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <p className="quiet-note">
        {mode === "off"
          ? "No review alerts. We still update your ratings from Facebook, Tripadvisor and Trustpilot once a day."
          : `We check once an ${state.watch.every === "hour" ? "hour" : "day"} and email you, and any push or chat alerts you set up, when a 1 or 2 star review comes in.`}
        {mode === "auto_positive" &&
          " We also reply to new 4 and 5 star reviews for you, up to 20 a day. Every reply is listed here and you can remove it."}
      </p>
      {state.error && <StatusMessage tone="error">{state.error}</StatusMessage>}
      {state.replies.some((row) => row.status === "rejected") && mode !== "auto_positive" && (
        <StatusMessage>
          Google rejected one of our automatic replies, so we paused them. Answer that review yourself below, then turn
          automatic replies back on if you like.
        </StatusMessage>
      )}
      {state.replies.length > 0 && (
        <div className="keyword-rank-grid">
          {state.replies.map((row) => (
            <article key={row.reviewId} className="keyword-rank-row">
              <div>
                <span>
                  {row.stars} {forCount(row.stars, "star", "stars")} · {row.reviewer || "A customer"} ·{" "}
                  {row.postedAt.slice(0, 10)}
                </span>
                <small>{row.reply}</small>
              </div>
              {row.status === "removed" ? (
                <small>Removed</small>
              ) : row.status === "rejected" ? (
                <small>Google didn’t publish it</small>
              ) : (
                <BusyButton
                  ref={handOnFocus}
                  className="app-button-secondary"
                  disabled={removing.has(row.reviewId)}
                  onClick={() => undo(row.reviewId)}
                  type="button"
                >
                  {removing.has(row.reviewId) ? "Removing…" : "Remove reply"}
                </BusyButton>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
