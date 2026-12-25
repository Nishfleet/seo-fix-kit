import { useEffect, useState } from "react";
import { Metric } from "../../components/Metric.jsx";
import { formatCount, formatDay } from "../../lib/format.js";
import {
  addDoNotContact,
  disconnectMailbox,
  fetchLinkOpportunities,
  fetchMailbox,
  fetchOutreachMessages,
  saveOutreach
} from "../../lib/requests.js";
import StatusMessage from "../../StatusMessage.jsx";
import {
  CheckPromisedLinks,
  LinkUrlField,
  MentionsAndRequests,
  PromisedLinkStatus,
  ProspectActions,
  ReplySort
} from "./LinkOutreachTools.jsx";
import { TableExport } from "../../components/TableExport.jsx";
import { OutreachComposer } from "./OutreachComposer.jsx";
import { DoNotContactList } from "./DoNotContactList.jsx";
import { VideoFacts } from "./VideoFacts.jsx";
import { recentContactNote } from "../../../shared/do-not-contact.js";

const MAILBOX_OUTCOMES = {
  connected: "Mailbox connected. Outreach now sends from it.",
  denied: "The mailbox wasn’t connected because access was declined.",
  scope: "Allow sending email on Google’s screen to send from Gmail.",
  locked: "Sending outreach comes with Pro and Agency Workspace.",
  expired: "That sign-in took too long. Try again.",
  error: "The mailbox didn’t connect. Try again."
};

function nextFollowUp(messages, domain) {
  const bounced = messages.find((row) => row.domain === domain && row.status === "bounced");
  if (bounced) return `The email to ${bounced.to} bounced, so the follow-ups were stopped. Find another contact.`;
  const next = messages
    .filter((row) => row.domain === domain && row.status === "scheduled")
    .sort((a, b) => (a.sendAt < b.sendAt ? -1 : 1))[0];
  if (!next) return "";
  if (next.error) return `Follow-up ${next.step}: ${next.error}`;
  return `Follow-up ${next.step} goes ${next.sendAt.slice(0, 10)} unless they reply.`;
}

const STEPS = [
  ["contacted", "Contacted"],
  ["replied", "Replied"],
  ["won", "Won the link"],
  ["skipped", "Not a fit"]
];

const STATUS_LABELS = { contacted: "Contacted", replied: "Replied", won: "Won", lost: "Lost", skipped: "Not a fit" };

const dateOnly = (value) => (value ? value.slice(0, 10) : "");

function movement(row) {
  if (!row.change) return row.points.length > 1 ? "no change" : "first check";
  return `${row.change > 0 ? "up" : "down"} ${Math.abs(row.change)} since ${formatDay(row.since)}`;
}

function OutreachButtons({ domain, current = "", busy, onSave, onNever }) {
  return (
    <div className="link-engine-actions">
      {STEPS.filter(([status]) => status !== current).map(([status, label]) => (
        <button
          key={status}
          type="button"
          className="app-button-secondary"
          disabled={busy}
          onClick={() => onSave(domain, status)}
        >
          {label}
        </button>
      ))}
      {onNever && (
        <button
          className="app-button-secondary"
          disabled={busy}
          onClick={() => onNever(domain)}
          title="Adds the site to your do-not-contact list, for every site and client"
          type="button"
        >
          Never contact
        </button>
      )}
    </div>
  );
}

