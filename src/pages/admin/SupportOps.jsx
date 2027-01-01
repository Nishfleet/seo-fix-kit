import { useCallback, useEffect, useState } from "react";
import StatusMessage from "../../StatusMessage.jsx";
import { apiFetch } from "../../api.js";
import { formatDate } from "../../lib/format.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { settleField, settleForm, settleText } from "../../lib/settle-field.js";

const STATUS_LABELS = { open: "Needs reply", waiting: "Replied", closed: "Closed" };
const ROADMAP_LABELS = { planned: "Planned", in_progress: "In progress", shipped: "Shipped" };
const enc = encodeURIComponent;

const percentText = (value) => (value === null || value === undefined ? "—" : `${value}%`);

function useAdminList(path) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const load = useCallback(
    () =>
      apiFetch(path, { fallbackError: "Could not load." })
        .then((payload) => {
          setData(payload);
          setError("");
        })
        .catch((failure) => setError(failure.message)),
    [path]
  );
  useEffect(() => {
    load();
  }, [load]);
  return { data, error, load, setError };
}

function SupportInbox() {
  const { data, error, load, setError } = useAdminList("/admin/support");
  const [busy, setBusy] = useState("");
  const stats = data?.stats;
  const tickets = data?.tickets || [];

  async function act(ticket, action) {
    setBusy(`${ticket.id}:${action}`);
    try {
      await apiFetch(`/admin/support/${enc(ticket.id)}`, {
        method: "PATCH",
        body: { action },
        fallbackError: "Could not update the message."
      });
      await load();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy("");
    }
  }

  return (
    <section className="admin-panel fix-queue-panel" aria-labelledby="support-inbox-title">
      <div className="section-heading queue-heading">
        <div>
          <p className="beta-eyebrow">Support</p>
          <h2 id="support-inbox-title">Support inbox</h2>
        </div>
        <div className="queue-summary">
          <span>Waiting over 24h {stats?.waitingOverDay ?? "—"}</span>
          <span>
            First reply {stats?.medianFirstReplyHours === null || !stats ? "—" : `${stats.medianFirstReplyHours}h`}
          </span>
          <span>CSAT {percentText(stats?.csat.pct)}</span>
          <span>Deflection {percentText(stats?.deflection.pct)}</span>
        </div>
      </div>
      <StatusMessage tone="error">{error}</StatusMessage>
      <div className="fix-queue-list">
        {tickets.map((ticket) => (
          <article className={`fix-queue-card ${ticket.status === "open" ? "paid" : ""}`} key={ticket.id}>
            <div className="fix-queue-main">
              <div>
                <span className={`status-pill${ticket.status === "open" && ticket.ageHours >= 24 ? " critical" : ""}`}>
                  {STATUS_LABELS[ticket.status] || ticket.status}
                </span>
                {ticket.csatAnswer && (
                  <span className={`status-pill ${ticket.csatAnswer === "yes" ? "notice" : "warning"}`}>
                    {ticket.csatAnswer === "yes" ? "Solved" : "Not solved"}
                  </span>
                )}
                <h3>{ticket.email}</h3>
                <p>{ticket.message}</p>
                <p>
                  {ticket.ageHours}h old · {ticket.pagePath || "/"}
                  {ticket.ownerEmail ? ` · signed in as ${ticket.ownerEmail}` : ""}
                  {ticket.repliedAt ? ` · replied ${formatDate(ticket.repliedAt)}` : ""}
                </p>
              </div>
              <div className="queue-links">
                <a href={`mailto:${ticket.email}?subject=${enc(`Re: ${ticket.message.slice(0, 60)}`)}`}>Reply</a>
                {ticket.status === "open" && (
                  <BusyButton
                    className="action-link"
                    disabled={Boolean(busy)}
                    onClick={() => act(ticket, "replied")}
                    type="button"
                  >
                    Mark replied
                  </BusyButton>
                )}
                {ticket.status === "closed" ? (
                  <BusyButton
                    className="action-link"
                    disabled={Boolean(busy)}
                    onClick={() => act(ticket, "reopen")}
                    type="button"
                  >
                    Reopen
                  </BusyButton>
                ) : (
                  <BusyButton
                    className="action-link paid-action"
                    disabled={Boolean(busy)}
                    onClick={() => act(ticket, "close")}
                    type="button"
                  >
                    Close
                  </BusyButton>
                )}
              </div>
            </div>
          </article>
        ))}
        {data && !tickets.length && <p className="quiet-note">No support messages yet.</p>}
      </div>
    </section>
  );
}

