import { HelpLink } from "../../components/HelpLink.jsx";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { formatCount } from "../../lib/format.js";
import {
  connectFacebookReviews,
  connectTrustpilotReplies,
  disconnectFacebookReviews,
  draftReviewReplies,
  fetchReviewSources,
  linkReviewSource,
  replySourceReview,
  unlinkReviewSource
} from "../../lib/requests.js";
import { REVIEW_SOURCES } from "../../../shared/review-sources.js";
import StatusMessage from "../../StatusMessage.jsx";
import { reviewSourcesQuery } from "./report-view-queries.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { handOnFocus } from "../../lib/focus-revealed.js";
import { forCount } from "../../../shared/for-count.js";
import { settleField } from "../../lib/settle-field.js";

const PROMPTS = {
  tripadvisor: { placeholder: "https://www.tripadvisor.com/Restaurant_Review-g…-d12345-…", button: "Add Tripadvisor" },
  trustpilot: { placeholder: "Your domain, or your trustpilot.com/review/… page", button: "Add Trustpilot" }
};

function SourceReview({ reportId, source, review, onPosted }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  async function act(kind, work) {
    setBusy(kind);
    setError("");
    try {
      await work();
    } catch (failure) {
      setError(failure.message);
    }
    setBusy("");
  }
  return (
    <li className="source-review">
      <p>
        <strong>{review.stars ? `${review.stars}★` : "Review"}</strong> {review.reviewer || "A customer"}
        {review.comment ? `: ${review.comment}` : ""}
      </p>
      {review.reply ? (
        <p className="quiet-note">You replied: {review.reply.text}</p>
      ) : review.replyable ? (
        <>
          <textarea
            aria-label={`Reply to ${review.reviewer || "this review"} on ${REVIEW_SOURCES[source]}`}
            onChange={(event) => setText(event.target.value)}
            rows={3}
            value={text}
          />
          <div className="review-link-row">
            <BusyButton
              className="app-button-secondary"
              disabled={Boolean(busy)}
              onClick={() =>
                act("draft", async () => {
                  const payload = await draftReviewReplies(reportId, [review]);
                  settleField(setText, text, payload.replies?.[0]?.reply || text);
                })
              }
              type="button"
            >
              {busy === "draft" ? "Drafting…" : "Draft a reply"}
            </BusyButton>
            <BusyButton
              className="app-button"
              disabled={Boolean(busy) || !text.trim()}
              onClick={() =>
                act("post", async () => {
                  onPosted(await replySourceReview(reportId, { source, reviewId: review.id, comment: text }));
                })
              }
              type="button"
            >
              {busy === "post" ? "Posting…" : `Post on ${REVIEW_SOURCES[source]}`}
            </BusyButton>
          </div>
        </>
      ) : null}
      {error && <StatusMessage tone="error">{error}</StatusMessage>}
    </li>
  );
}

function SourceRow({ row, onRemove, busy }) {
  const rating = row.rating ? `${Number(row.rating).toFixed(1)}★` : "No rating yet";
  const pace = row.velocity ? ` · ${row.velocity.perMonth} new a month` : "";
  return (
    <article ref={handOnFocus} className="keyword-rank-row">
      <div>
        <span>
          {REVIEW_SOURCES[row.source]}
          {row.label ? ` · ${row.label}` : ""}
        </span>
        <small>
          {row.error
            ? row.error
            : `${rating} · ${formatCount(row.count || 0)} ${forCount(row.count, "review", "reviews")}${pace}${row.checkedAt ? ` · checked ${row.checkedAt.slice(0, 10)}` : ""}`}
        </small>
      </div>
      <BusyButton className="app-button-secondary" disabled={busy} onClick={onRemove} type="button">
        Remove
      </BusyButton>
    </article>
  );
}

