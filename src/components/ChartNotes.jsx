import { useCallback, useEffect, useId, useRef, useState } from "react";
import { groupNotes, NOTE_GLYPH, NOTE_KIND_LABEL } from "../../shared/chart-notes.js";
import { upcomingGoogleUpdates } from "../../shared/google-updates.js";
import { Link } from "../lib/router.jsx";
import { useChartWidth } from "../lib/use-chart-width.js";
import { useFieldErrors } from "../lib/use-field-errors.jsx";
import "./chart-notes.css";
import { BusyButton } from "./BusyButton.jsx";
import { forCount } from "../../shared/for-count.js";
import { settleText } from "../lib/settle-field.js";
import { isNewLook } from "../lib/new-look.js";

const SHOWN = 6;
const TARGET = 24;
const COARSE_TARGET = 44;

function targetSize() {
  return typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches ? COARSE_TARGET : TARGET;
}

function noteDate(day) {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC"
  }).format(new Date(`${day}T12:00:00Z`));
}

function NoteSource({ note }) {
  if (note.url)
    return (
      <a href={note.url} rel="noreferrer" target="_blank">
        {note.kind === "google" ? "Google source" : note.kind === "pr" ? "View pull request" : "Open"}
      </a>
    );
  if (note.path) return <Link to={note.path}>Open report</Link>;
  return null;
}

/** @description In the new look a marker's note is dismissed like any menu: Escape, a press outside it or focus leaving.
 * @param {boolean} open whether a press pinned the note @param {() => void} close unpins it */