const DISCOUNT_LABELS = { pending: "Waiting", approved: "Approved", declined: "Declined", used: "Used" };

function DiscountRequests() {
  const { data, error, load, setError } = useAdminList("/admin/discount-requests");
  const [busy, setBusy] = useState("");
  const highlighted = new URLSearchParams(window.location.search).get("discount") || "";
  const requests = data?.requests || [];

  useEffect(() => {
    if (highlighted && data) document.getElementById("discount-requests")?.scrollIntoView({ block: "start" });
  }, [data, highlighted]);

  async function decide(item, verdict) {
    setBusy(item.id);
    try {
      await apiFetch(`/admin/discount-requests/${enc(item.id)}/${verdict}`, {
        method: "POST",
        fallbackError: "Could not save the decision."
      });
      await load();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy("");
    }
  }

  return (
    <section className="admin-panel fix-queue-panel" aria-labelledby="discount-requests-title" id="discount-requests">
      <div className="section-heading queue-heading">
        <div>
          <p className="beta-eyebrow">Billing</p>
          <h2 id="discount-requests-title">Student and nonprofit requests</h2>
        </div>
        <div className="queue-summary">
          <span>Waiting {requests.filter((item) => item.status === "pending").length}</span>
        </div>
      </div>
      <StatusMessage tone="error">{error}</StatusMessage>
      <div className="fix-queue-list">
        {requests.map((item) => (
          <article
            aria-current={item.id === highlighted ? "true" : undefined}
            className={`fix-queue-card ${item.status === "pending" ? "paid" : ""}`}
            key={item.id}
          >
            <div className="fix-queue-main">
              <div>
                <span className="status-pill">{DISCOUNT_LABELS[item.status] || item.status}</span>
                <h3>{item.organisation || item.ownerEmail}</h3>
                {item.note && <p>{item.note}</p>}
                <p>
                  {item.ownerEmail} · asked {formatDate(item.createdAt)}
                  {item.decidedAt ? ` · decided ${formatDate(item.decidedAt)}` : ""}
                </p>
              </div>
              {item.status !== "used" && (
                <div className="queue-links">
                  {item.status !== "approved" && (
                    <BusyButton
                      className="action-link paid-action"
                      disabled={Boolean(busy)}
                      onClick={() => decide(item, "approve")}
                      type="button"
                    >
                      Approve
                    </BusyButton>
                  )}
                  {item.status !== "declined" && (
                    <BusyButton
                      className="action-link"
                      disabled={Boolean(busy)}
                      onClick={() => decide(item, "decline")}
                      type="button"
                    >
                      Decline
                    </BusyButton>
                  )}
                </div>
              )}
            </div>
          </article>
        ))}
        {data && !requests.length && <p className="quiet-note">No discount requests yet.</p>}
      </div>
    </section>
  );
}

const dollars = (cents, currency = "USD") =>
  new Intl.NumberFormat("en-US", { style: "currency", currency }).format((Number(cents) || 0) / 100);

