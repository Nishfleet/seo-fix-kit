import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { CopyButton } from "../../components/CopyButton.jsx";
import { fetchLinkOutreach, runLinkOutreach } from "../../lib/requests.js";
import StatusMessage from "../../StatusMessage.jsx";
import { isFieldError, useFieldErrors } from "../../lib/use-field-errors.jsx";
import { focusRevealed } from "../../lib/focus-revealed.js";
import { BusyButton } from "../../components/BusyButton.jsx";

/** @description Facts from one of the prospect's own recent YouTube videos, each linked to the moment it was said,
 * so a pitch can open with something new. Shows nothing unless the server says the feature is on.
 * @param {{ reportId: string, domain: string }} props */
export function VideoFacts({ reportId, domain }) {
  const on = useQuery({
    queryKey: ["link-outreach", reportId, "video-facts"],
    queryFn: () => fetchLinkOutreach(reportId, "video-facts"),
    staleTime: Infinity,
    retry: false
  });
  const [open, setOpen] = useState(false);
  const [link, setLink] = useState("");
  const [state, setState] = useState({ busy: false, error: "", read: null });
  const field = useId();
  const checks = useFieldErrors();
  if (!on.data?.on) return null;

  async function find(event) {
    event.preventDefault();
    setState({ busy: true, error: "", read: null });
    try {
      const read = await runLinkOutreach(reportId, "video-facts", { videoUrl: link.trim(), domain });
      setState({ busy: false, error: "", read });
    } catch (error) {
      const onField = isFieldError(error);
      setState({ busy: false, error: onField ? "" : error.message, read: null });
      if (onField) checks.setError(field, error.message);
    }
  }

  if (!open)
    return (
      <button className="action-link" onClick={() => setOpen(true)} type="button">
        Facts from their video
      </button>
    );
  const facts = state.read?.facts || [];
  return (
    <form {...checks.formProps} className="content-score-form" onSubmit={checks.guard(find)}>
      <label htmlFor={field}>Link to one of their recent YouTube videos</label>
      <input
        {...checks.fieldProps(field, "Video link")}
        inputMode="url"
        onChange={(event) => setLink(event.target.value)}
        placeholder="https://www.youtube.com/watch?v=…"
        ref={focusRevealed}
        required
        type="url"
        value={link}
      />
      {checks.errorFor(field)}
      <BusyButton className="app-button-secondary" disabled={state.busy} type="submit">
        {state.busy ? "Watching…" : "Find facts"}
      </BusyButton>
      {state.error && <StatusMessage tone="error">{state.error}</StatusMessage>}
      {state.read && !facts.length && (
        <StatusMessage>No specific facts in the first 20 minutes. Try a different video.</StatusMessage>
      )}
      {facts.length > 0 && (
        <>
          <ol className="video-facts">
            {facts.map((row) => (
              <li key={row.url}>
                <a href={row.url} rel="noreferrer" target="_blank">
                  {row.timestamp}
                </a>{" "}
                {row.fact}
                {row.quote && <small> “{row.quote}”</small>}
              </li>
            ))}
          </ol>
          <p className="quiet-note">Read from the first 20 minutes. Play each one at its time before you quote it.</p>
          <CopyButton
            label="Copy facts"
            value={facts.map((row) => `${row.timestamp} ${row.fact} (${row.url})`).join("\n")}
          />
        </>
      )}
    </form>
  );
}
