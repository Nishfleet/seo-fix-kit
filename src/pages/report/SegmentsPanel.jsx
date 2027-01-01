import "./segments.css";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  SEGMENT_LIMIT,
  autoSegments,
  cleanSegments,
  inSectionOrder,
  summarizeSegments
} from "../../../shared/page-segments.js";
import { apiRequest } from "../../api.js";
import { formatCount } from "../../lib/format.js";
import { TableExportMenu } from "./TableExportMenu.jsx";
import { scoreClass } from "../../lib/score-tone.js";
import { useNewLook } from "../../lib/new-look.js";
import { busyControl } from "../../lib/busy-control.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { focusRevealed, handOnFocus } from "../../lib/focus-revealed.js";
import { isFieldError, useFieldErrors } from "../../lib/use-field-errors.jsx";

const fieldId = (field, row) => `segment-${field}-${row}`;

const segmentsPath = (host) => `/api/sites/${encodeURIComponent(host)}/segments`;

async function loadSegments(host) {
  const { ok, payload } = await apiRequest(segmentsPath(host));
  return ok ? payload : null;
}

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

function signed(value, unit = "") {
  if (!value) return "no change";
  return `${value > 0 ? "+" : "−"}${formatCount(Math.abs(value))}${unit}`;
}

function SegmentRow({ row }) {
  const scoreTone = row.change ? (row.change.score > 0 ? "is-live" : row.change.score < 0 ? "is-lost" : "") : "";
  const issueTone = row.change ? (row.change.issues < 0 ? "is-live" : row.change.issues > 0 ? "is-lost" : "") : "";
  return (
    <tr>
      <th scope="row">
        <span className="segment-name">{row.name}</span>
        {row.pattern && row.pattern !== row.name && (
          <small className="segment-pattern" translate="no">
            {row.pattern}
          </small>
        )}
      </th>
      <td>{formatCount(row.pages)}</td>
      <td>
        <span className={scoreClass(row.score)}>{row.score ?? "–"}</span>
        {row.change && <span className={`quiet-note ${scoreTone}`}> ({signed(row.change.score)})</span>}
      </td>
      <td>{formatCount(row.critical)}</td>
      <td>{formatCount(row.warnings)}</td>
      <td>{formatCount(row.notices)}</td>
      <td className={issueTone}>{row.change ? signed(row.change.issues) : "–"}</td>
      <td className="segment-worst" translate="no">
        {row.worst.join(", ") || "–"}
      </td>
    </tr>
  );
}