function ShopifyRefunds() {
  const { data, error, load, setError } = useAdminList("/admin/shopify-purchases");
  const [busy, setBusy] = useState("");
  const [amounts, setAmounts] = useState({});
  const [done, setDone] = useState("");
  const purchases = data?.purchases || [];

  async function record(item) {
    const typed = amounts[item.chargeId];
    const cents = typed ? Math.round(Number(typed) * 100) : 0;
    if (typed && !(cents > 0))
      return setError("Enter the refunded amount in dollars, or leave it empty for a full refund.");
    setBusy(item.chargeId);
    setDone("");
    try {
      await apiFetch("/admin/shopify-refunds", {
        method: "POST",
        body: { chargeId: item.chargeId, ...(cents ? { amount: cents } : {}) },
        fallbackError: "Could not record the refund."
      });
      setDone(`Recorded the refund for ${item.ownerEmail}.`);
      await load();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy("");
    }
  }

  return (
    <section className="admin-panel fix-queue-panel" aria-labelledby="shopify-refunds-title" id="shopify-refunds">
      <div className="section-heading queue-heading">
        <div>
          <p className="beta-eyebrow">Billing</p>
          <h2 id="shopify-refunds-title">Shopify refunds</h2>
        </div>
      </div>
      <p className="quiet-note">
        Refund the charge in the Shopify Partner Dashboard first. Shopify doesn't tell us about it, so record it here to
        turn off what it paid for.
      </p>
      <StatusMessage tone="error">{error}</StatusMessage>
      <StatusMessage tone="success">{done}</StatusMessage>
      <div className="fix-queue-list">
        {purchases.map((item) => {
          const left = item.amount - item.refunded;
          const open = item.plan ? item.status !== "refunded" : left > 0 && item.status !== "refunded";
          return (
            <article className="fix-queue-card" key={item.chargeId}>
              <div className="fix-queue-main">
                <div>
                  <span className="status-pill">
                    {item.status === "refunded" ? "Refunded" : item.plan ? item.status : "Paid"}
                  </span>
                  <h3>{item.kind}</h3>
                  <p>
                    {item.ownerEmail} · {item.plan ? "started" : dollars(item.amount, item.currency)}
                    {item.plan ? " " : " on "}
                    {formatDate(item.paidAt)}
                    {item.refunded ? ` · ${dollars(item.refunded, item.currency)} refunded` : ""}
                  </p>
                  {item.plan && (
                    <p className="quiet-note">
                      {item.proratedCredit
                        ? "Cancelled in the app, so Shopify already credited the unused days. Refund only the used part and enter that amount."
                        : "A full refund ends the plan now and cancels it in Shopify, with no second prorated credit. Enter an amount for a partial refund that keeps the plan."}
                    </p>
                  )}
                  <p className="quiet-note">{item.chargeId}</p>
                </div>
                {open && (
                  <div className="queue-links">
                    <label>
                      {item.proratedCredit ? "Amount refunded" : "Amount refunded (empty for all of it)"}
                      <input
                        inputMode="decimal"
                        onChange={(event) => setAmounts({ ...amounts, [item.chargeId]: event.target.value })}
                        placeholder={item.plan ? "" : (left / 100).toFixed(2)}
                        value={amounts[item.chargeId] || ""}
                      />
                    </label>
                    <BusyButton
                      className="action-link"
                      disabled={Boolean(busy)}
                      onClick={() => record(item)}
                      type="button"
                    >
                      Record refund
                    </BusyButton>
                  </div>
                )}
              </div>
            </article>
          );
        })}
        {data && !purchases.length && <p className="quiet-note">No Shopify purchases yet.</p>}
      </div>
    </section>
  );
}

