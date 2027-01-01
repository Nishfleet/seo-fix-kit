import { useState } from "react";
import { REPLY_KINDS } from "../../../shared/outreach-replies.js";
import { CopyButton } from "../../components/CopyButton.jsx";
import { fetchLinkOutreach, runLinkOutreach } from "../../lib/requests.js";
import StatusMessage from "../../StatusMessage.jsx";
import { KeywordRankRow } from "./ImportedDataPanels.jsx";
import { TableExport } from "../../components/TableExport.jsx";
import { useFieldErrors } from "../../lib/use-field-errors.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { forCount } from "../../../shared/for-count.js";

const LINK_STATUS = {
  live: "Live",
  nofollow: "Live, nofollow",
  noindex: "On a noindexed page",
  missing: "Not there yet",
  "page-gone": "Page gone",
  unreachable: "Page didn't load"
};

const SITE_KIND = {
  shop: {
    title: "Looks like an online shop",
    advice: "Shops rarely link out to guides. Pitch only something their buyers need, like a sizing chart or a fix."
  },
  forum: {
    title: "Looks like a forum",
    advice:
      "Links in forum posts are usually marked ugc or nofollow, and posting just to drop a link is spam. Answer a real question there instead."
  },
  directory: {
    title: "Looks like a directory",
    advice: "A listing isn't an editorial link. Add one only if your buyers really use this directory."
  }
};

/** @param {string} code a language subtag like "de"
 * @returns {string} its English name, or the code when the browser can't name it */
function languageName(code) {
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(code) || code;
  } catch {
    return code;
  }
}

export function ProspectActions({ reportId, domain }) {
  const [state, setState] = useState({ busy: "", contacts: null, draft: null, error: "" });

  async function load(kind) {
    setState((current) => ({ ...current, busy: kind, error: "" }));
    try {
      if (kind === "contacts") {
        const payload = await fetchLinkOutreach(reportId, "contacts", `domain=${encodeURIComponent(domain)}`);
        setState((current) => ({ ...current, busy: "", contacts: payload.contacts }));
      } else {
        const payload = await runLinkOutreach(reportId, "draft", { domain });
        setState((current) => ({ ...current, busy: "", draft: payload.draft }));
      }
    } catch (error) {
      setState((current) => ({ ...current, busy: "", error: error.message }));
    }
  }

  const { contacts, draft } = state;
  return (
    <div>
      <div className="link-engine-actions">
        {!contacts && (
          <BusyButton
            className="app-button-secondary"
            disabled={Boolean(state.busy)}
            onClick={() => load("contacts")}
            type="button"
          >
            {state.busy === "contacts" ? "Looking…" : "Find contact"}
          </BusyButton>
        )}
        {!draft && (
          <BusyButton
            className="app-button-secondary"
            disabled={Boolean(state.busy)}
            onClick={() => load("draft")}
            type="button"
          >
            {state.busy === "draft" ? "Writing…" : "Draft email"}
          </BusyButton>
        )}
      </div>
      {state.error && <StatusMessage tone="error">{state.error}</StatusMessage>}
      {contacts && (
        <p className="quiet-note">
          {contacts.emails.length ? <>Email: {contacts.emails.join(", ")}. </> : "No public email. "}
          {contacts.pages.length > 0 && <>Contact pages: {contacts.pages.join(", ")}. </>}
          {contacts.writeForUs &&
            (contacts.guestPostPage ? (
              <>They take guest posts ({contacts.guestPostPage}). </>
            ) : (
              "They take guest posts. "
            ))}
          {contacts.socials.length > 0 && <>Also on {contacts.socials.join(", ")}.</>}
        </p>
      )}
      {contacts?.siteKind?.length > 0 && (
        <StatusMessage>
          {contacts.siteKind.map((row) => (
            <span key={row.kind}>
              <strong>{SITE_KIND[row.kind]?.title || row.kind}</strong> ({row.proof} on{" "}
              <a href={row.href} rel="noreferrer" target="_blank">
                {row.href}
              </a>
              ). {SITE_KIND[row.kind]?.advice}{" "}
            </span>
          ))}
        </StatusMessage>
      )}
      {contacts?.languageMismatch && (
        <StatusMessage>
          <strong>
            Their site is in {languageName(contacts.language)}, yours is in {languageName(contacts.siteLanguage)}.
          </strong>{" "}
          A link from a site your readers can't read sends few visitors and little relevance. Pitch it only if you have
          a page in their language.
        </StatusMessage>
      )}
      {contacts?.sellsLinks?.length > 0 && (
        <StatusMessage>
          <strong>This site sells posts or links:</strong>{" "}
          {contacts.sellsLinks.map((row, index) => (
            <span key={row.label}>
              {index > 0 && "; "}
              {row.label} on{" "}
              <a href={row.href} rel="noreferrer" target="_blank">
                {row.href}
              </a>
            </span>
          ))}
          . Google counts buying or selling links for ranking as link spam, so a link from here can hurt more than help.
          Skip it, or pitch only a page worth citing for free.
        </StatusMessage>
      )}
      {draft && (
        <div className="content-score-form">
          <strong>{draft.subject}</strong>
          <p>{draft.body}</p>
          <CopyButton label="Copy email" value={`Subject: ${draft.subject}\n\n${draft.body}`} />
        </div>
      )}
    </div>
  );
}

