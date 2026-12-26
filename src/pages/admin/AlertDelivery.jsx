import { useState } from "react";
import StatusMessage from "../../StatusMessage.jsx";
import { postAdminTestAlert } from "../../lib/requests.js";
import { BusyButton } from "../../components/BusyButton.jsx";

/** @description Where ops alerts go and whether the last ones arrived, with a button that sends a test alert through the same path. */
export function AlertDelivery({ adminToken, delivery, onSent }) {
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState(null);
  const pushTargets = delivery?.pushTargets || [];
  const recent = delivery?.recent || [];

  async function sendTest() {
    setSending(true);
    setResult(null);
    const answer = await postAdminTestAlert(adminToken);
    setResult(answer);
    setSending(false);
    onSent?.();
  }

  const carried = (answer) =>
    [
      answer.pushed ? `push to ${answer.pushTargets.join(", ")}` : "",
      answer.emailed ? `email to the admin address${delivery?.emailDomain ? ` at ${delivery.emailDomain}` : ""}` : ""
    ]
      .filter(Boolean)
      .join(" and ");

  return (
    <section className="admin-panel" aria-label="Ops alerts">
      <div className="section-heading">
        <p className="beta-eyebrow">Ops alerts</p>
        <h2>Where alerts go</h2>
      </div>
      <p>
        Push: {pushTargets.length ? pushTargets.join(", ") : "none set"}. Email:{" "}
        {delivery?.emailReady
          ? `on${delivery.emailDomain ? `, to an address at ${delivery.emailDomain}` : ""}`
          : "not set up"}
        .
      </p>
      {!pushTargets.length && !delivery?.emailReady && (
        <StatusMessage tone="error">No alert can reach anyone. Set ALERT_NTFY_URL or the admin email.</StatusMessage>
      )}
      <BusyButton className="action-link" disabled={sending} onClick={sendTest} type="button">
        {sending ? "Sending" : "Send test alert"}
      </BusyButton>
      {result?.delivered && (
        <StatusMessage tone="success">Sent by {carried(result)}. Check that it arrived.</StatusMessage>
      )}
      {result && !result.delivered && <StatusMessage tone="error">{result.error}</StatusMessage>}
      <div className="invite-list">
        {recent.map((row) => (
          <div key={`${row.key}-${row.at}`}>
            <strong>{row.key.startsWith("test:") ? "Test alert" : row.key.replace(/:\d{4}-\d\d-\d\d$/, "")}</strong>
            <span>
              {row.status === "sent" ? "Sent" : row.status === "error" ? "Failed" : row.status} ·{" "}
              {row.at ? row.at.slice(0, 16).replace("T", " ") : ""} UTC
              {row.error ? ` · ${row.error}` : ""}
            </span>
          </div>
        ))}
        {!recent.length && <p className="quiet-note">No alerts sent yet.</p>}
      </div>
    </section>
  );
}
