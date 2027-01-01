import { useEffect, useId, useState } from "react";
import { cancelGbpPost, createGbpPost, fetchGbpPosts } from "../../lib/requests.js";
import StatusMessage from "../../StatusMessage.jsx";
import { useFieldErrors } from "../../lib/use-field-errors.jsx";
import { KeywordRankRow } from "./ImportedDataPanels.jsx";
import { HelpLink } from "../../components/HelpLink.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { handOnFocus } from "../../lib/focus-revealed.js";
import { settleForm } from "../../lib/settle-field.js";

const ACTIONS = [
  ["", "No button"],
  ["LEARN_MORE", "Learn more"],
  ["BOOK", "Book"],
  ["ORDER", "Order online"],
  ["SHOP", "Buy"],
  ["SIGN_UP", "Sign up"],
  ["CALL", "Call now"]
];
const STATUS = {
  scheduled: ["Scheduled", ""],
  publishing: ["Posting", ""],
  posted: ["Live on Google", "is-live"],
  failed: ["Not posted", "is-lost"],
  cancelled: ["Cancelled", ""]
};
const EMPTY = {
  type: "STANDARD",
  summary: "",
  action: "LEARN_MORE",
  actionUrl: "",
  imageUrl: "",
  publishAt: "",
  title: "",
  startAt: "",
  endAt: "",
  couponCode: "",
  redeemUrl: "",
  terms: "",
  repeat: "",
  repeatUntil: ""
};
const REPEATS = [
  ["", "Doesn't repeat"],
  ["weekly", "Every week"],
  ["monthly", "Every month"]
];
const REPEAT_LABEL = { weekly: "repeats weekly", monthly: "repeats monthly" };
const TYPES = [
  ["STANDARD", "Update"],
  ["OFFER", "Offer"],
  ["EVENT", "Event"]
];