export function ReplySort({ row }) {
  if (!row.replyKind) return null;
  return (
    <details className="outreach-reply-sort">
      <summary>Their reply: {REPLY_KINDS[row.replyKind] || row.replyKind}. See a suggested answer</summary>
      {row.replySnippet && <blockquote>{row.replySnippet}</blockquote>}
      {row.replyDraft && (
        <>
          <pre className="outreach-reply-draft">{row.replyDraft}</pre>
          <CopyButton className="text-button" label="Copy answer" value={row.replyDraft} />
        </>
      )}
      {row.replyNote && <small>{row.replyNote}</small>}
      <small>Read their full reply in your mailbox and edit the answer before you send it.</small>
    </details>
  );
}

export function PromisedLinkStatus({ row }) {
  if (!row.linkUrl) return null;
  return (
    <small>
      {row.linkStatus ? (
        <>
          Link on {row.linkUrl}: {LINK_STATUS[row.linkStatus] || row.linkStatus} (checked{" "}
          {String(row.linkCheckedAt || "").slice(0, 10)})
        </>
      ) : (
        <>Promised on {row.linkUrl}</>
      )}
    </small>
  );
}

export function CheckPromisedLinks({ reportId, onDone }) {
  const [state, setState] = useState({ busy: false, error: "", result: "" });
  async function run() {
    setState({ busy: true, error: "", result: "" });
    try {
      const payload = await runLinkOutreach(reportId, "check-links");
      const live = payload.checks.filter((row) => row.status === "live").length;
      setState({
        busy: false,
        error: "",
        result: forCount(
          payload.checks.length,
          `${live} of 1 promised link is live.`,
          `${live} of ${payload.checks.length} promised links are live.`
        )
      });
      onDone?.();
    } catch (error) {
      setState({ busy: false, error: error.message, result: "" });
    }
  }
  return (
    <div className="link-engine-actions">
      <BusyButton className="app-button-secondary" disabled={state.busy} onClick={run} type="button">
        {state.busy ? "Checking…" : "Check promised links"}
      </BusyButton>
      {state.result && <StatusMessage tone="success">{state.result}</StatusMessage>}
      {state.error && <StatusMessage tone="error">{state.error}</StatusMessage>}
    </div>
  );
}

export function LinkUrlField({ domain, onSave, busy }) {
  const [value, setValue] = useState("");
  const checks = useFieldErrors();
  const id = `link-page-${domain}`;
  return (
    <form
      {...checks.formProps}
      className="content-score-form"
      onSubmit={checks.guard((event) => {
        event.preventDefault();
        onSave(domain, "replied", value.trim());
        setValue("");
      })}
    >
      <label>
        Page where they'll add your link
        <input
          {...checks.fieldProps(id, "Page address")}
          onChange={(event) => setValue(event.target.value)}
          placeholder="https://"
          required
          type="url"
          value={value}
        />
      </label>
      {checks.errorFor(id)}
      <BusyButton className="app-button-secondary" disabled={busy} type="submit">
        Save and watch it
      </BusyButton>
      <p className="quiet-note">On Pro and Agency Workspace we re-check it every week and tell you if the link goes.</p>
    </form>
  );
}

