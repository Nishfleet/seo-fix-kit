import { useEffect, useMemo, useState } from "react";
import { Metric } from "../../components/Metric.jsx";
import { formatCount } from "../../lib/format.js";
import {
  cancelReviewRequests,
  connectMailbox,
  fetchMailbox,
  fetchReviewRequests,
  removeSmsSender,
  saveSmsSender,
  sendReviewRequests
} from "../../lib/requests.js";
import { REMIND_DAY_CHOICES, parseCustomers } from "../../../shared/review-request-send.js";
import StatusMessage from "../../StatusMessage.jsx";

const MAILBOX_LABELS = { google: "Gmail", microsoft: "Outlook" };
const STATUS_LABELS = {
  queued: "Waiting to send",
  sent: "Sent",
  failed: "Didn’t send",
  cancelled: "Stopped",
  opted_out: "Opted out"
};

function MailboxLine({ mailbox }) {
  const [providers, setProviders] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (mailbox) return undefined;
    let live = true;
    fetchMailbox().then(
      (payload) => live && setProviders(payload.providers || {}),
      () => live && setProviders({})
    );
    return () => {
      live = false;
    };
  }, [mailbox]);
  if (mailbox) return <p className="quiet-note">Emails go from {mailbox.email}, so replies land in your inbox.</p>;
  async function connect(provider) {
    setError("");
    try {
      const { url } = await connectMailbox(provider, `${window.location.pathname}${window.location.search}`);
      window.location.assign(url);
    } catch (failure) {
      setError(failure.message);
    }
  }
  const on = Object.entries(providers || {}).filter(([, enabled]) => enabled);
  if (!providers) return null;
  if (!on.length) return <StatusMessage>Sending from your mailbox isn’t switched on yet.</StatusMessage>;
  return (
    <div className="review-sender-connect">
      <p className="quiet-note">Connect the mailbox your customers know. Requests go from it, one by one.</p>
      <div className="link-engine-actions">
        {on.map(([provider]) => (
          <button className="app-button-secondary" key={provider} onClick={() => connect(provider)} type="button">
            Connect {MAILBOX_LABELS[provider]}
          </button>
        ))}
      </div>
      {error && <StatusMessage tone="error">{error}</StatusMessage>}
    </div>
  );
}

function SmsLine({ sms, onChange }) {
  const [form, setForm] = useState({ accountSid: "", authToken: "", from: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const payload = await saveSmsSender(form);
      onChange(payload.sms);
    } catch (failure) {
      setError(failure.message);
    }
    setBusy(false);
  }
  if (sms) {
    return (
      <p className="quiet-note">
        Texts go from {sms.from} through your Twilio account, which bills you per message.{" "}
        <button
          className="text-button"
          onClick={async () => {
            await removeSmsSender().catch(() => null);
            onChange(null);
          }}
          type="button"
        >
          Disconnect
        </button>
      </p>
    );
  }
  const field = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
  return (
    <form className="review-sender-sms" onSubmit={save}>
      <p className="quiet-note">
        Texts go through your own Twilio account, which bills you per message. Copy these from the Twilio console.
      </p>
      <div className="inline-fields">
        <label>
          Account SID
          <input autoComplete="off" onChange={field("accountSid")} spellCheck={false} value={form.accountSid} />
        </label>
        <label>
          Auth Token
          <input autoComplete="off" onChange={field("authToken")} type="password" value={form.authToken} />
        </label>
        <label>
          Send from
          <input
            autoComplete="off"
            inputMode="tel"
            onChange={field("from")}
            placeholder="+14155550100"
            value={form.from}
          />
        </label>
      </div>
      <button className="app-button-secondary" disabled={busy} type="submit">
        {busy ? "Checking…" : "Connect Twilio"}
      </button>
      {error && <StatusMessage tone="error">{error}</StatusMessage>}
    </form>
  );
}