function FreeReportUnlocks() {
  const { data, error, load, setError } = useAdminList("/admin/report-grants");
  const [email, setEmail] = useState("");
  const [site, setSite] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState("");
  const [done, setDone] = useState("");
  const grants = data?.grants || [];

  async function send(path, method, body, message) {
    setBusy(path + method);
    setDone("");
    try {
      await apiFetch(path, { method, body, fallbackError: "Could not save the unlock." });
      setDone(message);
      await load();
      return true;
    } catch (failure) {
      setError(failure.message);
      return false;
    } finally {
      setBusy("");
    }
  }

  async function grant(event) {
    event.preventDefault();
    const saved = await send("/admin/report-grants", "POST", { email, site, note }, `Unlocked ${site} for ${email}.`);
    if (saved) {
      settleField(setSite, site, "");
      settleText(setNote, note);
    }
  }

  return (
    <section className="admin-panel fix-queue-panel" aria-labelledby="report-grants-title" id="report-grants">
      <div className="section-heading queue-heading">
        <div>
          <p className="beta-eyebrow">Billing</p>
          <h2 id="report-grants-title">Free report unlocks</h2>
        </div>
      </div>
      <p className="quiet-note">
        Unlocks the account&apos;s newest report for one site, with its fixes, and its reruns of that site for 60 days,
        at no charge. No order, plan or trial starts. The account gets one email with a link to the report. Undo locks
        it again and sends nothing.
      </p>
      <StatusMessage tone="error">{error}</StatusMessage>
      <StatusMessage tone="success">{done}</StatusMessage>
      <form className="queue-links" onSubmit={grant}>
        <label>
          Account email
          <input onChange={(event) => setEmail(event.target.value)} required type="email" value={email} />
        </label>
        <label>
          Client site
          <input onChange={(event) => setSite(event.target.value)} placeholder="client.com" required value={site} />
        </label>
        <label>
          Note
          <input onChange={(event) => setNote(event.target.value)} value={note} />
        </label>
        <BusyButton className="action-link" disabled={Boolean(busy)} type="submit">
          Unlock report
        </BusyButton>
      </form>
      <div className="fix-queue-list">
        {grants.map((item) => (
          <article className="fix-queue-card" key={item.id}>
            <div className="fix-queue-main">
              <div>
                <span className="status-pill">{item.revokedAt ? "Undone" : "Unlocked"}</span>
                <h3>{item.host || item.reportId}</h3>
                <p>
                  {item.email} · by {item.grantedBy} on {formatDate(item.grantedAt)}
                  {item.revokedAt ? ` · undone by ${item.revokedBy} on ${formatDate(item.revokedAt)}` : ""}
                </p>
                <p className="quiet-note">
                  {item.emailSentAt
                    ? `Email sent ${formatDate(item.emailSentAt)}`
                    : item.emailError
                      ? `Email not sent: ${item.emailError}`
                      : "No email sent"}
                </p>
                {item.note && <p className="quiet-note">{item.note}</p>}
              </div>
              {!item.revokedAt && (
                <div className="queue-links">
                  <BusyButton
                    className="action-link"
                    disabled={Boolean(busy)}
                    onClick={() =>
                      send(
                        `/admin/report-grants/${encodeURIComponent(item.id)}`,
                        "DELETE",
                        undefined,
                        `Locked ${item.host || item.reportId} again.`
                      )
                    }
                    type="button"
                  >
                    Undo
                  </BusyButton>
                </div>
              )}
            </div>
          </article>
        ))}
        {data && !grants.length && <p className="quiet-note">No free unlocks yet.</p>}
      </div>
    </section>
  );
}

const OUTREACH_CHANNELS = [
  ["email", "Email"],
  ["form", "Contact form"],
  ["linkedin", "LinkedIn"],
  ["other", "Other"]
];

const AGENCY_STEP_LABELS = {
  requested: "Asked for a free fix",
  unlocked: "Report unlocked",
  wordpressConnected: "WordPress connected",
  fixApplied: "Fix applied",
  rerunConfirmed: "Rerun confirmed",
  paid: "Paid"
};