function when(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export default function GooglePosts({ reportId }) {
  const checks = useFieldErrors();
  const id = useId();
  const [state, setState] = useState({ status: "loading", posts: [], error: "", note: "" });
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState("");

  useEffect(() => {
    let live = true;
    fetchGbpPosts(reportId).then(
      (payload) => live && setState({ status: "ready", posts: payload.posts || [], error: "", note: "" }),
      () => live && setState({ status: "hidden", posts: [], error: "", note: "" })
    );
    return () => {
      live = false;
    };
  }, [reportId]);

  const field = (key) => ({
    value: form[key],
    onChange: (event) => setForm((current) => ({ ...current, [key]: event.target.value }))
  });

  async function submit(event) {
    event.preventDefault();
    setBusy("post");
    setState((current) => ({ ...current, error: "", note: "" }));
    try {
      const publishAt = form.publishAt ? new Date(form.publishAt).toISOString() : "";
      const payload = await createGbpPost(reportId, { ...form, publishAt });
      const listed = form.repeat ? await fetchGbpPosts(reportId).catch(() => null) : null;
      setState((current) => ({
        ...current,
        posts: listed?.posts || [payload.post, ...current.posts],
        note:
          payload.post.status === "scheduled" ? `Scheduled for ${when(payload.post.publishAt)}.` : "Posted on Google."
      }));
      settleForm(setForm, form, EMPTY);
    } catch (error) {
      setState((current) => ({ ...current, error: error.message }));
    }
    setBusy("");
  }

  async function cancel(id) {
    setBusy(id);
    try {
      await cancelGbpPost(reportId, id);
      setState((current) => ({
        ...current,
        posts: current.posts.map((post) => (post.id === id ? { ...post, status: "cancelled" } : post))
      }));
    } catch (error) {
      setState((current) => ({ ...current, error: error.message }));
    }
    setBusy("");
  }

  if (state.status !== "ready") return null;
  return (
    <>
      <h3>
        Post to your Google profile <HelpLink article="business-profile" label="Business Profile" />
      </h3>
      <p className="quiet-note">
        Updates show on your Business Profile in Search and Maps. Post now or pick a time, and we publish it then. A
        weekly or monthly post goes out again on its own until you stop it.
      </p>
      {state.error && <StatusMessage tone="error">{state.error}</StatusMessage>}
      {state.note && <StatusMessage tone="success">{state.note}</StatusMessage>}
      <form {...checks.formProps} className="content-score-form" onSubmit={(event) => checks.guard(submit)(event)}>
        <label>
          Kind of post
          <select {...field("type")}>
            {TYPES.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {form.type !== "STANDARD" && (
          <>
            <label>
              {form.type === "OFFER" ? "Offer title" : "Event title"}
              <input {...checks.fieldProps(`${id}-title`, "Title")} maxLength={58} required {...field("title")} />
            </label>
            {checks.errorFor(`${id}-title`)}
            <label>
              Starts
              <input
                {...checks.fieldProps(`${id}-start`, "Starts")}
                required
                type="datetime-local"
                {...field("startAt")}
              />
            </label>
            {checks.errorFor(`${id}-start`)}
            <label>
              Ends
              <input {...checks.fieldProps(`${id}-end`, "Ends")} required type="datetime-local" {...field("endAt")} />
            </label>
            {checks.errorFor(`${id}-end`)}
          </>
        )}
        {form.type === "OFFER" && (
          <>
            <label>
              Coupon code (optional)
              <input maxLength={58} {...field("couponCode")} />
            </label>
            <label>
              Link to redeem online (optional)
              <input
                {...checks.fieldProps(`${id}-redeem`, "Link to redeem")}
                inputMode="url"
                placeholder="https://"
                type="url"
                {...field("redeemUrl")}
              />
            </label>
            {checks.errorFor(`${id}-redeem`)}
            <label>
              Terms (optional)
              <textarea maxLength={5000} rows={2} {...field("terms")} />
            </label>
          </>
        )}
        <label>
          {form.type === "STANDARD" ? "Post" : "Details"}
          <textarea
            {...checks.fieldProps(`${id}-summary`, "Details")}
            maxLength={1500}
            required
            rows={4}
            {...field("summary")}
          />
        </label>
        {checks.errorFor(`${id}-summary`)}
        <label hidden={form.type === "OFFER"}>
          Button
          <select {...field("action")}>
            {ACTIONS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {form.type !== "OFFER" && form.action && form.action !== "CALL" && (
          <>
            <label>
              Button link
              <input
                {...checks.fieldProps(`${id}-action-url`, "Button link")}
                inputMode="url"
                placeholder="https://"
                required
                type="url"
                {...field("actionUrl")}
              />
            </label>
            {checks.errorFor(`${id}-action-url`)}
          </>
        )}
        <label>
          Photo link (optional)
          <input
            {...checks.fieldProps(`${id}-image`, "Photo link")}
            inputMode="url"
            placeholder="https://"
            type="url"
            {...field("imageUrl")}
          />
        </label>
        {checks.errorFor(`${id}-image`)}
        <label>
          Publish at (leave empty to post now)
          <input type="datetime-local" {...field("publishAt")} />
        </label>
        <label>
          Repeat
          <select {...field("repeat")}>
            {REPEATS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {form.repeat && (
          <label>
            Last day (optional)
            <input type="date" {...field("repeatUntil")} />
          </label>
        )}
        <BusyButton className="app-button" disabled={busy === "post"} type="submit">
          {busy === "post" ? "Posting…" : form.publishAt ? "Schedule post" : "Post now"}
        </BusyButton>
      </form>
      {state.posts.length > 0 && (
        <div className="keyword-rank-grid">
          {state.posts.map((post) => {
            const [label, tone] = STATUS[post.status] || [post.status, ""];
            return (
              <KeywordRankRow
                key={post.id}
                tone={tone}
                label={`${label} · ${when(post.publishAt)}${post.repeat ? ` · ${REPEAT_LABEL[post.repeat]}${post.repeatUntil ? ` until ${post.repeatUntil}` : ""}` : ""}`}
                title={`${post.topic?.title ? `${post.topic.title}: ` : ""}${post.summary.length > 120 ? `${post.summary.slice(0, 120)}…` : post.summary}`}
                detail={post.error || (post.url ? post.url : "")}
                proof={
                  post.status === "scheduled" ? (
                    <BusyButton
                      ref={handOnFocus}
                      className="app-button-secondary"
                      disabled={busy === post.id}
                      onClick={() => cancel(post.id)}
                      type="button"
                    >
                      {post.repeat ? "Stop repeating" : "Cancel"}
                    </BusyButton>
                  ) : (
                    ""
                  )
                }
              />
            );
          })}
        </div>
      )}
    </>
  );
}