function useDismissedNote(open, close) {
  const marker = useRef(/** @type {HTMLSpanElement | null} */ (null));
  const [near, setNear] = useState(false);
  const [hushed, setHushed] = useState(false);
  useEffect(() => {
    if (!(open || near) || hushed || !isNewLook()) return undefined;
    const dismiss = (event) => {
      if (event.type === "keydown") {
        if (event.key !== "Escape" || event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        setHushed(true);
        close();
      } else if (!marker.current?.contains(event.target)) close();
    };
    const on = marker.current?.contains(document.activeElement) ? marker.current : document;
    on.addEventListener("keydown", dismiss);
    document.addEventListener("pointerdown", dismiss);
    return () => {
      on.removeEventListener("keydown", dismiss);
      document.removeEventListener("pointerdown", dismiss);
    };
  }, [open, near, hushed, close]);
  const arrive = () => {
    setNear(true);
    setHushed(false);
  };
  const leave = () => {
    setNear(false);
    setHushed(false);
  };
  const handlers = {
    onFocus: arrive,
    onPointerEnter: arrive,
    onPointerLeave: () => {
      if (!marker.current?.contains(document.activeElement)) leave();
    },
    onBlur: (event) => {
      if (!isNewLook() || marker.current?.contains(event.relatedTarget)) return;
      leave();
      if (event.relatedTarget) close();
    }
  };
  return { marker, hushed, wake: () => setHushed(false), handlers };
}

function Marker({ group, onToggle, onClose, open }) {
  const tipId = useId();
  const { marker, hushed, wake, handlers } = useDismissedNote(open, onClose);
  const [first] = group.notes;
  const label = group.notes.map((note) => `${noteDate(note.day)}: ${note.text}`).join("; ");
  return (
    <span
      {...handlers}
      className={`chart-note${open ? " is-open" : ""}${hushed ? " is-hushed" : ""}${group.position > 0.6 ? " is-end" : ""}`}
      data-kind={group.notes.length > 1 ? "many" : first.kind}
      ref={marker}
      style={{ left: `${(group.position * 100).toFixed(2)}%` }}
    >
      <button
        aria-describedby={tipId}
        aria-expanded={open}
        aria-label={label}
        onClick={() => {
          wake();
          onToggle();
        }}
        type="button"
      >
        <span aria-hidden="true">{group.notes.length > 1 ? group.notes.length : NOTE_GLYPH[first.kind] || "N"}</span>
      </button>
      <span className="chart-note-tip" id={tipId} role="tooltip">
        {group.notes.map((note) => (
          <span key={note.id}>
            <small>
              {noteDate(note.day)} · {NOTE_KIND_LABEL[note.kind]}
            </small>
            <strong>{note.text}</strong>
            {note.focus && <span>Google’s focus: {note.focus}</span>}
            <NoteSource note={note} />
          </span>
        ))}
      </span>
    </span>
  );
}

/** @param {{ notes: any[], positionOf: (note: any) => number, step?: number }} props notes closer than one tap
 *   target on the drawn chart share a marker that lists each of them, so every marker stays its own target
 * @returns {import("react").ReactNode} */
export function NoteMarkers({ notes, positionOf, step = 0.015 }) {
  const [openAt, setOpenAt] = useState(-1);
  const { ref, width } = useChartWidth(0, 1);
  const close = useCallback(() => setOpenAt(-1), []);
  if (!notes?.length) return null;
  const groups = groupNotes(notes, positionOf, width > 0 ? Math.max(step, targetSize() / width) : step);
  return (
    <div className="chart-notes-layer" ref={ref}>
      {groups.map((group, index) => (
        <Marker
          group={group}
          key={group.notes[0].id}
          onClose={close}
          onToggle={() => setOpenAt(openAt === index ? -1 : index)}
          open={openAt === index}
        />
      ))}
    </div>
  );
}

export function NotesList({ notes, onDelete = null, deleting = "", title = "Notes on this chart" }) {
  const [all, setAll] = useState(false);
  if (!notes?.length) return null;
  const newest = [...notes].reverse();
  const shown = all ? newest : newest.slice(0, SHOWN);
  return (
    <div className="chart-notes-list">
      <p className="chart-notes-title">{title}</p>
      <ul>
        {shown.map((note) => (
          <li data-kind={note.kind} key={note.id}>
            <span aria-hidden="true" className="chart-notes-glyph">
              {NOTE_GLYPH[note.kind] || "N"}
            </span>
            <span>
              <small>
                {noteDate(note.day)} · {NOTE_KIND_LABEL[note.kind]}
              </small>{" "}
              {note.text}
              {note.focus && <> · Google’s focus: {note.focus}</>} <NoteSource note={note} />
              {note.editable && onDelete && (
                <BusyButton
                  className="chart-notes-delete"
                  disabled={deleting === note.id}
                  onClick={() => onDelete(note.id)}
                  type="button"
                >
                  Delete
                </BusyButton>
              )}
            </span>
          </li>
        ))}
      </ul>
      {newest.length > SHOWN && (
        <button className="chart-notes-more" onClick={() => setAll(!all)} type="button">
          {all ? (
            "Show fewer"
          ) : (
            <>
              Show all {newest.length} {forCount(newest.length, "note", "notes")}
            </>
          )}
        </button>
      )}
    </div>
  );
}

function monthName(month) {
  return new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${month}-15T12:00:00Z`)
  );
}

/** @param {{ notes: Array<{ id: string, kind: string }> }} props the chart's notes, so an update that has started
 *   is not also listed as coming
 * @returns {import("react").ReactNode} ranking updates Google has announced but not started, without a start day
 */
export function UpcomingUpdates({ notes }) {
  const started = (notes || [])
    .filter((note) => note.kind === "google")
    .map((note) => ({ id: note.id.replace(/^google-/, "") }));
  const upcoming = upcomingGoogleUpdates(started);
  if (!upcoming.length) return null;
  return (
    <ul className="chart-notes-upcoming">
      {upcoming.map((entry) => (
        <li key={entry.id}>
          <small>Announced, not started · expected {monthName(entry.month)}</small> {entry.name}
          {entry.focus && <> · Google’s focus: {entry.focus}</>}{" "}
          <a href={entry.url} rel="noreferrer" target="_blank">
            Google source
          </a>
        </li>
      ))}
    </ul>
  );
}

export function AddNoteForm({ onAdd, busy, error }) {
  const today = new Date().toISOString().slice(0, 10);
  const [day, setDay] = useState(today);
  const [text, setText] = useState("");
  const id = useId();
  const checks = useFieldErrors();
  return (
    <form
      {...checks.formProps}
      className="chart-notes-form"
      onSubmit={checks.guard((event) => {
        event.preventDefault();
        onAdd({ day, text }).then((ok) => ok && settleText(setText, text));
      })}
    >
      <label>
        Date
        <input
          {...checks.fieldProps(`${id}-day`, "Date")}
          max={today}
          onChange={(event) => setDay(event.target.value)}
          required
          type="date"
          value={day}
        />
      </label>
      {checks.errorFor(`${id}-day`)}
      <label>
        Note
        <input
          {...checks.fieldProps(`${id}-text`, "Note")}
          maxLength={200}
          onChange={(event) => setText(event.target.value)}
          placeholder="Launched the new homepage"
          required
          value={text}
        />
      </label>
      {checks.errorFor(`${id}-text`)}
      <BusyButton className="app-button-secondary" disabled={busy} type="submit">
        {busy ? "Adding…" : "Add note"}
      </BusyButton>
      {error && (
        <p className="chart-notes-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