export default function ReviewSources({ reportId, standalone = false }) {
  const queryClient = useQueryClient();
  const sources = useQuery(reviewSourcesQuery(reportId));
  const setData = (/** @type {any} */ payload) =>
    queryClient.setQueryData(reviewSourcesQuery(reportId).queryKey, payload);
  const [inputs, setInputs] = useState({ tripadvisor: "", trustpilot: "", facebook: "" });
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const data = /** @type {any} */ (sources.data);
  if (!data || data.locked) return null;
  const linked = new Set(data.sources.map((row) => row.source));
  const open = Object.keys(REVIEW_SOURCES).filter((source) => data.available[source] && !linked.has(source));
  if (!data.sources.length && !open.length) return null;

  async function run(key, work) {
    setBusy(key);
    setError("");
    try {
      const payload = await work();
      if (payload?.sources) setData(payload);
    } catch (failure) {
      setError(failure.message);
    }
    setBusy("");
  }

  async function connectFacebook() {
    await run("facebook", async () => {
      const { url } = await connectFacebookReviews(`${window.location.pathname}${window.location.search}`);
      window.location.assign(url);
    });
  }

  const body = (
    <div className="review-sources">
      {!standalone && <h4>Reviews on other sites</h4>}
      <p className="quiet-note">
        We check these once a day, track the count and rating, and alert you to new 1 and 2 star reviews the same way as
        on Google.
      </p>
      {data.sources.length > 0 && (
        <div className="keyword-rank-grid">
          {data.sources.map((row) => (
            <SourceRow
              busy={busy === row.source}
              key={row.source}
              onRemove={() => run(row.source, () => unlinkReviewSource(reportId, row.source))}
              row={row}
            />
          ))}
        </div>
      )}
      {data.sources
        .filter((row) => (row.reviews || []).some((review) => review.replyable || review.reply))
        .map((row) => (
          <details className="source-reviews" key={`${row.source}-reviews`}>
            <summary>Answer {REVIEW_SOURCES[row.source]} reviews</summary>
            <ul>
              {row.reviews.map((review) => (
                <SourceReview
                  key={review.id}
                  onPosted={(payload) => payload?.sources && setData(payload)}
                  reportId={reportId}
                  review={review}
                  source={row.source}
                />
              ))}
            </ul>
          </details>
        ))}
      {data.trustpilotReplies && data.sources.some((row) => row.source === "trustpilot" && !row.canReply) && (
        <BusyButton
          className="app-button-secondary"
          disabled={busy === "trustpilot-reply"}
          onClick={() =>
            run("trustpilot-reply", async () => {
              const { url } = await connectTrustpilotReplies(`${window.location.pathname}${window.location.search}`);
              window.location.assign(url);
            })
          }
          type="button"
        >
          Sign in with Trustpilot to reply
        </BusyButton>
      )}
      {open
        .filter((source) => source !== "facebook")
        .map((source) => (
          <form
            className="review-link-row"
            key={source}
            onSubmit={(event) => {
              event.preventDefault();
              run(source, () => linkReviewSource(reportId, { source, url: inputs[source] }));
            }}
          >
            <input
              aria-label={`${REVIEW_SOURCES[source]} page`}
              onChange={(event) => setInputs((current) => ({ ...current, [source]: event.target.value }))}
              placeholder={PROMPTS[source].placeholder}
              value={inputs[source]}
            />
            <BusyButton className="app-button-secondary" disabled={busy === source} type="submit">
              {busy === source ? "Checking…" : PROMPTS[source].button}
            </BusyButton>
          </form>
        ))}
      {open.includes("facebook") &&
        (data.facebookPages.length ? (
          <div ref={handOnFocus} className="review-link-row">
            <select
              aria-label="Facebook Page"
              onChange={(event) => setInputs((current) => ({ ...current, facebook: event.target.value }))}
              value={inputs.facebook}
            >
              <option value="">Pick your Facebook Page</option>
              {data.facebookPages.map((page) => (
                <option key={page.id} value={page.id}>
                  {page.name}
                </option>
              ))}
            </select>
            <BusyButton
              className="app-button-secondary"
              disabled={!inputs.facebook || busy === "facebook"}
              onClick={() =>
                run("facebook", () => linkReviewSource(reportId, { source: "facebook", pageId: inputs.facebook }))
              }
              type="button"
            >
              Add Facebook
            </BusyButton>
            <button
              className="text-button"
              onClick={() =>
                run("facebook", async () => {
                  await disconnectFacebookReviews();
                  return fetchReviewSources(reportId);
                })
              }
              type="button"
            >
              Disconnect
            </button>
          </div>
        ) : (
          <BusyButton
            className="app-button-secondary"
            disabled={busy === "facebook"}
            onClick={connectFacebook}
            type="button"
          >
            Connect Facebook
          </BusyButton>
        ))}
      {error && <StatusMessage tone="error">{error}</StatusMessage>}
    </div>
  );
  if (!standalone) return body;
  return (
    <section className="keyword-rank-panel" aria-labelledby="review-sources-title">
      <div className="section-heading">
        <p className="beta-eyebrow">Reviews</p>
        <h2 id="review-sources-title">
          Reviews on other sites <HelpLink article="get-reviews" label="Reviews" />
        </h2>
      </div>
      {body}
    </section>
  );
}
