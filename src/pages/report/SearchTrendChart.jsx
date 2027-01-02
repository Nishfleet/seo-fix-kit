import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { googleNotes, monthPosition, monthSpan, notesBetween, siteKey } from "../../../shared/chart-notes.js";
import { GOOGLE_UPDATES } from "../../../shared/google-updates.js";
import { apiErrorMessage, apiRequest } from "../../api.js";
import { AddNoteForm, NoteMarkers, NotesList, UpcomingUpdates } from "../../components/ChartNotes.jsx";
import { formatCount } from "../../lib/format.js";
import { forCount } from "../../../shared/for-count.js";
import { toast } from "../../lib/toast.js";

const notesPath = (host) => `/api/sites/${encodeURIComponent(host)}/notes`;

async function loadNotes(host) {
  const { ok, payload } = await apiRequest(notesPath(host));
  if (!ok || !payload.ok) throw new Error(apiErrorMessage(payload, "Notes didn’t load."));
  return payload.notes || [];
}

function monthLabel(month, index, count) {
  const [year, number] = month.split("-");
  const short = new Intl.DateTimeFormat(undefined, { month: "short", timeZone: "UTC" }).format(
    new Date(`${month}-15T12:00:00Z`)
  );
  if (count <= 12) return index === 0 || number === "01" ? `${short} ${year}` : short;
  return index === 0 || number === "01" ? year : "";
}

export default function SearchTrendChart({ months, site }) {
  const host = siteKey(site);
  const client = useQueryClient();
  const key = ["site-notes", host];
  const query = useQuery({ queryKey: key, queryFn: () => loadNotes(host), enabled: Boolean(host), retry: false });
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const span = monthSpan(months);
  const all = query.data || googleNotes(GOOGLE_UPDATES);
  const notes = span ? notesBetween(all, span.from, span.to) : [];
  const top = Math.max(1, ...months.map((row) => row.clicks));

  async function add(input) {
    setBusy("add");
    setError("");
    const { ok, payload } = await apiRequest(notesPath(host), { method: "POST", body: input });
    setBusy("");
    if (!ok || !payload.ok) {
      setError(apiErrorMessage(payload, "The note wasn’t saved. Try again."));
      return false;
    }
    client.setQueryData(key, (old) => [...(Array.isArray(old) ? old : []), payload.note]);
    return true;
  }

  async function remove(id) {
    setBusy(id);
    const { ok, payload } = await apiRequest(`${notesPath(host)}/${encodeURIComponent(id)}`, { method: "DELETE" });
    setBusy("");
    if (!ok || !payload.ok)
      return toast(apiErrorMessage(payload, "The note wasn’t deleted. Try again."), { tone: "error" });
    client.setQueryData(key, (old) => (Array.isArray(old) ? old : []).filter((note) => note.id !== id));
  }

  return (
    <div className="trend-chart">
      <div className="trend-chart-plot">
        <ol aria-label="Clicks by month" className="search-months">
          {months.map((row, index) => (
            <li
              key={row.month}
              title={forCount(row.clicks, `${row.month}: 1 click`, `${row.month}: ${formatCount(row.clicks)} clicks`)}
            >
              <i style={{ height: `${Math.max(1, (row.clicks / top) * 100)}%` }} />
              <span aria-hidden="true">{monthLabel(row.month, index, months.length)}</span>
              <small className="visually-hidden">
                {row.month}: {formatCount(row.clicks)} {forCount(row.clicks, "click", "clicks")}
              </small>
            </li>
          ))}
        </ol>
        <NoteMarkers notes={notes} positionOf={(note) => monthPosition(note.day, months)} />
      </div>
      <NotesList deleting={busy} notes={notes} onDelete={query.data ? remove : null} />
      <UpcomingUpdates notes={query.data || googleNotes(GOOGLE_UPDATES)} />
      {query.isSuccess && <AddNoteForm busy={busy === "add"} error={error} onAdd={add} />}
    </div>
  );
}
