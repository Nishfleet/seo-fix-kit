import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { commentParts, MAX_COMMENT_LENGTH } from "../../../shared/comments.js";
import { ConfirmButton } from "../../components/ConfirmButton.jsx";
import { formatDate } from "../../lib/format.js";
import { queryKeys } from "../../lib/queries.js";
import { toast } from "../../lib/toast.js";
import { useRemovalFocus } from "../../lib/use-removal-focus.js";
import { addComment, deleteComment, loadComments } from "../../lib/requests.js";
import { useFieldErrors } from "../../lib/use-field-errors.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { settleField, settleText } from "../../lib/settle-field.js";

const NONE = [];
const MENTION_DRAFT = /(^|[\s(])@([^\s@]*)$/u;

function mentionQuery(value, caret) {
  const match = value.slice(0, caret).match(MENTION_DRAFT);
  return match ? { start: caret - match[2].length - 1, text: match[2].toLowerCase() } : null;
}

function personLabel(person) {
  return person.name || person.email;
}

export default function IssueComments({ reportId, issueId }) {
  const queryClient = useQueryClient();
  const key = queryKeys.comments(reportId);
  const thread = useQuery({ queryKey: key, queryFn: () => loadComments(reportId), enabled: Boolean(reportId) });
  const people = thread.data?.people || NONE;
  const comments = useMemo(
    () => (thread.data?.comments || NONE).filter((comment) => comment.issueId === issueId),
    [thread.data, issueId]
  );
  const names = useMemo(() => Object.fromEntries(people.map((person) => [person.email, person.name || ""])), [people]);
  const [draft, setDraft] = useState("");
  const [clientCanSee, setClientCanSee] = useState(false);
  const [mention, setMention] = useState(null);
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const field = useRef(null);
  const commentRemoval = useRemovalFocus(
    comments.map((comment) => comment.id),
    field
  );
  const listId = useId();
  const checks = useFieldErrors();
  const choices = mention
    ? people.filter((person) => `${person.email} ${person.name}`.toLowerCase().includes(mention.text)).slice(0, 6)
    : NONE;

  function onDraftChange(event) {
    setDraft(event.target.value);
    setMention(mentionQuery(event.target.value, event.target.selectionStart ?? event.target.value.length));
    setActive(0);
  }

  function choose(person) {
    if (!mention) return;
    const caret = field.current?.selectionStart ?? draft.length;
    const next = `${draft.slice(0, mention.start)}@${person.email} ${draft.slice(caret)}`;
    flushSync(() => {
      setDraft(next);
      setMention(null);
    });
    const position = mention.start + person.email.length + 2;
    field.current?.focus();
    field.current?.setSelectionRange(position, position);
  }

  function onKeyDown(event) {
    if (!choices.length) {
      if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((current) => (current + step + choices.length) % choices.length);
    } else if (event.key === "Enter" || event.key === "Tab") {
      event.preventDefault();
      choose(choices[active]);
    } else if (event.key === "Escape") {
      event.stopPropagation();
      setMention(null);
    }
  }

  async function onSubmit(event) {
    event.preventDefault();
    if (!draft.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const payload = await addComment(reportId, {
        issueId,
        body: draft,
        visibility: clientCanSee ? "client" : "team"
      });
      queryClient.setQueryData(key, (/** @type {object} */ current = {}) => ({
        ...current,
        comments: payload.comments
      }));
      settleText(setDraft, draft);
      settleField(setClientCanSee, clientCanSee, false);
      setMention(null);
    } catch (failure) {
      setError(failure.message || "Your comment wasn’t posted. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function onDelete(commentId) {
    setError("");
    try {
      const payload = await deleteComment(reportId, commentId);
      queryClient.setQueryData(key, (/** @type {object} */ current = {}) => ({
        ...current,
        comments: payload.comments
      }));
      toast("Comment deleted.");
    } catch (failure) {
      toast(failure.message || "The comment wasn’t deleted. Try again.", { tone: "error" });
    }
  }

  return (
    <section aria-label="Comments" className="issue-comments" role="group">
      <h4>Comments{comments.length ? <> · {comments.length}</> : ""}</h4>
      {thread.isError && <p className="issue-comments-error">{thread.error?.message}</p>}
      {comments.length > 0 && (
        <ol className="issue-comment-list">
          {comments.map((comment) => (
            <li className={`issue-comment ${comment.authorKind}`} key={comment.id}>
              <div className="issue-comment-meta">
                <strong>
                  {comment.authorKind === "client"
                    ? "Client"
                    : comment.mine
                      ? "You"
                      : names[comment.authorEmail] || comment.authorEmail}
                </strong>
                <time dateTime={comment.createdAt}>{formatDate(comment.createdAt)}</time>
                {comment.visibility === "client" && <span className="status-pill notice">Client can see</span>}
                {(comment.mine || thread.data?.canManage) && (
                  <span className="issue-comment-delete">
                    <ConfirmButton
                      confirmLabel="Delete comment"
                      disabled={false}
                      label="Delete"
                      onConfirm={() => {
                        commentRemoval.removing(comment.id);
                        onDelete(comment.id);
                      }}
                      ref={commentRemoval.actionRef(comment.id)}
                    />
                  </span>
                )}
              </div>
              <p>
                {commentParts(comment.body, names).map((part, index) =>
                  part.mention ? (
                    <mark className="issue-comment-mention" key={index}>
                      {part.text}
                    </mark>
                  ) : (
                    <span key={index}>{part.text}</span>
                  )
                )}
              </p>
            </li>
          ))}
        </ol>
      )}
      {thread.data?.canComment !== false && (
        <form {...checks.formProps} className="issue-comment-form" onSubmit={checks.guard(onSubmit)}>
          <div className="issue-comment-field">
            <textarea
              {...checks.fieldProps(`${listId}-draft`, "Comment")}
              aria-activedescendant={choices.length ? `${listId}-${active}` : undefined}
              aria-autocomplete="list"
              aria-controls={choices.length ? listId : undefined}
              aria-label="Add a comment"
              maxLength={MAX_COMMENT_LENGTH}
              onBlur={() => setTimeout(() => setMention(null), 120)}
              onChange={onDraftChange}
              onKeyDown={onKeyDown}
              placeholder="Add a comment. Type @ to mention a teammate."
              ref={field}
              required
              rows={2}
              value={draft}
            />
            {choices.length > 0 && (
              <ul className="issue-mention-menu" id={listId} role="listbox">
                {choices.map((person, index) => (
                  <li
                    aria-selected={index === active}
                    id={`${listId}-${index}`}
                    key={person.email}
                    onKeyDown={(event) => event.key === "Enter" && choose(person)}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      choose(person);
                    }}
                    role="option"
                  >
                    <strong>{personLabel(person)}</strong>
                    {person.name && <small>{person.email}</small>}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {checks.errorFor(`${listId}-draft`)}
          <div className="issue-comment-actions">
            <label className="issue-comment-toggle">
              <input
                checked={clientCanSee}
                onChange={(event) => setClientCanSee(event.target.checked)}
                type="checkbox"
              />
              Client can see this
            </label>
            <BusyButton className="app-button-secondary" disabled={busy} type="submit">
              {busy ? "Posting…" : "Comment"}
            </BusyButton>
          </div>
        </form>
      )}
      {error && (
        <p className="issue-comments-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