function SegmentEditor({ initial, onSave, onCancel, busy, error }) {
  const [rows, setRows] = useState(initial.length ? initial : [{ name: "", pattern: "" }]);
  const update = (index, field, value) =>
    setRows(rows.map((row, position) => (position === index ? { ...row, [field]: value } : row)));
  const checks = useFieldErrors();
  const submit = async (event) => {
    event.preventDefault();
    const filled = rows.map((row, at) => ({ ...row, at })).filter((row) => row.name.trim() || row.pattern.trim());
    const refused = await onSave(filled.map(({ name, pattern }) => ({ name, pattern })));
    if (refused) checks.setError(fieldId(refused.field, filled[refused.row].at), refused.message);
  };
  const held = busyControl(busy);
  return (
    <form {...checks.formProps} ref={handOnFocus} className="segment-editor" onSubmit={checks.guard(submit)}>
      <p className="quiet-note">
        A page goes in the first segment whose pattern its path starts with. Use * for any text, like /shop/*/sale.
      </p>
      {rows.map((row, index) => (
        <div ref={handOnFocus} className="segment-editor-row" key={index}>
          <div className="segment-field">
            <label>
              Name
              <input
                {...checks.fieldProps(fieldId("name", index))}
                maxLength={40}
                onChange={(event) => update(index, "name", event.target.value)}
                placeholder="Blog"
                ref={index === 0 ? focusRevealed : undefined}
                value={row.name}
                {...held}
              />
            </label>
            {checks.errorFor(fieldId("name", index))}
          </div>
          <div className="segment-field">
            <label>
              Pattern
              <input
                {...checks.fieldProps(fieldId("pattern", index))}
                maxLength={200}
                onChange={(event) => update(index, "pattern", event.target.value)}
                placeholder="/blog/"
                translate="no"
                value={row.pattern}
                {...held}
              />
            </label>
            {checks.errorFor(fieldId("pattern", index))}
          </div>
          <BusyButton
            aria-label={`Remove ${row.name || "this segment"}`}
            className="app-button-secondary"
            disabled={busy}
            onClick={() => {
              checks.clear();
              setRows(rows.filter((_, position) => position !== index));
            }}
            type="button"
          >
            Remove
          </BusyButton>
        </div>
      ))}
      <div className="segment-editor-actions">
        {rows.length < SEGMENT_LIMIT && (
          <BusyButton
            className="app-button-secondary"
            disabled={busy}
            onClick={() => setRows([...rows, { name: "", pattern: "" }])}
            type="button"
          >
            Add segment
          </BusyButton>
        )}
        <BusyButton className="app-button" disabled={busy} type="submit">
          {busy ? "Saving…" : "Save segments"}
        </BusyButton>
        <button className="app-button-secondary" onClick={onCancel} type="button">
          Cancel
        </button>
      </div>
      {error && (
        <p className="segment-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

export default function SegmentsPanel({ report, pages }) {
  const host = hostOf(report.url);
  const client = useQueryClient();
  const key = ["site-segments", host];
  const query = useQuery({ queryKey: key, queryFn: () => loadSegments(host), enabled: Boolean(host), retry: false });
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [closed, setClosed] = useState(false);
  const newLook = useNewLook();
  const saved = query.data?.custom ? query.data.segments : null;
  const segments = saved || autoSegments(pages);
  const summary = summarizeSegments(pages, segments, report.segmentBaseline || report.segment_baseline || null);
  const rows = saved ? summary : inSectionOrder(summary);
  const canEdit = Boolean(query.data);
  if (!rows.length || (rows.length === 1 && !saved && !canEdit)) return null;

  async function save(next) {
    setBusy(true);
    setError("");
    const { ok, status, payload } = await apiRequest(segmentsPath(host), {
      method: "PUT",
      body: { segments: next }
    });
    setBusy(false);
    if (!ok) {
      const { row, field } = cleanSegments(next);
      if (isFieldError({ status }) && field) return { row, field, message: payload?.error };
      setError(payload?.error || "Couldn’t save the segments. Try again.");
      return;
    }
    client.setQueryData(key, payload);
    close();
  }

  function close() {
    setError("");
    setClosed(true);
    setEditing(false);
  }

  const takeBack = closed ? focusRevealed : undefined;

  if ((rows.length < 2 || newLook) && !saved && !editing) {
    return canEdit ? (
      <p ref={handOnFocus} className="segments-start">
        <button className="text-button" onClick={() => setEditing(true)} ref={takeBack} type="button">
          {newLook ? "Group pages into your own segments →" : "Group pages into your own segments"}
        </button>
      </p>
    ) : null;
  }

  const compared = rows.some((row) => row.change);
  return (
    <section className="keyword-rank-panel" aria-labelledby="segments-title">
      <div className="section-heading">
        <h2 id="segments-title">How each part of the site is doing</h2>
        <p>
          {saved ? "Your segments" : "Grouped by top folder"}. Score and issue counts come from the pages crawled in
          this report{compared ? ", compared with the previous report of this site" : ""}.
        </p>
      </div>
      {editing ? (
        <SegmentEditor busy={busy} error={error} initial={saved || segments} onCancel={close} onSave={save} />
      ) : (
        <>
          <TableExportMenu
            filename="page-segments"
            label="page segments"
            rows={[
              [
                "Segment",
                "Pattern",
                "Pages",
                "Score",
                "Score change",
                "Critical",
                "Warnings",
                "Notices",
                "Problems change",
                "Lowest-scoring pages"
              ],
              ...rows.map((row) => [
                row.name,
                row.pattern,
                row.pages,
                row.score,
                row.change?.score,
                row.critical,
                row.warnings,
                row.notices,
                row.change?.issues,
                row.worst.join(" ")
              ])
            ]}
          />
          <div className="search-performance-scroll">
            <table className="search-performance-table">
              <caption className="visually-hidden">Score and problems by page segment</caption>
              <thead>
                <tr>
                  <th scope="col">Segment</th>
                  <th scope="col">Pages</th>
                  <th scope="col">Score</th>
                  <th scope="col">Critical</th>
                  <th scope="col">Warnings</th>
                  <th scope="col">Notices</th>
                  <th scope="col">Problems change</th>
                  <th scope="col">Lowest-scoring pages</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <SegmentRow key={row.name} row={row} />
                ))}
              </tbody>
            </table>
          </div>
          {canEdit && (
            <div className="segment-editor-actions">
              <button className="app-button-secondary" onClick={() => setEditing(true)} ref={takeBack} type="button">
                {saved ? "Edit segments" : "Define your own segments"}
              </button>
              {saved && (
                <BusyButton className="app-button-secondary" disabled={busy} onClick={() => save([])} type="button">
                  Use top folders instead
                </BusyButton>
              )}
            </div>
          )}
          {error && (
            <p className="segment-error" role="alert">
              {error}
            </p>
          )}
        </>
      )}
    </section>
  );
}
