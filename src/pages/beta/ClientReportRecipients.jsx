import "./client-reports.css";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import StatusMessage from "../../StatusMessage.jsx";
import { queryKeys } from "../../lib/queries.js";
import { useInPlaceForm } from "../../lib/use-in-place-form.js";
import { saveScheduleClients } from "../../lib/requests.js";
import { sentences } from "../../lib/sentences.js";
import { BusyButton } from "../../components/BusyButton.jsx";

const SUMMARY_MODES = [
  ["off", "Don’t write a summary"],
  ["review", "Draft it and hold the email for my approval"],
  ["publish", "Write it and send it"]
];

const SUMMARY_SAVED = {
  review: "After each check we’ll draft a summary and hold the client email until you approve it.",
  publish: "Each report email includes an AI-written summary."
};

export function ClientReportRecipients({ schedule }) {
  const queryClient = useQueryClient();
  const saved = schedule.clientEmails || [];
  const unsubscribed = schedule.unsubscribedEmails || [];
  const [open, setOpen] = useState(false);
  const { opener, region, field } = useInPlaceForm(open, setOpen);
  const [emails, setEmails] = useState(saved.join(", "));
  const [clientName, setClientName] = useState(schedule.clientName || "");
  const [summaryMode, setSummaryMode] = useState(schedule.clientSummaryMode || "off");
  const [fallback, setFallback] = useState(schedule.clientSummaryFallback || "send");
  const [status, setStatus] = useState("idle");
  const [message, setMessage] = useState(/** @type {string | string[]} */ (""));

  async function save(event) {
    event.preventDefault();
    setStatus("loading");
    setMessage("");
    try {
      const list = emails
        .split(/[\s,;]+/)
        .map((value) => value.trim())
        .filter(Boolean);
      const result = await saveScheduleClients(schedule.id, list, clientName, summaryMode, fallback);
      await queryClient.invalidateQueries({ queryKey: queryKeys.account });
      const active = result?.schedule?.clientEmails || list;
      const skipped = list.filter((email) =>
        (result?.schedule?.unsubscribedEmails || []).includes(email.toLowerCase())
      );
      setStatus("success");
      setMessage(
        sentences([
          active.length ? `Each new report goes to ${active.join(", ")}.` : "Client reports are off.",
          SUMMARY_SAVED[result?.schedule?.clientSummaryMode] || "",
          skipped.length ? `${skipped.join(", ")} unsubscribed, so they won’t get reports.` : ""
        ])
      );
      setOpen(false);
    } catch (error) {
      setStatus("error");
      setMessage(error.message || "The client addresses didn’t save. Try again.");
    }
  }

  return (
    <div className="client-recipients">
      {!open && (
        <p className="site-row-uptime">
          {saved.length ? <>Reports also go to {saved.join(", ")}. </> : ""}
          <button className="text-button accent-text" onClick={() => setOpen(true)} ref={opener} type="button">
            {saved.length ? "Change client emails" : "Email each report to a client"}
          </button>
        </p>
      )}
      {unsubscribed.length > 0 && (
        <p className="field-note client-recipients-unsubscribed">
          Unsubscribed: {unsubscribed.join(", ")}. They opted out from the report email, so reports won’t go to them
          even if you add them again.
        </p>
      )}
      {open && (
        <form className="client-recipients-form" onSubmit={save} ref={region}>
          <label htmlFor={`client-emails-${schedule.id}`}>Client emails (up to 5)</label>
          <input
            id={`client-emails-${schedule.id}`}
            onChange={(event) => setEmails(event.target.value)}
            placeholder="owner@client.com, marketing@client.com"
            ref={field}
            value={emails}
          />
          <label htmlFor={`client-name-${schedule.id}`}>Client name (optional)</label>
          <input
            id={`client-name-${schedule.id}`}
            onChange={(event) => setClientName(event.target.value)}
            placeholder="Acme Widgets"
            value={clientName}
          />
          <label htmlFor={`client-summary-${schedule.id}`}>Plain-language summary</label>
          <select
            id={`client-summary-${schedule.id}`}
            onChange={(event) => setSummaryMode(event.target.value)}
            value={summaryMode}
          >
            {SUMMARY_MODES.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          {summaryMode === "review" && (
            <>
              <label htmlFor={`client-fallback-${schedule.id}`}>If you don’t approve within 3 days</label>
              <select
                id={`client-fallback-${schedule.id}`}
                onChange={(event) => setFallback(event.target.value)}
                value={fallback}
              >
                <option value="send">Send the report without the summary</option>
                <option value="skip">Don’t send that report</option>
              </select>
            </>
          )}
          <p className="field-note">
            After each check they get a branded email with a link to the report and the PDF. Replies come to you, and
            they can unsubscribe themselves.
          </p>
          <div className="client-recipients-actions">
            <BusyButton className="app-button" disabled={status === "loading"} type="submit">
              {status === "loading" ? "Saving…" : "Save"}
            </BusyButton>
            <button className="app-button-secondary" onClick={() => setOpen(false)} type="button">
              Cancel
            </button>
          </div>
        </form>
      )}
      <StatusMessage tone={status}>{message}</StatusMessage>
    </div>
  );
}
