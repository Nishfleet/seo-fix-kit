import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { queryKeys } from "../../lib/queries.js";
import { cmsFixAction, loadCmsFixes } from "../../lib/requests.js";
import { formatCount } from "../../lib/format.js";
import StatusMessage from "../../StatusMessage.jsx";
import { TableExport } from "../../components/TableExport.jsx";
import { powerLinksQuery } from "./report-view-queries.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { useFocusWhenGone } from "../../lib/use-focus-when-gone.js";
import { focusIfLost } from "../../lib/focus-revealed.js";
import { forCount } from "../../../shared/for-count.js";

const SPOT_LABELS = {
  mention: "Links the words where the page already says them",
  related: "Adds a sentence after this paragraph",
  end: "Adds a sentence at the end of the page"
};

const bracketed = (value) => /\[[^[\]]+\]/.test(value);

function Suggestion({ item, checked, sentence, onToggle, onSentence }) {
  return (
    <li className={`power-link${checked ? " is-selected" : ""}`}>
      <label className="power-link-check">
        <input checked={checked} onChange={onToggle} type="checkbox" />
        <span className="visually-hidden">Add a link from</span>
        <span className="power-link-route">
          <span className="power-link-path">{item.sourcePath}</span>
          <span aria-hidden="true" className="power-link-arrow">
            →
          </span>
          <span className="visually-hidden"> to </span>
          <span className="power-link-path">{item.targetPath}</span>
        </span>
      </label>
      <p className="power-link-meta">
        &ldquo;{item.anchor}&rdquo; · position {item.position} · {formatCount(item.impressions)}{" "}
        {forCount(item.impressions, "impression", "impressions")} · {formatCount(item.sourceInlinks)}{" "}
        {forCount(item.sourceInlinks, "link", "links")} in
        {item.sourceBacklinks
          ? forCount(item.sourceBacklinks, ", 1 backlink", `, ${formatCount(item.sourceBacklinks)} backlinks`)
          : ""}
      </p>
      <p className="power-link-spot-label">{SPOT_LABELS[item.spot.kind]}</p>
      {item.spot.text && <blockquote className="power-link-spot">{item.spot.text}</blockquote>}
      {item.spot.kind !== "mention" && (
        <label className="power-link-sentence">
          <span>Sentence</span>
          <input
            aria-invalid={!bracketed(sentence)}
            aria-label={`Sentence linking to ${item.targetPath}`}
            maxLength={300}
            onChange={(event) => onSentence(event.target.value)}
            type="text"
            value={sentence}
          />
        </label>
      )}
    </li>
  );
}

function AppliedLinks({ fresh, reportId, application, onUndone }) {
  const [state, setState] = useState(application.status);
  const [error, setError] = useState("");
  const undo = useMutation({
    mutationFn: () => cmsFixAction(reportId, `${application.id}/rollback`),
    onSuccess: () => {
      setState("rolled_back");
      onUndone();
    },
    onError: (caught) => setError(caught.message)
  });
  return (
    <div
      aria-live="polite"
      className="power-link-done"
      ref={fresh || state === "rolled_back" ? focusIfLost : undefined}
      tabIndex={-1}
    >
      <StatusMessage tone="success">
        {state === "rolled_back"
          ? "Undone. The links were taken out again."
          : `${application.changes.length} link${application.changes.length === 1 ? "" : "s"} added. Undo is also in One-click fixes.`}
      </StatusMessage>
      {error && <StatusMessage tone="error">{error}</StatusMessage>}
      {state !== "rolled_back" && (
        <BusyButton
          className="app-button-secondary"
          disabled={undo.isPending}
          onClick={() => undo.mutate()}
          type="button"
        >
          {undo.isPending ? "Undoing…" : "Undo"}
        </BusyButton>
      )}
    </div>
  );
}

