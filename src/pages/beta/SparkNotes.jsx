import { sparkPosition } from "../../../shared/chart-notes.js";
import { NoteMarkers, NotesList } from "../../components/ChartNotes.jsx";

export default function SparkNotes({ notes, points }) {
  return (
    <div className="spark-notes">
      <span className="spark-notes-box">
        <NoteMarkers notes={notes} positionOf={(note) => sparkPosition(note.day, points)} step={0.06} />
      </span>
    </div>
  );
}

export function SparkNotesList({ notes }) {
  return (
    <details className="spark-notes-details">
      <summary>{notes.length === 1 ? "1 note on this trend" : <>{notes.length} notes on this trend</>}</summary>
      <NotesList notes={notes} title="What happened during this trend" />
    </details>
  );
}
