import { useState } from "react";
import { parseKeywordLines } from "../../../shared/rank-tag-rules.js";
import { apiErrorMessage } from "../../api.js";
import StatusMessage from "../../StatusMessage.jsx";
import { useRankKeywords } from "./useRankKeywords.js";
import { useFieldErrors } from "../../lib/use-field-errors.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { handOnFocus } from "../../lib/focus-revealed.js";
import { settleText } from "../../lib/settle-field.js";

export default function TrackedKeywords({ reportId }) {
  const { list, save } = useRankKeywords(reportId);
  const [draft, setDraft] = useState("");
  const checks = useFieldErrors();
  const [state, setState] = useState({ busy: false, error: "", saved: false });

  async function change(body) {
    setState({ busy: true, error: "", saved: false });
    const { ok, payload } = await save(body);
    if (ok) {
      setState({ busy: false, error: "", saved: true });
      return true;
    }
    setState({ busy: false, error: apiErrorMessage(payload, "That didn’t save. Try again."), saved: false });
    return false;
  }

  async function add(event) {
    event.preventDefault();
    const keywords = parseKeywordLines(draft).map((row) => (row.tags.length ? row : row.keyword));
    if (keywords.length && (await change({ add: keywords }))) settleText(setDraft, draft);
  }

  if (!list || !list.cap) return null;
  return (
    <div className="tracked-keywords">
      <h3>Your keywords</h3>
      <p className="field-note">
        {list.keywords.length
          ? `${list.keywords.length} of ${list.cap} saved. They’re checked on every audit, scheduled ones too${list.searchConsoleFill ? `, and your top Search Console searches fill the other ${list.searchConsoleFill}` : ""}.`
          : `Add the keywords you want checked on every audit, even ones you don’t rank for yet. Until then your top Search Console searches are tracked.`}
      </p>
      {list.keywords.length > 0 && (
        <ul className="tracked-keyword-list" aria-label="Saved keywords">
          {list.keywords.map((row) => (
            <li ref={handOnFocus} key={row.keyword}>
              <span>{row.keyword}</span>
              <BusyButton
                aria-label={`Stop tracking ${row.keyword}`}
                disabled={state.busy}
                onClick={() => change({ remove: [row.keyword] })}
                type="button"
              >
                ×
              </BusyButton>
            </li>
          ))}
        </ul>
      )}
      <form
        {...checks.formProps}
        className="tracked-keyword-form"
        onSubmit={checks.guard(add, () => setState({ busy: false, error: "", saved: false }))}
      >
        <label className="visually-hidden" htmlFor="tracked-keyword-input">
          Keywords to track
        </label>
        <textarea
          {...checks.fieldProps("tracked-keyword-input", "Keywords", "tracked-keyword-hint")}
          onChange={(event) => setDraft(event.target.value)}
          required
          placeholder={"One per line. Add groups after a comma:\nplumber leeds, local; emergency"}
          rows={3}
          value={draft}
        />
        <BusyButton className="app-button-secondary" disabled={state.busy} type="submit">
          {state.busy ? "Saving…" : "Track"}
        </BusyButton>
      </form>
      <p className="field-note" id="tracked-keyword-hint">
        To put a keyword in groups, write it, a comma, then the groups separated by semicolons.
      </p>
      {state.error && <StatusMessage tone="error">{state.error}</StatusMessage>}
      {state.saved && !state.error && (
        <StatusMessage tone="success">Saved. Checked from your next audit.</StatusMessage>
      )}
    </div>
  );
}
