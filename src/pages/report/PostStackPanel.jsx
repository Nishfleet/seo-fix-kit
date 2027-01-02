import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { Metric } from "../../components/Metric.jsx";
import { formatCount } from "../../lib/format.js";
import {
  checkPostStackLinks,
  createPostStack,
  disconnectPublishAccount,
  fetchPostStacks,
  nudgePostStackIndexing,
  publishPostStackPost,
  recordPostStackPost,
  saveGistToken,
  startGoogleConnect,
  startLinkedinConnect
} from "../../lib/requests.js";
import StatusMessage from "../../StatusMessage.jsx";
import { postStacksQuery, publishAccountsQuery } from "./report-view-queries.js";
import { useFieldErrors } from "../../lib/use-field-errors.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { handOnFocus } from "../../lib/focus-revealed.js";
import { forCount } from "../../../shared/for-count.js";

const NEXT_LABELS = {
  post: "Ready to post",
  wait: "Posted. Check back in 2 days",
  check: "Posted. Check it's live",
  "add-link": "The link to your page is missing",
  "wait-for-google": "Live. Not in tracked Google results yet",
  done: "Live and in Google results"
};

const OPEN_LABELS = {
  linkedin: "LinkedIn",
  facebook: "Facebook",
  google_doc: "Google Docs",
  github_gist: "Gist",
  youtube: "YouTube",
  reddit: "Reddit",
  instagram: "Instagram",
  medium: "Medium",
  x: "X"
};

function PostCard({ post, busy, onRecord, account, onPublish }) {
  const checks = useFieldErrors();
  const urlId = useId();
  const [url, setUrl] = useState(post.postUrl || "");
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard?.writeText(post.body).catch(() => {});
    setCopied(true);
  };
  return (
    <article className={`keyword-rank-row ${post.next === "done" ? "is-live" : ""}`}>
      <div>
        <span>
          {post.label}
          {post.status === "skipped" ? " · skipped" : <> · {NEXT_LABELS[post.next] || ""}</>}
          {post.google ? (
            <>
              {" "}
              · #{post.google.position} for "{post.google.keyword}"
            </>
          ) : (
            ""
          )}
        </span>
        <strong>{post.title}</strong>
        {post.liveLabel && <small>{post.liveLabel}</small>}
      </div>
      <details>
        <summary>Read the draft{post.fileName ? <> ({post.fileName})</> : ""}</summary>
        <pre className="post-stack-body">{post.body}</pre>
        {post.linkInBio && <p>Put this link in your bio: {post.link}</p>}
      </details>
      {post.warnings.length > 0 && <StatusMessage>{post.warnings.join(" ")}</StatusMessage>}
      {post.status !== "skipped" && (
        <div className="link-engine-actions">
          <button type="button" className="app-button-secondary" onClick={copy}>
            {copied ? "Copied" : "Copy text"}
          </button>
          <a className="app-button-secondary" href={post.composeUrl} target="_blank" rel="noreferrer">
            Open {OPEN_LABELS[post.channel] || post.label}
          </a>
          {post.status === "draft" && post.publishable && account?.connected && (
            <BusyButton type="button" className="app-button" disabled={busy} onClick={() => onPublish(post.channel)}>
              {busy ? "Publishing…" : `Publish to ${OPEN_LABELS[post.channel]}`}
            </BusyButton>
          )}
          {post.status === "draft" && (
            <BusyButton
              type="button"
              className="app-button-secondary"
              disabled={busy}
              onClick={() => onRecord(post.channel, { status: "skipped" })}
            >
              Skip
            </BusyButton>
          )}
        </div>
      )}
      {post.status !== "skipped" && (
        <form
          {...checks.formProps}
          className="link-engine-actions"
          onSubmit={checks.guard((event) => {
            event.preventDefault();
            onRecord(post.channel, { postUrl: url });
          })}
        >
          <label>
            Posted at
            <input
              {...checks.fieldProps(urlId, "Posted at")}
              type="url"
              value={url}
              placeholder="https://"
              onChange={(event) => setUrl(event.target.value)}
              required
            />
          </label>
          {checks.errorFor(urlId)}
          <BusyButton type="submit" className="app-button-secondary" disabled={busy || url === post.postUrl}>
            Save link
          </BusyButton>
        </form>
      )}
    </article>
  );
}

