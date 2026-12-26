import { useId, useState } from "react";
import StatusMessage from "../../StatusMessage.jsx";
import { BRIEF_NOTES_MAX } from "../../../shared/brief-overrides.js";
import { useFieldErrors } from "../../lib/use-field-errors.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { handOnFocus } from "../../lib/focus-revealed.js";

function Removable({ items, label, onRemove, busy }) {
  if (!items.length) return null;
  return (
    <ul className="content-brief-chips" aria-label={label}>
      {items.map((item) => (
        <li ref={handOnFocus} key={item}>
          <span>{item}</span>
          <BusyButton
            aria-label={`Remove “${item}”`}
            className="text-button"
            disabled={busy}
            onClick={() => onRemove(item)}
            type="button"
          >
            ×
          </BusyButton>
        </li>
      ))}
    </ul>
  );
}

function AddLine({ label, name, placeholder, onAdd, busy }) {
  const [value, setValue] = useState("");
  const checks = useFieldErrors();
  const id = useId();
  return (
    <form
      {...checks.formProps}
      className="content-brief-add"
      onSubmit={checks.guard((event) => {
        event.preventDefault();
        if (!value.trim()) return;
        onAdd(value.trim());
        setValue("");
      })}
    >
      <label>
        {label}
        <input
          {...checks.fieldProps(id, name)}
          maxLength={160}
          onChange={(event) => setValue(event.target.value)}
          placeholder={placeholder}
          required
          value={value}
        />
      </label>
      {checks.errorFor(id)}
      <BusyButton className="app-button-secondary" disabled={busy} type="submit">
        Add
      </BusyButton>
    </form>
  );
}

export default function BriefCustomise({ brief, customise, onRivals, rereading }) {
  const overrides = brief.overrides || {};
  const { state, save } = customise;
  const busy = state.status === "saving" || rereading;
  const [notes, setNotes] = useState(overrides.notes || "");
  const [words, setWords] = useState(overrides.targetWords ? String(overrides.targetWords) : "");
  const [rivals, setRivals] = useState((brief.benchmark.competitors || []).map((page) => page.url).join("\n"));
  const checks = useFieldErrors();
  const rivalChecks = useFieldErrors();
  const extraTerms = overrides.extraTerms || [];
  const without = (list, item) => list.filter((value) => value !== item);
  return (
    <details className="content-brief-plan content-brief-customise">
      <summary>Customise the brief</summary>
      <p className="field-note">
        Changes apply to the score here, on the share link, in the Google Docs and WordPress sidebars and through the
        API, and they stay when the brief is read again.
      </p>
      <form
        {...checks.formProps}
        className="content-brief-notes-form"
        onSubmit={checks.guard((event) => {
          event.preventDefault();
          save({ notes, targetWords: words ? Number(words) : null });
        })}
      >
        <label>
          Notes for the writer
          <textarea
            maxLength={BRIEF_NOTES_MAX}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Angle, audience, call to action, links to include, deadline"
            rows={4}
            value={notes}
          />
        </label>
        <label>
          Word target
          <input
            {...checks.fieldProps("brief-word-target", "Word target")}
            inputMode="numeric"
            max={20000}
            min={100}
            onChange={(event) => setWords(event.target.value.replace(/[^0-9]/g, ""))}
            placeholder={`About ${brief.benchmark.wordCount}, the typical ranking page`}
            type="number"
            value={words}
          />
        </label>
        {checks.errorFor("brief-word-target")}
        <BusyButton className="app-button-secondary" disabled={busy} type="submit">
          Save notes and target
        </BusyButton>
      </form>
      <h4>Terms</h4>
      <AddLine
        busy={busy}
        label="Add a term the page must use"
        name="Term"
        onAdd={(term) => save({ extraTerms: [...extraTerms, { term, target: 1 }] })}
        placeholder="free returns"
      />
      <Removable
        busy={busy}
        items={extraTerms.map((item) => item.term)}
        label="Terms you added"
        onRemove={(term) => save({ extraTerms: extraTerms.filter((item) => item.term !== term) })}
      />
      {(overrides.excludedTerms || []).length > 0 && (
        <>
          <p className="field-note">Dropped from the score. Remove one to bring it back.</p>
          <Removable
            busy={busy}
            items={overrides.excludedTerms}
            label="Terms you dropped"
            onRemove={(term) => save({ excludedTerms: without(overrides.excludedTerms, term) })}
          />
        </>
      )}
      <p className="field-note">Use × next to a term in the score to drop it, like a rival’s brand name.</p>
      <h4>Outline</h4>
      <AddLine
        busy={busy}
        label="Add a section"
        name="Section"
        onAdd={(heading) => save({ extraHeadings: [...(overrides.extraHeadings || []), heading] })}
        placeholder="How to choose the right size"
      />
      <Removable
        busy={busy}
        items={overrides.extraHeadings || []}
        label="Sections you added"
        onRemove={(heading) => save({ extraHeadings: without(overrides.extraHeadings || [], heading) })}
      />
      <AddLine
        busy={busy}
        label="Add a question to answer"
        name="Question"
        onAdd={(question) => save({ extraQuestions: [...(overrides.extraQuestions || []), question] })}
        placeholder="Do they run small?"
      />
      <Removable
        busy={busy}
        items={overrides.extraQuestions || []}
        label="Questions you added"
        onRemove={(question) => save({ extraQuestions: without(overrides.extraQuestions || [], question) })}
      />
      <h4>Competing pages</h4>
      <form
        {...rivalChecks.formProps}
        className="content-brief-notes-form"
        onSubmit={rivalChecks.guard((event) => {
          event.preventDefault();
          onRivals(rivals.split(/\s+/).filter(Boolean).slice(0, 5));
        })}
      >
        <label>
          Pages to compare against, one per line (up to 5)
          <textarea
            {...rivalChecks.fieldProps("brief-rival-pages", "Pages to compare against")}
            onChange={(event) => setRivals(event.target.value)}
            required
            rows={5}
            value={rivals}
          />
        </label>
        {rivalChecks.errorFor("brief-rival-pages")}
        <BusyButton className="app-button-secondary" disabled={busy} type="submit">
          {rereading ? "Reading the pages…" : "Re-read these pages"}
        </BusyButton>
        <small className="field-note">
          Reading new pages rebuilds the terms and sections. Your notes, changes and draft carry over; a share link
          needs to be made again.
        </small>
      </form>
      {state.status === "error" && <StatusMessage tone="error">{state.error}</StatusMessage>}
      {state.status === "saved" && <small aria-live="polite">Saved.</small>}
    </details>
  );
}