export function LinkOpportunitiesPanel({ reportId, authority = null }) {
  const [state, setState] = useState({ status: "loading", links: null, error: "", busy: "" });
  const [mailbox, setMailbox] = useState(null);
  const [messages, setMessages] = useState([]);
  const [writing, setWriting] = useState("");
  const [notice] = useState(() =>
    typeof window === "undefined"
      ? ""
      : MAILBOX_OUTCOMES[new URLSearchParams(window.location.search).get("mailbox") || ""] || ""
  );

  useEffect(() => {
    let live = true;
    fetchMailbox().then(
      (payload) => {
        if (!live || !payload.eligible) return;
        setMailbox(payload);
        fetchOutreachMessages(reportId).then(
          (sent) => live && setMessages(sent.messages || []),
          () => null
        );
      },
      () => null
    );
    return () => {
      live = false;
    };
  }, [reportId]);

  async function afterSend() {
    setWriting("");
    const [payload, sent] = await Promise.all([
      fetchLinkOpportunities(reportId),
      fetchOutreachMessages(reportId).catch(() => ({ messages }))
    ]);
    setState({ status: "ready", links: payload.links, error: "", busy: "" });
    setMessages(sent.messages || []);
  }

  async function disconnect() {
    await disconnectMailbox().catch(() => null);
    setMailbox(await fetchMailbox().catch(() => null));
  }

  useEffect(() => {
    let live = true;
    fetchLinkOpportunities(reportId).then(
      (payload) => live && setState({ status: "ready", links: payload.links, error: "", busy: "" }),
      () => live && setState({ status: "hidden", links: null, error: "", busy: "" })
    );
    return () => {
      live = false;
    };
  }, [reportId]);

  async function reload() {
    const payload = await fetchLinkOpportunities(reportId).catch(() => null);
    if (payload) setState((current) => ({ ...current, links: payload.links }));
  }

  const [listVersion, setListVersion] = useState(0);

  async function onNever(domain) {
    setState((current) => ({ ...current, busy: domain, error: "" }));
    try {
      await addDoNotContact({ entries: domain, reason: "refused", site: state.links?.site || "" });
      const known = state.links?.outreach.some((row) => row.domain === domain);
      if (known) await saveOutreach(reportId, { domain, status: "lost", note: "On the do-not-contact list." });
      const payload = await fetchLinkOpportunities(reportId);
      setState({ status: "ready", links: payload.links, error: "", busy: "" });
      setListVersion((value) => value + 1);
      if (writing === domain) setWriting("");
    } catch (error) {
      setState((current) => ({ ...current, busy: "", error: error.message }));
    }
  }

  async function onSave(domain, status, linkUrl = "") {
    setState((current) => ({ ...current, busy: domain, error: "" }));
    try {
      await saveOutreach(reportId, { domain, status, ...(linkUrl ? { linkUrl } : {}) });
      const payload = await fetchLinkOpportunities(reportId);
      setState({ status: "ready", links: payload.links, error: "", busy: "" });
    } catch (error) {
      setState((current) => ({ ...current, busy: "", error: error.message }));
    }
  }

  const { links } = state;
  if (state.status !== "ready" || !links?.site) return null;
  const { summary } = links;
  const active = links.outreach.filter((row) => ["contacted", "replied"].includes(row.status));
  const done = links.outreach.filter((row) => !["contacted", "replied"].includes(row.status));
  const nothing = !links.opportunities.length && !links.outreach.length;

  return (
    <section className="link-engine-panel" aria-labelledby="link-engine-title">
      <div className="section-heading">
        <p className="beta-eyebrow">Link opportunities</p>
        <h2 id="link-engine-title">Who to ask for a link next</h2>
        <p>
          One list from everything we know about {links.site}: sites linking to your competitors, sites ranking for your
          keywords on Google, sites AI answers cite, and your server logs. Sites that already link to you, and sites
          you&apos;ve contacted, are left out.
        </p>
      </div>
      {state.error && <StatusMessage tone="error">{state.error}</StatusMessage>}
      {notice && <StatusMessage>{notice}</StatusMessage>}
      {mailbox?.mailbox?.status === "active" && (
        <p className="quiet-note">
          Outreach sends from {mailbox.mailbox.email} ({mailbox.mailbox.providerName}), up to {mailbox.dailyCap} a day.
          Replies are spotted automatically and stop the follow-ups.{" "}
          <button className="text-button" onClick={disconnect} type="button">
            Disconnect
          </button>
        </p>
      )}
      {authority && authority.own !== null && (
        <p className="quiet-note">
          Your authority is {authority.own}. The median of the top 3 rivals for your main keywords is {authority.target}
          {authority.gap > 0 ? `, so your link target is +${authority.gap}` : ", so you already match your market"}.
          Local sponsorships, local press and niche sites come first in this list.
        </p>
      )}
      {summary && (
        <div className="performance-grid">
          <Metric label="New opportunities" value={formatCount(summary.new)} />
          <Metric label="Backed by 2+ signals" value={formatCount(summary.multiSignal)} />
          <Metric label="In conversation" value={formatCount(active.length)} />
          <Metric label="Links won" value={formatCount(summary.outreach.won)} />
        </div>
      )}
      {nothing && (
        <StatusMessage>
          No opportunities yet. They appear once competitor links, Google rankings for your keywords, AI visibility
          tracking or a server log upload have data for this site.
        </StatusMessage>
      )}
      <TableExport
        filename="link-opportunities"
        label="link opportunities"
        rows={[
          ["Domain", "Score", "Authority", "Signals", "Why", "Pitch page", "Prompts"],
          ...links.opportunities.map((row) => [
            row.domain,
            row.score,
            row.authority,
            row.signals,
            row.reasons.join(". "),
            row.pitchUrl,
            row.prompts.join("; ")
          ])
        ]}
      />
      {links.opportunities.length > 0 && (
        <div className="keyword-rank-grid">
          {links.opportunities.slice(0, 20).map((row) => (
            <article key={row.domain} className={`keyword-rank-row ${row.signals >= 2 ? "is-live" : ""}`}>
              <div>
                <span>
                  Score {row.score}/100{row.authority !== null ? <> · authority {row.authority}</> : ""}
                </span>
                <strong>{row.domain}</strong>
                <small>{row.reasons.join(". ")}.</small>
                {recentContactNote(row.contactedFor) && <small>{recentContactNote(row.contactedFor)}</small>}
              </div>
              <p>
                {row.pitchUrl ? (
                  <>Pitch {row.pitchUrl}, your page that ranks for the same search.</>
                ) : row.prompts.length ? (
                  <>Pitch the page that answers "{row.prompts[0]}".</>
                ) : (
                  "Pitch the page of yours that covers the same topic."
                )}
              </p>
              <div className="link-engine-actions">
                {mailbox && (
                  <button
                    className="app-button-secondary"
                    onClick={() => setWriting(writing === row.domain ? "" : row.domain)}
                    type="button"
                  >
                    Write email
                  </button>
                )}
                <OutreachButtons
                  domain={row.domain}
                  busy={state.busy === row.domain}
                  onSave={onSave}
                  onNever={mailbox ? onNever : undefined}
                />
              </div>
              {!mailbox && <ProspectActions reportId={reportId} domain={row.domain} />}
              <VideoFacts reportId={reportId} domain={row.domain} />
              {mailbox && writing === row.domain && (
                <OutreachComposer
                  mailbox={mailbox}
                  onClose={() => setWriting("")}
                  onSent={afterSend}
                  opportunity={row}
                  reportId={reportId}
                  site={links.site}
                />
              )}
            </article>
          ))}
        </div>
      )}
      {active.length > 0 && (
        <>
          <h3>In conversation</h3>
          <TableExport
            filename="link-outreach"
            label="link outreach"
            rows={[
              ["Domain", "Status", "Updated", "Note", "Link URL"],
              ...links.outreach.map((row) => [
                row.domain,
                STATUS_LABELS[row.status] || row.status,
                dateOnly(row.updatedAt),
                row.note || (row.reasons || []).join(". "),
                row.linkUrl
              ])
            ]}
          />
          <div className="keyword-rank-grid">
            {active.map((row) => (
              <article key={row.domain} className="keyword-rank-row">
                <div>
                  <span>
                    {STATUS_LABELS[row.status]} {dateOnly(row.updatedAt)}
                  </span>
                  <strong>{row.domain}</strong>
                  <small>{row.note || `${row.reasons.join(". ")}.`}</small>
                  <PromisedLinkStatus row={row} />
                  <ReplySort row={row} />
                  {nextFollowUp(messages, row.domain) && <small>{nextFollowUp(messages, row.domain)}</small>}
                </div>
                {!row.linkUrl && <LinkUrlField domain={row.domain} busy={state.busy === row.domain} onSave={onSave} />}
                <OutreachButtons
                  domain={row.domain}
                  current={row.status}
                  busy={state.busy === row.domain}
                  onSave={onSave}
                  onNever={mailbox ? onNever : undefined}
                />
              </article>
            ))}
          </div>
        </>
      )}
      {links.outreach.some((row) => row.linkUrl) && <CheckPromisedLinks reportId={reportId} onDone={reload} />}
      <MentionsAndRequests reportId={reportId} />
      {summary?.doNotContact > 0 && (
        <p className="quiet-note">
          {formatCount(summary.doNotContact)} {summary.doNotContact === 1 ? "site is" : "sites are"} left out because
          they’re on your do-not-contact list.
        </p>
      )}
      {mailbox && <DoNotContactList onChange={reload} refreshKey={listVersion} site={links.site} />}
      {done.length > 0 && (
        <p className="quiet-note">
          Closed:{" "}
          {done
            .slice(0, 12)
            .map((row) => `${row.domain} (${STATUS_LABELS[row.status].toLowerCase()})`)
            .join(", ")}
          .
        </p>
      )}
      {links.aiReadPages.length > 0 && (
        <p className="quiet-note">
          Pages AI crawlers read most in your log, the best places to point new links:{" "}
          {links.aiReadPages
            .slice(0, 5)
            .map((row) => `${row.path} (${row.hits})`)
            .join(", ")}
          .
          {links.aiReferrals.length > 0 && (
            <>
              {" "}
              AI answers sent{" "}
              {links.aiReferrals.map((row) => `${formatCount(row.visits)} from ${row.engine}`).join(", ")}.
            </>
          )}
        </p>
      )}
      {links.serpHistory.some((row) => row.points.length > 1) && (
        <div className="scroll-x">
          <h3 className="table-caption" aria-hidden="true">
            Your Google positions over time
          </h3>
          <TableExport
            filename="google-positions"
            label="Google positions over time"
            rows={[
              ["Keyword", "Position now", "Change", "Since"],
              ...links.serpHistory.map((row) => [row.keyword, row.position, row.change, dateOnly(row.since)])
            ]}
          />
          <table className="log-bots">
            <caption className="visually-hidden">Your Google positions over time</caption>
            <thead>
              <tr>
                <th scope="col">Keyword</th>
                <th scope="col">Now</th>
                <th scope="col">Change</th>
              </tr>
            </thead>
            <tbody>
              {links.serpHistory.slice(0, 15).map((row) => (
                <tr key={row.keyword}>
                  <td>{row.keyword}</td>
                  <td>{row.position ? <>#{row.position}</> : "not in top 10"}</td>
                  <td>{movement(row)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
