import { useEffect, useState } from "react";
import { Badge } from "../../components/AppStates.jsx";
import { addDoNotContact, fetchDoNotContact, removeDoNotContact } from "../../lib/requests.js";
import StatusMessage from "../../StatusMessage.jsx";
import { useFieldErrors } from "../../lib/use-field-errors.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { handOnFocus } from "../../lib/focus-revealed.js";
import { settleText } from "../../lib/settle-field.js";
import { refusalText } from "../../lib/load-error.js";
import { isNewLook } from "../../lib/new-look.js";
import { holdsTerm, searchTerm } from "../../../shared/quoted-value.js";
import { toast } from "../../lib/toast.js";

const REASON_TONES = { opted_out: "bad", refused: "warn", manual: "neutral", imported: "neutral" };
const SHOWN = 50;

const addedText = ({ added, alreadyListed, skipped }) =>
  [
    `Added ${added}.`,
    alreadyListed ? `${alreadyListed} already on the list.` : "",
    skipped ? `${skipped} skipped because they weren’t an email address or a domain.` : ""
  ]
    .filter(Boolean)
    .join(" ");

export function DoNotContactList({ site, refreshKey = 0, onChange }) {
  const [list, setList] = useState({ status: "loading", entries: [], limit: 0, error: null });
  const [text, setText] = useState("");
  const checks = useFieldErrors();
  const [filter, setFilter] = useState("");
  const [state, setState] = useState({ busy: false, message: "", tone: "" });

  const readList = (payload) => ({
    status: "ready",
    entries: payload.entries || [],
    limit: payload.limit || 0,
    error: null
  });

  async function load() {
    try {
      setList(readList(await fetchDoNotContact()));
    } catch (error) {
      setList((current) => ({ ...current, status: "error", error }));
    }
  }

  useEffect(() => {
    let live = true;
    fetchDoNotContact().then(
      (payload) => live && setList(readList(payload)),
      (error) => live && setList((current) => ({ ...current, status: "error", error }))
    );
    return () => {
      live = false;
    };
  }, [refreshKey]);

  async function add(event) {
    event.preventDefault();
    setState({ busy: true, message: "", tone: "" });
    try {
      const result = await addDoNotContact({ entries: text, site });
      settleText(setText, text);
      setState({ busy: false, message: addedText(result), tone: "success" });
      await load();
      onChange?.();
    } catch (error) {
      setState({ busy: false, message: error.message, tone: "error" });
    }
  }

  async function remove(entry) {
    setState({ busy: true, message: "", tone: "" });
    try {
      await removeDoNotContact(entry);
      setState({ busy: false, message: "", tone: "" });
      toast(`${entry} can be contacted again.`);
      await load();
      onChange?.();
    } catch (error) {
      setState({ busy: false, message: "", tone: "" });
      toast(error.message, { tone: "error" });
    }
  }

  async function onFile(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > 500_000) {
      setState({ busy: false, message: "That file is too big. Keep it under 500 KB.", tone: "error" });
      return;
    }
    setText(await file.text());
  }

  const query = searchTerm(filter).toLowerCase();
  const shown = list.entries.filter((row) => !query || holdsTerm(row.entry, query));

  return (
    <details className="dnc-list">
      <summary>
        Do-not-contact list
        {list.status === "ready" && <Badge>{list.entries.length}</Badge>}
      </summary>
      <p className="quiet-note">
        Nobody here is emailed again, from any of your sites or clients. Replies that ask to be removed are added on
        their own. A domain blocks every address at it.
      </p>
      <form
        {...checks.formProps}
        className="dnc-add"
        onSubmit={checks.guard(add, () => setState({ busy: false, message: "", tone: "" }))}
      >
        <label htmlFor="dnc-entries">Add emails or domains</label>
        <textarea
          {...checks.fieldProps("dnc-entries", "Emails or domains")}
          onChange={(event) => setText(event.target.value)}
          placeholder={"editor@blog.com\nnews-site.com"}
          required
          rows={3}
          spellCheck={false}
          value={text}
        />
        {checks.errorFor("dnc-entries")}
        <div className="link-engine-actions">
          <BusyButton className="app-button" disabled={state.busy} type="submit">
            {state.busy ? "Saving…" : "Add to list"}
          </BusyButton>
          <input
            accept=".csv,.txt,text/csv,text/plain"
            className="visually-hidden"
            id="dnc-file"
            onChange={onFile}
            type="file"
          />
          <label className="app-button-secondary" htmlFor="dnc-file">
            Import a CSV
          </label>
        </div>
      </form>
      {state.message && <StatusMessage tone={state.tone || undefined}>{state.message}</StatusMessage>}
      {list.status === "error" && (
        <StatusMessage tone="error">
          {(isNewLook() && refusalText(list.error)) || "The list didn’t load. Try again."}
        </StatusMessage>
      )}
      {list.entries.length > 10 && (
        <input
          aria-label="Find on the do-not-contact list"
          className="dnc-filter"
          onChange={(event) => setFilter(event.target.value)}
          placeholder="Find an address or domain"
          type="search"
          value={filter}
        />
      )}
      {list.status === "ready" && !list.entries.length && <p className="quiet-note">Nobody is on the list yet.</p>}
      {shown.length > 0 && (
        <ul className="dnc-entries" aria-label="Do-not-contact list">
          {shown.slice(0, SHOWN).map((row) => (
            <li ref={handOnFocus} key={row.entry}>
              <strong>{row.entry}</strong>
              <Badge tone={REASON_TONES[row.reason]}>{row.reasonLabel}</Badge>
              <small>
                {row.createdAt.slice(0, 10)}
                {row.sourceSite ? <> · from {row.sourceSite}</> : ""}
              </small>
              <BusyButton
                className="text-button"
                disabled={state.busy}
                onClick={() => remove(row.entry)}
                type="button"
                aria-label={`Remove ${row.entry} from the do-not-contact list`}
              >
                Remove
              </BusyButton>
            </li>
          ))}
        </ul>
      )}
      {shown.length > SHOWN && (
        <p className="quiet-note">
          Showing {SHOWN} of {shown.length}. Search to find the rest.
        </p>
      )}
    </details>
  );
}
