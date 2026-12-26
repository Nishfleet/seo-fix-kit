import { useState, useCallback, useRef } from "react";
import { QUESTION_KIND_LABELS, questionMix, questionsFromNotes } from "../../../shared/ai-question-mix.js";
import { focusRevealed } from "../../lib/focus-revealed.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { useRemovalFocus } from "../../lib/use-removal-focus.js";

/** @param {{ texts: string[], brand: any, rivals: string[] }} props */
export function QuestionMix({ texts, brand, rivals }) {
  if (!texts.length) return null;
  const { counts, target, short } = questionMix(texts, brand, rivals);
  const kinds = Object.keys(counts);
  const gap = [...short].sort((a, b) => b.missing - a.missing)[0];
  return (
    <p className="app-card-subtle" data-testid="question-mix">
      Mix: {kinds.map((kind) => `${counts[kind]} ${QUESTION_KIND_LABELS[kind]}`).join(", ")}. A balanced set of{" "}
      {Math.max(texts.length, 15)} has about{" "}
      {kinds.map((kind) => `${target[kind]} ${QUESTION_KIND_LABELS[kind]}`).join(", ")}.
      {gap && (
        <>
          {" "}
          Biggest gap: {gap.missing} more {QUESTION_KIND_LABELS[gap.kind]} question{gap.missing === 1 ? "" : "s"}, like
          “{gap.example}”.
        </>
      )}
    </p>
  );
}

/** @param {{ chosen: Set<string>, id: string, onAdd: (text: string) => void }} props */
export function NotesToQuestions({ chosen, id, onAdd }) {
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState("");
  const [found, setFound] = useState(/** @type {string[] | null} */ (null));
  const field = useRef(/** @type {HTMLTextAreaElement | null} */ (null));
  const shown = (found || []).filter((text) => !chosen.has(text.toLowerCase()));
  const removal = useRemovalFocus(shown, field);
  const takeField = useCallback((node) => {
    field.current = node;
    focusRevealed(node);
  }, []);
  if (!open)
    return (
      <button className="text-button" onClick={() => setOpen(true)} type="button">
        Find questions in call notes, tickets or reviews
      </button>
    );
  return (
    <div className="aiv-notes-questions">
      <label htmlFor={`aiv-notes-${id}`}>Paste sales-call notes, support tickets or reviews</label>
      <textarea
        id={`aiv-notes-${id}`}
        onChange={(event) => setNotes(event.target.value)}
        ref={takeField}
        rows={5}
        value={notes}
      />
      <p className="app-card-subtle">
        Read here in your browser only. Nothing is sent or saved until you add a question.
      </p>
      <BusyButton
        className="text-button"
        disabled={!notes.trim()}
        onClick={() => setFound(questionsFromNotes(notes))}
        type="button"
      >
        Find questions
      </BusyButton>
      {found && !shown.length && <p className="app-card-subtle">No new questions found in that text.</p>}
      {shown.length > 0 && (
        <ul className="aiv-ideas" aria-label="Questions from your notes">
          {shown.map((text) => (
            <li key={text}>
              <span>{text}</span>
              <button
                className="text-button"
                onClick={() => {
                  removal.removing(text);
                  onAdd(text);
                }}
                ref={removal.actionRef(text)}
                type="button"
              >
                Add
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
