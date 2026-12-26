import { useState } from "react";
import { WEBHOOK_EVENT_DETAILS, WEBHOOK_EVENTS } from "../../../shared/webhook-events.js";
import { sentenceCase } from "../../lib/sentence-case.js";
import { useNewLook } from "../../lib/new-look.js";
import { BusyButton } from "../../components/BusyButton.jsx";

function webhookEventLabel(event, newLook) {
  const label = WEBHOOK_EVENT_DETAILS[event]?.[0] || event;
  return newLook ? sentenceCase(label) : label;
}

/** @param {{ event: string }} props */
export function WebhookEventName({ event }) {
  return webhookEventLabel(event, useNewLook());
}

export default function WebhookEventsEditor({ busy, onCancel, onSave, webhook }) {
  const newLook = useNewLook();
  const chat = webhook.kind && webhook.kind !== "webhook";
  const [mode, setMode] = useState(webhook.eventsMode || "chosen");
  const [picked, setPicked] = useState(webhook.events || []);
  const choices = [
    ...(chat ? [["default", "Default chat alerts", "Alerts we add later reach this channel too."]] : []),
    ["all", "Every event", "Includes every event we add later."],
    ["chosen", "Only these events", "Pick from the list below."]
  ];
  return (
    <form
      className="webhook-events-editor"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(mode === "chosen" ? picked : mode);
      }}
    >
      <fieldset className="webhook-sites">
        <legend>Which alerts go here</legend>
        {choices.map(([value, label, hint]) => (
          <label key={value} title={hint}>
            <input
              checked={mode === value}
              name={`events-${webhook.id}`}
              onChange={() => setMode(value)}
              type="radio"
            />
            {label}
          </label>
        ))}
      </fieldset>
      {mode === "chosen" && (
        <fieldset className="webhook-sites">
          <legend>Events</legend>
          {WEBHOOK_EVENTS.map((event) => (
            <label key={event} title={WEBHOOK_EVENT_DETAILS[event]?.[1] || event}>
              <input
                checked={picked.includes(event)}
                onChange={(change) =>
                  setPicked(change.target.checked ? [...picked, event] : picked.filter((item) => item !== event))
                }
                type="checkbox"
              />
              {webhookEventLabel(event, newLook)}
            </label>
          ))}
        </fieldset>
      )}
      <div className="webhook-events-actions">
        <BusyButton className="app-button" disabled={busy || (mode === "chosen" && !picked.length)} type="submit">
          Save alerts
        </BusyButton>
        <BusyButton className="app-button-secondary" disabled={busy} onClick={onCancel} type="button">
          Cancel
        </BusyButton>
      </div>
    </form>
  );
}