function PublishAccounts({ accounts, busy, onSaveGist, onDisconnect }) {
  const gistChecks = useFieldErrors();
  const tokenId = useId();
  const [token, setToken] = useState("");
  const gist = accounts.github_gist;
  const docs = accounts.google_doc;
  const linkedin = accounts.linkedin;
  return (
    <details className="post-stack-accounts">
      <summary>
        Publish in one click from your own accounts (
        {formatCount([gist, docs, linkedin].filter((row) => row?.connected).length)} of 3 connected)
      </summary>
      <p>
        Gist, Google Docs and LinkedIn let apps post for you. Facebook, Instagram, YouTube and Reddit don&apos;t, so use
        Copy text and Open for those.
      </p>
      <div className="keyword-rank-grid">
        <article className="keyword-rank-row">
          <div>
            <span>GitHub Gist</span>
            <strong>{gist.connected ? `Connected as ${gist.account}` : "Not connected"}</strong>
            {!gist.connected && (
              <small>
                Make a classic token with only the gist box ticked at github.com/settings/tokens. We refuse tokens that
                can touch your code.
              </small>
            )}
          </div>
          {gist.connected ? (
            <BusyButton
              ref={handOnFocus}
              type="button"
              className="app-button-secondary"
              disabled={busy}
              onClick={() => onDisconnect("github_gist")}
            >
              Disconnect
            </BusyButton>
          ) : (
            <form
              {...gistChecks.formProps}
              className="link-engine-actions"
              onSubmit={gistChecks.guard((event) => {
                event.preventDefault();
                onSaveGist(token);
              })}
            >
              <label>
                Gist-only token
                <input
                  {...gistChecks.fieldProps(tokenId, "Gist-only token")}
                  type="password"
                  value={token}
                  autoComplete="off"
                  placeholder="ghp_"
                  onChange={(event) => setToken(event.target.value)}
                  required
                />
              </label>
              {gistChecks.errorFor(tokenId)}
              <BusyButton type="submit" className="app-button-secondary" disabled={busy}>
                Connect
              </BusyButton>
            </form>
          )}
        </article>
        {docs.available && (
          <article className="keyword-rank-row">
            <div>
              <span>Google Docs</span>
              <strong>{docs.connected ? `Allowed for ${docs.account}` : "Not allowed yet"}</strong>
              <small>We can only see the docs we create for you.</small>
            </div>
            {!docs.connected && (
              <button type="button" className="app-button-secondary" onClick={() => startGoogleConnect(["docs"])}>
                Allow Google Docs
              </button>
            )}
          </article>
        )}
        {linkedin.available && (
          <article className="keyword-rank-row">
            <div>
              <span>LinkedIn</span>
              <strong>{linkedin.connected ? `Connected as ${linkedin.account}` : "Not connected"}</strong>
              <small>Posts go out publicly as you. LinkedIn asks you to sign in again every 60 days.</small>
            </div>
            {linkedin.connected ? (
              <BusyButton
                ref={handOnFocus}
                type="button"
                className="app-button-secondary"
                disabled={busy}
                onClick={() => onDisconnect("linkedin")}
              >
                Disconnect
              </BusyButton>
            ) : (
              <button
                type="button"
                className="app-button-secondary"
                onClick={() => startLinkedinConnect(window.location.pathname)}
              >
                Connect LinkedIn
              </button>
            )}
          </article>
        )}
      </div>
    </details>
  );
}

