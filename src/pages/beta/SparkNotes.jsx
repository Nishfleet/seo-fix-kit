import { sparkPosition } from "../../../shared/chart-notes.js";
import { NoteMarkers, NotesList } from "../../components/ChartNotes.jsx";

/** @param {{ notes: any[], points: Array<{ createdAt?: string }>, step?: number }} props
 * @returns {import("react").ReactNode} a marker for each dated note, placed between the checks it fell between: the
 *   one placement the old look's sparkline and the new look's score chart share
 */
export function TrendNoteMarkers({ notes, points, step = 0.06 }) {
  return <NoteMarkers notes={notes} positionOf={(note) => sparkPosition(note.day, points)} step={step} />;
}

export default function SparkNotes({ notes, points }) {
  return (
    <div className="spark-notes">
      <span className="spark-notes-box">
        <TrendNoteMarkers notes={notes} points={points} />
      </span>
    </div>
  );
}

/** @param {{ notes: any[] }} props @returns {import("react").ReactNode} the list inside the trend's notes disclosure,
 *   loaded with this module while the disclosure's summary line is already drawn */
export function SparkNotesBody({ notes }) {
  return <NotesList notes={notes} title="What happened during this trend" />;
}
