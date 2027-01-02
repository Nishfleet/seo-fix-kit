import { useEffect, useMemo, useState } from "react";
import { Metric } from "../../components/Metric.jsx";
import { formatCount } from "../../lib/format.js";
import {
  cancelReviewRequests,
  connectMailbox,
  fetchMailbox,
  removeSmsSender,
  saveSmsSender,
  sendReviewRequests
} from "../../lib/requests.js";
import { REMIND_DAY_CHOICES, parseCustomers } from "../../../shared/review-request-send.js";
import StatusMessage from "../../StatusMessage.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { handOnFocus } from "../../lib/focus-revealed.js";
import { forCount } from "../../../shared/for-count.js";
import { settleText } from "../../lib/settle-field.js";
import { toast } from "../../lib/toast.js";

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
      <p ref={handOnFocus} className="quiet-note">
        Texts go from {sms.from} through your Twilio account, which bills you per message.{" "}
        <button
          className="text-button"
          onClick={async () => {
            try {
              await removeSmsSender();
              onChange(null);
            } catch (failure) {
              toast(failure.message, { tone: "error" });
            }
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
      <BusyButton className="app-button-secondary" disabled={busy} type="submit">
        {busy ? "Checking…" : "Connect Twilio"}
      </BusyButton>
      {error && <StatusMessage tone="error">{error}</StatusMessage>}
    </form>
  );
}

export default function ReviewRequestSender({ reportId, subject, email, sms, destination, data, onData }) {
  const [channel, setChannel] = useState("email");
  const [customers, setCustomers] = useState("");
  const [remindDays, setRemindDays] = useState(data.settings?.remindDays ?? 5);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState({ tone: "", text: "" });

  const parsed = useMemo(() => parseCustomers(customers), [customers]);
  const reachable = parsed.customers.filter((row) => (channel === "email" ? row.email : row.phone)).length;

  const ready = channel === "email" ? Boolean(data.mailbox) : Boolean(data.sms);

  async function submit() {
    setBusy("send");
    setNote({ tone: "", text: "" });
    try {
      const payload = await sendReviewRequests(reportId, {
        channel,
        destination,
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
      settleText(setCustomers, customers);
      onData(payload);
    } catch (failure) {
      setNote({ tone: "error", text: failure.message });
    }
    setBusy("");
  }

  async function stop() {
    setBusy("stop");
    try {
      const payload = await cancelReviewRequests(reportId);
      onData(payload);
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
        <SmsLine onChange={(next) => onData({ ...data, sms: next })} sms={data.sms} />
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
                    {days
                      ? forCount(
                          days,
                          "One reminder after 1 day, if the link wasn’t opened",
                          `One reminder after ${days} days, if the link wasn’t opened`
                        )
                      : "No reminder"}
                  </option>
                ))}
              </select>
            </label>
            <BusyButton className="app-button" disabled={!reachable || busy === "send"} onClick={submit} type="button">
              {busy === "send"
                ? "Sending…"
                : reachable
                  ? `Send to ${formatCount(reachable)} ${reachable === 1 ? "customer" : "customers"}`
                  : "Send requests"}
            </BusyButton>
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
            <p ref={handOnFocus} className="quiet-note">
              {formatCount(totals.queued)} waiting to send, up to 100 emails or 200 texts a day.{" "}
              <BusyButton className="text-button" disabled={busy === "stop"} onClick={stop} type="button">
                Stop them
              </BusyButton>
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