/** @param {{ item: Record<string, string>, reasons: Record<string, string>, busy: boolean, onSave: (body: Record<string, string>) => void }} props */
function OutreachOutcome({ item, reasons, busy, onSave }) {
  const [outcome, setOutcome] = useState(item.outcome || "");
  const [passReason, setPassReason] = useState(item.passReason || "");
  const [usesInstead, setUsesInstead] = useState(item.usesInstead || "");
  return (
    <form
      aria-label={`What came of the message to ${item.agencySite}`}
      className="queue-links"
      onSubmit={(event) => {
        event.preventDefault();
        onSave({ outcome, passReason, usesInstead });
      }}
    >
      <label>
        Answer
        <select onChange={(event) => setOutcome(event.target.value)} value={outcome}>
          <option value="">No answer yet</option>
          <option value="replied">Replied</option>
          <option value="passed">Passed</option>
        </select>
      </label>
      {outcome === "passed" && (
        <>
          <label>
            Why
            <select onChange={(event) => setPassReason(event.target.value)} required value={passReason}>
              <option value="">Pick a reason</option>
              {Object.entries(reasons).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Uses instead
            <input
              onChange={(event) => setUsesInstead(event.target.value)}
              placeholder="Tool or way they do it now"
              value={usesInstead}
            />
          </label>
        </>
      )}
      <BusyButton className="action-link" disabled={busy} type="submit">
        Save answer
      </BusyButton>
    </form>
  );
}

function AgencyOutreach() {
  const { data, error, load, setError } = useAdminList("/admin/agency-outreach");
  const [form, setForm] = useState({ agencySite: "", contact: "", channel: "email", sentOn: "", note: "" });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState("");
  const rows = data?.outreach || [];
  const funnel = data?.funnel;
  const field = (key) => (event) => setForm({ ...form, [key]: event.target.value });

  async function send(path, method, body, message) {
    setBusy(true);
    setDone("");
    try {
      await apiFetch(path, { method, body, fallbackError: "Could not save." });
      setDone(message);
      await load();
      return true;
    } catch (failure) {
      setError(failure.message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function logSent(event) {
    event.preventDefault();
    const sentAt = form.sentOn;
    const saved = await send(
      "/admin/agency-outreach",
      "POST",
      { agencySite: form.agencySite, contact: form.contact, channel: form.channel, sentAt, note: form.note },
      `Logged the message to ${form.agencySite}.`
    );
    if (saved) settleForm(setForm, form, { agencySite: "", contact: "", note: "" });
  }

  return (
    <section className="admin-panel fix-queue-panel" aria-labelledby="agency-outreach-title" id="agency-outreach">
      <div className="section-heading queue-heading">
        <div>
          <p className="beta-eyebrow">Sales</p>
          <h2 id="agency-outreach-title">Agency outreach</h2>
        </div>
      </div>
      <p className="quiet-note">
        Log each message sent to an agency outside the app, such as from Gmail, a contact form or LinkedIn, so the
        funnel starts at how many agencies saw the offer.
      </p>
      {funnel && (
        <ol className="queue-links" aria-label={`Agency funnel, last ${funnel.windowDays} days`}>
          <li>
            Saw the offer: <strong>{funnel.contacted}</strong>
          </li>
          <li>
            Of those, asked for a free fix: <strong>{funnel.contactedAsked}</strong> (
            {percentText(funnel.askedOfContacted)})
          </li>
          <li>
            Passed: <strong>{funnel.passed}</strong>
            {funnel.passReasons?.length > 0 &&
              ` (${funnel.passReasons.map((reason) => `${reason.label}: ${reason.count}`).join(", ")})`}
          </li>
          {funnel.usesInstead?.length > 0 && (
            <li>Use instead: {funnel.usesInstead.map((tool) => `${tool.label} (${tool.count})`).join(", ")}</li>
          )}
          {funnel.order.map((key) => (
            <li key={key}>
              {AGENCY_STEP_LABELS[key] || key}: <strong>{funnel.steps[key]}</strong>
              {key !== "requested" && ` (${percentText(funnel.ofRequested[key])} of those who asked)`}
            </li>
          ))}
        </ol>
      )}
      <StatusMessage tone="error">{error}</StatusMessage>
      <StatusMessage tone="success">{done}</StatusMessage>
      <form className="queue-links" onSubmit={logSent}>
        <label>
          Agency site
          <input onChange={field("agencySite")} placeholder="agency.com" required value={form.agencySite} />
        </label>
        <label>
          Sent to
          <input onChange={field("contact")} placeholder="name@agency.com or form page" value={form.contact} />
        </label>
        <label>
          Sent by
          <select onChange={field("channel")} value={form.channel}>
            {OUTREACH_CHANNELS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Sent on
          <input onChange={field("sentOn")} type="date" value={form.sentOn} />
        </label>
        <label>
          Note
          <input onChange={field("note")} value={form.note} />
        </label>
        <BusyButton className="action-link" disabled={busy} type="submit">
          Log message
        </BusyButton>
      </form>
      <div className="fix-queue-list">
        {rows.map((item) => (
          <article className="fix-queue-card" key={item.id}>
            <div className="fix-queue-main">
              <div>
                <span className="status-pill">{item.channelLabel}</span>
                <h3>{item.agencySite}</h3>
                <p>
                  {item.contact ? `${item.contact} · ` : ""}sent {formatDate(item.sentAt)} · logged by {item.loggedBy}
                </p>
                {item.note && <p className="quiet-note">{item.note}</p>}
                {item.outcome === "passed" && (
                  <p className="quiet-note">
                    Passed: {item.passReasonLabel}
                    {item.usesInstead ? `, uses ${item.usesInstead}` : ""}
                  </p>
                )}
                <OutreachOutcome
                  busy={busy}
                  item={item}
                  key={`${item.id}${item.outcomeAt}`}
                  onSave={(body) =>
                    send(
                      `/admin/agency-outreach/${enc(item.id)}`,
                      "PATCH",
                      body,
                      `Saved the answer from ${item.agencySite}.`
                    )
                  }
                  reasons={data?.passReasons || {}}
                />
                {item.outcome === "passed" && (
                  <p className="quiet-note">
                    Passed: {item.passReasonLabel}
                    {item.usesInstead ? `, uses ${item.usesInstead}` : ""}
                  </p>
                )}
                <OutreachOutcome
                  busy={busy}
                  item={item}
                  key={`${item.id}${item.outcomeAt}`}
                  onSave={(body) =>
                    send(
                      `/admin/agency-outreach/${enc(item.id)}`,
                      "PATCH",
                      body,
                      `Saved the answer from ${item.agencySite}.`
                    )
                  }
                  reasons={data?.passReasons || {}}
                />
              </div>
              <div className="queue-links">
                <BusyButton
                  className="action-link"
                  disabled={busy}
                  onClick={() =>
                    send(`/admin/agency-outreach/${enc(item.id)}`, "DELETE", undefined, `Removed ${item.agencySite}.`)
                  }
                  type="button"
                >
                  Remove
                </BusyButton>
              </div>
            </div>
          </article>
        ))}
        {data && !rows.length && <p className="quiet-note">No messages logged yet.</p>}
      </div>
    </section>
  );
}

function RoadmapManager() {
  const { data, error, load, setError } = useAdminList("/admin/roadmap");
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");

  async function send(path, method, body) {
    try {
      await apiFetch(path, { method, body, fallbackError: "Could not save the roadmap item." });
      await load();
      return true;
    } catch (failure) {
      setError(failure.message);
      return false;
    }
  }

  async function create(event) {
    event.preventDefault();
    if (await send("/admin/roadmap", "POST", { title, summary })) {
      settleField(setTitle, title, "");
      settleText(setSummary, summary);
    }
  }

  return (
    <section className="admin-panel fix-queue-panel" aria-labelledby="roadmap-admin-title">
      <div className="section-heading queue-heading">
        <div>
          <p className="beta-eyebrow">Public roadmap</p>
          <h2 id="roadmap-admin-title">Roadmap</h2>
        </div>
        <div className="queue-links">
          <a href="/roadmap" target="_blank" rel="noreferrer">
            View /roadmap
          </a>
        </div>
      </div>
      <StatusMessage tone="error">{error}</StatusMessage>
      <form className="invite-form" onSubmit={create}>
        <label htmlFor="roadmap-title">Title</label>
        <input id="roadmap-title" maxLength={120} onChange={(e) => setTitle(e.target.value)} required value={title} />
        <label htmlFor="roadmap-summary">Summary (optional)</label>
        <input id="roadmap-summary" maxLength={400} onChange={(e) => setSummary(e.target.value)} value={summary} />
        <button className="action-link paid-action" type="submit">
          Add to planned
        </button>
      </form>
      <div className="fix-queue-list">
        {(data?.items || []).map((item) => (
          <article className="fix-queue-card" key={item.id}>
            <div className="fix-queue-main">
              <div>
                <span className="status-pill">{ROADMAP_LABELS[item.status] || item.status}</span>
                <h3>{item.title}</h3>
                {item.summary && <p>{item.summary}</p>}
                <p>
                  {item.votes} {item.votes === 1 ? "vote" : "votes"}
                  {item.shippedAt ? ` · shipped ${formatDate(item.shippedAt)}` : ""}
                </p>
              </div>
              <div className="fulfillment-grid">
                <label>
                  Status
                  <select
                    onChange={(event) =>
                      send(`/admin/roadmap/${enc(item.id)}`, "PATCH", { status: event.target.value })
                    }
                    value={item.status}
                  >
                    {Object.entries(ROADMAP_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Changelog date
                  <input
                    defaultValue={item.changelogDate}
                    onBlur={(event) =>
                      event.target.value !== item.changelogDate &&
                      send(`/admin/roadmap/${enc(item.id)}`, "PATCH", { changelogDate: event.target.value })
                    }
                    placeholder="2026-12-05"
                  />
                </label>
                <button
                  className="action-link"
                  onClick={() => send(`/admin/roadmap/${enc(item.id)}`, "DELETE")}
                  type="button"
                >
                  Delete
                </button>
              </div>
            </div>
          </article>
        ))}
        {data && !data.items?.length && (
          <p className="quiet-note">Nothing on the roadmap yet. Items you add start as planned.</p>
        )}
      </div>
    </section>
  );
}

export function SupportOps() {
  return (
    <>
      <SupportInbox />
      <DiscountRequests />
      <ShopifyRefunds />
      <FreeReportUnlocks />
      <AgencyOutreach />
      <RoadmapManager />
    </>
  );
}