export default function PowerLinksPanel({ reportId }) {
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState(/** @type {Set<string> | null} */ (null));
  const [sentences, setSentences] = useState(/** @type {Record<string, string>} */ ({}));
  const [preview, setPreview] = useState(null);
  const previewButton = useFocusWhenGone(Boolean(preview));
  const [applied, setApplied] = useState(null);
  const [error, setError] = useState("");
  const links = useQuery({ ...powerLinksQuery(reportId), enabled: Boolean(reportId) });
  const cms = useQuery({
    queryKey: queryKeys.cmsFixes(reportId),
    queryFn: () => loadCmsFixes(reportId),
    enabled: Boolean(reportId && links.data?.suggestions?.length)
  });
  const suggestions = links.data?.suggestions || [];
  const chosen = selected ?? new Set(suggestions.map((item) => item.id));
  const connection = cms.data?.connections?.[0];
  const sentenceOf = (item) => sentences[item.id] ?? item.op.value;
  const ops = suggestions
    .filter((item) => chosen.has(item.id))
    .map((item) => ({ ...item.op, value: sentenceOf(item) }));
  const invalid = ops.some((op) => !bracketed(op.value));

  const loadPreview = useMutation({
    mutationFn: () => cmsFixAction(reportId, "preview", { connectionId: connection.id, ops }),
    onSuccess: (result) => {
      setError("");
      setPreview(result);
    },
    onError: (caught) => setError(caught.message)
  });
  const apply = useMutation({
    mutationFn: () => {
      const rows = preview.rows.filter((row) => row.changed);
      return cmsFixAction(reportId, "apply", {
        connectionId: connection.id,
        ops: rows.map((row) => ({ pageUrl: row.pageUrl, key: row.key, value: row.after, issueIds: row.issueIds })),
        expectedBefore: rows.map((row) => ({ pageUrl: row.pageUrl, key: row.key, before: row.before }))
      });
    },
    onSuccess: (result) => {
      setError("");
      setPreview(null);
      if (result.application) setApplied(result.application);
      else setError(result.message || "Those links are already on the pages.");
      queryClient.invalidateQueries({ queryKey: queryKeys.cmsFixes(reportId) });
    },
    onError: (caught) => setError(caught.message)
  });

  if (links.isPending || links.isError || !links.data?.ok) return null;
  const data = links.data;
  if (!suggestions.length && (!data.reason || data.reason === "no_search_data")) return null;

  const toggle = (id) => {
    setPreview(null);
    setSelected(() => {
      const next = new Set(chosen);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const changedRows = preview?.rows.filter((row) => row.changed) || [];

  return (
    <section className="power-links-panel" aria-labelledby="power-links-heading">
      <div className="section-heading">
        <p className="beta-eyebrow">Internal links</p>
        <h2 id="power-links-heading">Lift pages that are almost on page one</h2>
        <p>
          Your most-linked pages pass the most authority. These links point them at pages ranking{" "}
          {data.limits.minPosition} to {data.limits.maxPosition} in Google, with each page&apos;s top search as the link
          text.
        </p>
      </div>
      {!suggestions.length ? (
        <p className="quiet-note">{data.message}</p>
      ) : (
        <>
          <ul className="power-link-list">
            {suggestions.map((item) => (
              <Suggestion
                key={item.id}
                checked={chosen.has(item.id)}
                item={item}
                onSentence={(value) => {
                  setPreview(null);
                  setSentences((current) => ({ ...current, [item.id]: value }));
                }}
                onToggle={() => toggle(item.id)}
                sentence={sentenceOf(item)}
              />
            ))}
          </ul>
          {invalid && (
            <StatusMessage tone="error">Keep the link words in [square brackets] in each sentence.</StatusMessage>
          )}
          <TableExport
            filename="power-page-links"
            label="Internal link suggestions"
            rows={[
              ["Link from", "Link to", "Link text", "Position", "Impressions", "Where", "Sentence"],
              ...suggestions.map((item) => [
                item.source,
                item.target,
                item.anchor,
                item.position,
                item.impressions,
                item.spot.text || SPOT_LABELS[item.spot.kind],
                item.spot.kind === "mention" ? "" : sentenceOf(item)
              ])
            ]}
          />
          {error && <StatusMessage tone="error">{error}</StatusMessage>}
          {applied ? (
            <AppliedLinks
              fresh={apply.isSuccess}
              application={applied}
              onUndone={() => queryClient.invalidateQueries({ queryKey: queryKeys.cmsFixes(reportId) })}
              reportId={reportId}
            />
          ) : !connection ? (
            <p className="quiet-note">Connect your CMS under One-click fixes to add these links for you.</p>
          ) : preview ? (
            <div className="power-link-preview" ref={focusIfLost} tabIndex={-1}>
              {changedRows.length ? (
                <p className="quiet-note">
                  {changedRows.length} page{changedRows.length === 1 ? "" : "s"} will change. Nothing is written until
                  you apply.
                </p>
              ) : (
                <p className="quiet-note">These links are already on the pages.</p>
              )}
              {preview.unsupported?.length > 0 && (
                <p className="quiet-note">
                  {preview.unsupported.length} can&apos;t be added through this CMS: {preview.unsupported[0].reason}
                </p>
              )}
              <div className="power-link-actions">
                <BusyButton
                  className="app-button"
                  disabled={!changedRows.length || apply.isPending}
                  onClick={() => apply.mutate()}
                  type="button"
                >
                  {apply.isPending ? "Adding…" : `Add ${changedRows.length} link${changedRows.length === 1 ? "" : "s"}`}
                </BusyButton>
                <button className="app-button-secondary" onClick={() => setPreview(null)} type="button">
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div className="power-link-actions">
              <BusyButton
                className="app-button"
                disabled={!ops.length || invalid || loadPreview.isPending}
                onClick={() => loadPreview.mutate()}
                ref={previewButton}
                type="button"
              >
                {loadPreview.isPending
                  ? "Checking your CMS…"
                  : `Preview ${ops.length} link${ops.length === 1 ? "" : "s"}`}
              </BusyButton>
            </div>
          )}
        </>
      )}
    </section>
  );
}