export default function ReviewRequestSender({ reportId, subject, email, sms }) {
  const [state, setState] = useState({ status: "loading", data: null });
  const [channel, setChannel] = useState("email");
  const [customers, setCustomers] = useState("");
  const [remindDays, setRemindDays] = useState(5);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState({ tone: "", text: "" });

  useEffect(() => {
    let live = true;
    fetchReviewRequests(reportId).then(
      (payload) => {
        if (!live) return;
        if (payload.locked) return setState({ status: "hidden", data: null });
        setState({ status: "ready", data: payload });
        setRemindDays(payload.settings?.remindDays ?? 5);
      },
      () => live && setState({ status: "hidden", data: null })
    );
    return () => {
      live = false;
    };
  }, [reportId]);

  const parsed = useMemo(() => parseCustomers(customers), [customers]);
  const reachable = parsed.customers.filter((row) => (channel === "email" ? row.email : row.phone)).length;

  if (state.status !== "ready") return null;
  const { data } = state;
  const ready = channel === "email" ? Boolean(data.mailbox) : Boolean(data.sms);

  async function submit() {
    setBusy("send");
    setNote({ tone: "", text: "" });
    try {
      const payload = await sendReviewRequests(reportId, {
        channel,
        customers,
        subject,
        body: email,
        sms,
        remindDays
      });
      const { queued, optedOut, recent } = payload.queued;
      const left = [
        optedOut && `${formatCount(optedOut)} opted out before`,
        recent && `${formatCount(recent)} were asked in the last 90 days`
      ].filter(Boolean);
      setNote({
        tone: "success",
        text: `${formatCount(queued)} ${queued === 1 ? "request is" : "requests are"} on the way.${left.length ? ` Skipped: ${left.join(", ")}.` : ""}`
      });
      setCustomers("");
      setState({ status: "ready", data: payload });
    } catch (failure) {
      setNote({ tone: "error", text: failure.message });
    }
    setBusy("");
  }

  async function stop() {
    setBusy("stop");
    try {
      const payload = await cancelReviewRequests(reportId);
      setState({ status: "ready", data: payload });
      setNote({ tone: "", text: "" });
    } catch (failure) {
      setNote({ tone: "error", text: failure.message });
    }
    setBusy("");
  }

  const { totals } = data;
  return (
    <div className="review-sender">
      <div className="review-sender-head">
        <h3>Send it for you</h3>
        <div className="team-sites-toggle" role="radiogroup" aria-label="Send by">
          {[
            ["email", "Email"],
            ["sms", "Text message"]
          ].map(([value, label]) => (
            <button
              aria-checked={channel === value}
              className={channel === value ? "active" : ""}
              key={value}
              onClick={() => setChannel(value)}
              role="radio"
              type="button"
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {channel === "email" ? (
        <MailboxLine mailbox={data.mailbox} />
      ) : (
        <SmsLine
          onChange={(next) => setState((current) => ({ ...current, data: { ...current.data, sms: next } }))}
          sms={data.sms}
        />
      )}
      {ready && (
        <>
          <label className="review-sender-list">
            Customers
            <textarea
              onChange={(event) => setCustomers(event.target.value)}
              placeholder={
                channel === "email"
                  ? "One per line: name and email. Or paste a CSV export."
                  : "One per line: name and mobile number with country code, like +44 7700 900123."
              }
              rows={5}
              value={customers}
            />
          </label>
          <div className="review-sender-actions">
            <label>
              Reminder
              <select onChange={(event) => setRemindDays(Number(event.target.value))} value={remindDays}>
                {REMIND_DAY_CHOICES.map((days) => (
                  <option key={days} value={days}>
                    {days ? `One reminder after ${days} days, if the link wasn’t opened` : "No reminder"}
                  </option>
                ))}
              </select>
            </label>
            <button className="app-button" disabled={!reachable || busy === "send"} onClick={submit} type="button">
              {busy === "send"
                ? "Sending…"
                : reachable
                  ? `Send to ${formatCount(reachable)} ${reachable === 1 ? "customer" : "customers"}`
                  : "Send requests"}
            </button>
          </div>
          <p className="quiet-note">
            Everyone gets the same message, with an opt-out link. Nobody is asked twice within 90 days, and anyone who
            opted out is skipped.
          </p>
        </>
      )}
      {note.text && <StatusMessage tone={note.tone || undefined}>{note.text}</StatusMessage>}
      {totals.sent + totals.queued + totals.failed > 0 && (
        <>
          <div className="performance-grid">
            <Metric label="Sent" value={formatCount(totals.sent)} />
            <Metric label="Opened the link" value={formatCount(totals.clicked)} />
            <Metric label="Reminded" value={formatCount(totals.reminded)} />
            <Metric label="Opted out" value={formatCount(totals.optedOut)} />
          </div>
          {totals.queued > 0 && (
            <p className="quiet-note">
              {formatCount(totals.queued)} waiting to send, up to 100 emails or 200 texts a day.{" "}
              <button className="text-button" disabled={busy === "stop"} onClick={stop} type="button">
                Stop them
              </button>
            </p>
          )}
          <ul className="review-sender-recent">
            {data.requests.map((row) => (
              <li key={row.id}>
                <span>{row.name || row.contact}</span>
                <span className="quiet-note">
                  {row.clickedAt ? "Opened the link" : STATUS_LABELS[row.status] || row.status}
                  {row.reminded && !row.clickedAt ? ", reminded" : ""}
                  {row.error ? `: ${row.error}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