export function MentionsAndRequests({ reportId }) {
  const [mentions, setMentions] = useState({ status: "idle", data: null, error: "" });
  const [requests, setRequests] = useState({ status: "idle", data: null, error: "" });

  const load = (action, setter, key) => async () => {
    setter({ status: "loading", data: null, error: "" });
    try {
      const payload = await fetchLinkOutreach(reportId, action);
      setter({ status: "ready", data: payload[key], error: "" });
    } catch (error) {
      setter({ status: "error", data: null, error: error.message });
    }
  };

  return (
    <>
      <h3>Mentions without a link</h3>
      <p className="quiet-note">
        News and Hacker News stories from the last three months that name you but don&apos;t link to you. These are the
        easiest links to win: ask the writer to add one.
      </p>
      {mentions.status !== "ready" && (
        <BusyButton
          className="app-button-secondary"
          disabled={mentions.status === "loading"}
          onClick={load("mentions", setMentions, "mentions")}
          type="button"
        >
          {mentions.status === "loading" ? "Reading the stories…" : "Find unlinked mentions"}
        </BusyButton>
      )}
      {mentions.error && <StatusMessage tone="error">{mentions.error}</StatusMessage>}
      {mentions.data && !mentions.data.mentions.length && (
        <StatusMessage>
          No unlinked mentions of “{mentions.data.brand}” in {mentions.data.searched || 0} recent{" "}
          {forCount(mentions.data.searched, "story", "stories")}
          {mentions.data.linked ? <>; {mentions.data.linked} already link to you</> : ""}.
        </StatusMessage>
      )}
      <TableExport
        filename="unlinked-mentions"
        label="unlinked mentions"
        rows={[
          ["Title", "Domain", "URL", "Source", "Seen", "Snippet"],
          ...(mentions.data?.mentions || []).map((row) => [
            row.title,
            row.domain,
            row.url,
            row.source,
            row.seenAt,
            row.snippet
          ])
        ]}
      />
      {mentions.data?.mentions?.length > 0 && (
        <div className="keyword-rank-grid">
          {mentions.data.mentions.map((row) => (
            <article key={row.url} className="keyword-rank-row">
              <div>
                <span>
                  {row.source} · {row.seenAt}
                </span>
                <strong>
                  <a href={row.url} target="_blank" rel="noreferrer">
                    {row.title || row.domain}
                  </a>
                </strong>
                <small>“…{row.snippet}…”</small>
              </div>
              <ProspectActions reportId={reportId} domain={row.domain} />
            </article>
          ))}
        </div>
      )}
      <h3>Journalist requests</h3>
      <p className="quiet-note">
        Recent #journorequest and #PRrequest posts that match your topics. Answer fast: writers pick the first good
        reply.
      </p>
      {requests.status !== "ready" && (
        <BusyButton
          className="app-button-secondary"
          disabled={requests.status === "loading"}
          onClick={load("journalist-requests", setRequests, "requests")}
          type="button"
        >
          {requests.status === "loading" ? "Looking…" : "Find requests"}
        </BusyButton>
      )}
      {requests.error && <StatusMessage tone="error">{requests.error}</StatusMessage>}
      {requests.data && !requests.data.requests.length && (
        <StatusMessage>
          No open requests match your topics this fortnight. We check again each time you look.
        </StatusMessage>
      )}
      <TableExport
        filename="journalist-requests"
        label="journalist requests"
        rows={[
          ["Author", "Posted", "Matches", "Request", "URL"],
          ...(requests.data?.requests || []).map((row) => [
            row.author,
            row.postedAt.slice(0, 10),
            row.matched.join("; "),
            row.text,
            row.url
          ])
        ]}
      />
      {requests.data?.requests?.length > 0 && (
        <div className="keyword-rank-grid">
          {requests.data.requests.map((row) => (
            <KeywordRankRow
              key={row.id}
              tone="is-live"
              label={
                <>
                  {row.author} · {row.postedAt.slice(0, 10)} · matches {row.matched.join(", ")}
                </>
              }
              title={
                <a href={row.url} target="_blank" rel="noreferrer">
                  Open the request
                </a>
              }
              detail={row.text}
              proof=""
            />
          ))}
        </div>
      )}
    </>
  );
}
