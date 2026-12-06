import { useEffect, useState } from "react";
import { formatCount } from "../../lib/format.js";
import {
  connectFacebookReviews,
  disconnectFacebookReviews,
  fetchReviewSources,
  linkReviewSource,
  unlinkReviewSource
} from "../../lib/requests.js";
import { REVIEW_SOURCES } from "../../../shared/review-sources.js";
import StatusMessage from "../../StatusMessage.jsx";

const PROMPTS = {
  tripadvisor: { placeholder: "https://www.tripadvisor.com/Restaurant_Review-g…-d12345-…", button: "Add Tripadvisor" },
  trustpilot: { placeholder: "Your domain, or your trustpilot.com/review/… page", button: "Add Trustpilot" }
};

function SourceRow({ row, onRemove, busy }) {
  const rating = row.rating ? `${Number(row.rating).toFixed(1)}★` : "No rating yet";
  const pace = row.velocity ? ` · ${row.velocity.perMonth} new a month` : "";
  return (
    <article className="keyword-rank-row">
      <div>
        <span>
          {REVIEW_SOURCES[row.source]}
          {row.label ? ` · ${row.label}` : ""}
        </span>
        <small>
          {row.error
            ? row.error
            : `${rating} · ${formatCount(row.count || 0)} reviews${pace}${row.checkedAt ? ` · checked ${row.checkedAt.slice(0, 10)}` : ""}`}
        </small>
      </div>
      <button className="app-button-secondary" disabled={busy} onClick={onRemove} type="button">
        Remove
      </button>
    </article>
  );
}

export default function ReviewSources({ reportId }) {
  const [state, setState] = useState({ status: "loading", data: null });
  const [inputs, setInputs] = useState({ tripadvisor: "", trustpilot: "", facebook: "" });
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    fetchReviewSources(reportId).then(
      (payload) =>
        live && setState(payload.locked ? { status: "hidden", data: null } : { status: "ready", data: payload }),
      () => live && setState({ status: "hidden", data: null })
    );
    return () => {
      live = false;
    };
  }, [reportId]);

  if (state.status !== "ready") return null;
  const { data } = state;
  const linked = new Set(data.sources.map((row) => row.source));
  const open = Object.keys(REVIEW_SOURCES).filter((source) => data.available[source] && !linked.has(source));
  if (!data.sources.length && !open.length) return null;

  async function run(key, work) {
    setBusy(key);
    setError("");
    try {
      const payload = await work();
      if (payload?.sources) setState({ status: "ready", data: payload });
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

  return (
    <div className="review-sources">
      <h4>Reviews on other sites</h4>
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
            <button className="app-button-secondary" disabled={busy === source} type="submit">
              {busy === source ? "Checking…" : PROMPTS[source].button}
            </button>
          </form>
        ))}
      {open.includes("facebook") &&
        (data.facebookPages.length ? (
          <div className="review-link-row">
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
            <button
              className="app-button-secondary"
              disabled={!inputs.facebook || busy === "facebook"}
              onClick={() =>
                run("facebook", () => linkReviewSource(reportId, { source: "facebook", pageId: inputs.facebook }))
              }
              type="button"
            >
              Add Facebook
            </button>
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
          <button
            className="app-button-secondary"
            disabled={busy === "facebook"}
            onClick={connectFacebook}
            type="button"
          >
            Connect Facebook
          </button>
        ))}
      {error && <StatusMessage tone="error">{error}</StatusMessage>}
    </div>
  );
}