export function PostStackPanel({ reportId }) {
  const checks = useFieldErrors();
  const keywordId = useId();
  const queryClient = useQueryClient();
  const stacks = useQuery(postStacksQuery(reportId));
  const publishAccounts = useQuery(publishAccountsQuery());
  const accounts = publishAccounts.data?.accounts || null;
  const setAccounts = (/** @type {any} */ next) =>
    queryClient.setQueryData(publishAccountsQuery().queryKey, { ...publishAccounts.data, accounts: next });
  const [state, setState] = useState({ error: "", notice: "", busy: "" });
  const [keyword, setKeyword] = useState("");
  const [subreddit, setSubreddit] = useState("");

  /** @param {string} busy @param {() => Promise<any>} task @param {string | ((result: any) => string)} [notice] */
  async function run(busy, task, notice = "") {
    setState((current) => ({ ...current, busy, error: "", notice: "" }));
    try {
      const result = await task();
      queryClient.setQueryData(postStacksQuery(reportId).queryKey, await fetchPostStacks(reportId));
      setState({ error: "", notice: typeof notice === "function" ? notice(result) : notice, busy: "" });
    } catch (error) {
      setState((current) => ({ ...current, busy: "", error: error.message }));
    }
  }

  const data = stacks.data?.postStacks;
  if (!data?.site) return null;
  const draft = (value) =>
    run("create", () => createPostStack(reportId, { keyword: value, subreddit }), "Drafts are ready below.");

  return (
    <section className="post-stack-panel" aria-labelledby="post-stack-title">
      <div className="section-heading">
        <p className="beta-eyebrow">Post stack</p>
        <h2 id="post-stack-title">Share each keyword&apos;s page on your own channels</h2>
        <p>
          For one keyword, we write a different, useful post for each channel you own: LinkedIn, your Facebook Page, a
          public Google Doc, a GitHub Gist, a YouTube community post, your subreddit and Instagram. Each links to your
          page. Publish in one click where the channel allows it, or post yourself and paste the link. We check every
          post daily, tell you if one disappears or loses its link, and watch for it in Google.
        </p>
      </div>
      {accounts && (
        <PublishAccounts
          accounts={accounts}
          busy={state.busy === "accounts"}
          onSaveGist={(token) =>
            run(
              "accounts",
              async () => setAccounts((await saveGistToken(token)).accounts),
              "GitHub is connected. Gist drafts now have a Publish button."
            )
          }
          onDisconnect={(channel) =>
            run(
              "accounts",
              async () => setAccounts((await disconnectPublishAccount(channel)).accounts),
              "Disconnected."
            )
          }
        />
      )}
      {state.error && <StatusMessage tone="error">{state.error}</StatusMessage>}
      {state.notice && <StatusMessage tone="success">{state.notice}</StatusMessage>}
      {data.stacks.length > 0 && (
        <div className="performance-grid">
          <Metric label="Keywords with a stack" value={formatCount(data.summary.stacks)} />
          <Metric label="Posts published" value={formatCount(data.summary.posted)} />
          <Metric label="Live with your link" value={formatCount(data.summary.live)} />
          <Metric label="Seen in Google results" value={formatCount(data.summary.inGoogle)} />
        </div>
      )}
      <form
        {...checks.formProps}
        className="link-engine-actions"
        onSubmit={checks.guard((event) => {
          event.preventDefault();
          draft(keyword);
        })}
      >
        <label>
          Keyword
          <input
            {...checks.fieldProps(keywordId, "Keyword")}
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            maxLength={120}
            required
          />
        </label>
        {checks.errorFor(keywordId)}
        <label>
          Your subreddit (optional)
          <input value={subreddit} placeholder="r/yourbrand" onChange={(event) => setSubreddit(event.target.value)} />
        </label>
        <BusyButton type="submit" className="app-button" disabled={state.busy === "create" || data.weeklyLimitReached}>
          {state.busy === "create" ? "Writing posts…" : "Draft posts"}
        </BusyButton>
      </form>
      {data.candidates.length > 0 && (
        <>
          <h3>Keywords to start with</h3>
          <div className="link-engine-actions">
            {data.candidates.slice(0, 8).map((row) => (
              <BusyButton
                key={row.keyword}
                type="button"
                className="app-button-secondary"
                disabled={Boolean(state.busy) || data.weeklyLimitReached}
                onClick={() => draft(row.keyword)}
              >
                {row.keyword} {row.position ? <>(#{row.position})</> : "(not in top 10)"}
              </BusyButton>
            ))}
          </div>
        </>
      )}
      {data.weeklyLimitReached && (
        <StatusMessage>
          You&apos;ve drafted 5 stacks this week. We cap it there so every post stays worth reading: Google penalises
          mass posting.
        </StatusMessage>
      )}
      {data.stacks.map((stack) => (
        <div key={stack.id}>
          <h3>
            &ldquo;{stack.keyword}&rdquo; · {formatCount(stack.summary.posted)} of {formatCount(stack.summary.total)}{" "}
            posted
          </h3>
          <p>Links to {stack.targetUrl}</p>
          <div className="link-engine-actions">
            <BusyButton
              type="button"
              className="app-button-secondary"
              disabled={Boolean(state.busy) || !stack.summary.posted}
              onClick={() =>
                run(
                  "check",
                  () => checkPostStackLinks(reportId),
                  (result) =>
                    forCount(
                      result.checks?.length,
                      "Checked 1 post.",
                      `Checked ${formatCount(result.checks?.length || 0)} posts.`
                    )
                )
              }
            >
              Check posts are live
            </BusyButton>
            <a
              className="app-button-secondary"
              href={`https://search.google.com/search-console/inspect?resource_id=${encodeURIComponent(data.searchConsoleProperty || `sc-domain:${data.site}`)}&id=${encodeURIComponent(stack.targetUrl)}`}
              target="_blank"
              rel="noreferrer"
            >
              Request indexing in Search Console
            </a>
            <BusyButton
              type="button"
              className="app-button-secondary"
              disabled={Boolean(state.busy)}
              onClick={() =>
                run(
                  `index-${stack.id}`,
                  () => nudgePostStackIndexing(reportId, stack.id),
                  (result) =>
                    result.indexing?.bing === "submitted"
                      ? "Your page was sent to Bing for a recrawl."
                      : "Connect Bing Webmaster Tools on the Sites page first, with this site verified there."
                )
              }
            >
              Send your page to Bing
            </BusyButton>
          </div>
          <div className="keyword-rank-grid">
            {stack.posts.map((post) => (
              <PostCard
                key={post.channel}
                post={post}
                busy={state.busy === `${stack.id}:${post.channel}`}
                onRecord={(channel, input) =>
                  run(`${stack.id}:${channel}`, () => recordPostStackPost(reportId, stack.id, { channel, ...input }))
                }
                account={accounts?.[post.channel]}
                onPublish={(channel) =>
                  run(
                    `${stack.id}:${channel}`,
                    () => publishPostStackPost(reportId, stack.id, channel),
                    "Published. The link is saved and we'll check it daily."
                  )
                }
              />
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}
