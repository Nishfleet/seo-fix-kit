import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import StatusMessage from "../../StatusMessage.jsx";
import { Badge } from "../../components/AppStates.jsx";
import { queryKeys } from "../../lib/queries.js";
import { updateAiVisibilitySite } from "../../lib/requests.js";
import { PROVIDER_LABELS } from "../../../shared/ai-visibility.js";
import { rangeText } from "../../../shared/rate-range.js";
import { focusIfLost } from "../../lib/focus-revealed.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { busyControl } from "../../lib/busy-control.js";

const MODE_LABELS = {
  auto: "Automatic: on when the site looks like a developer tool",
  on: "On",
  off: "Off"
};

const likely = (range) => (range ? ` (likely ${rangeText(range)})` : "");

function Rate({ label, rate, range }) {
  return (
    <div>
      <strong>{rate}%</strong>
      <span>{label}</span>
      {range && <span>{`Likely ${rangeText(range)}`}</span>}
    </div>
  );
}

function Readiness({ readiness }) {
  if (!readiness?.items?.length) return null;
  return (
    <>
      <h4>
        What helps agents pick you: {readiness.passed} of {readiness.total}
      </h4>
      <ul className="aiv-checklist">
        {readiness.items.map((item) => (
          <li key={item.key}>
            <Badge tone={item.passed ? "good" : "warn"}>{item.passed ? "Done" : "To do"}</Badge> {item.label}.{" "}
            <span className="quiet-note">{item.detail}</span>
            {!item.passed && <p className="quiet-note">{item.fix}</p>}
          </li>
        ))}
      </ul>
    </>
  );
}

/** @param {{ site: any, summary: any }} props the tracked site and its latest coding agent summary */
export function CodingAgentPanel({ site, summary }) {
  const queryClient = useQueryClient();
  const settings = site.codingAgent || {};
  const mode = settings.mode || "auto";
  const active = mode === "on" || (mode === "auto" && settings.devTool === true);
  const [editing, setEditing] = useState(false);
  const [askedToTrack, setAskedToTrack] = useState(false);
  const [prompts, setPrompts] = useState((settings.prompts || []).join("\n"));
  const save = useMutation({
    mutationFn: (/** @type {{ mode?: string, prompts?: string[] }} */ codingAgent) =>
      updateAiVisibilitySite(site.id, { codingAgent }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.aiVisibility });
      setEditing(false);
    }
  });
  if (!active && !summary && mode === "auto")
    return (
      <p className="quiet-note">
        Coding agents (Claude Code, Cursor, Codex) aren&apos;t tracked for this site because it doesn&apos;t look like a
        developer tool.{" "}
        <BusyButton
          busy={save.isPending}
          className="text-button"
          onClick={() => {
            setAskedToTrack(true);
            save.mutate({ mode: "on" });
          }}
          type="button"
        >
          Track them anyway
        </BusyButton>
        {save.error && (
          <span className="form-message error" role="alert">
            {" "}
            {save.error.message}
          </span>
        )}
      </p>
    );
  const brand = summary?.brand;
  const failureFor = (key) =>
    save.error && key in save.variables ? <StatusMessage tone="error">{save.error.message}</StatusMessage> : null;
  return (
    <div className="aiv-local" aria-label="Coding agents">
      <h3 ref={askedToTrack ? focusIfLost : undefined} tabIndex={-1}>
        Coding agents
      </h3>
      <p className="quiet-note">
        When a developer asks Claude Code, Cursor or Codex to build something, which tool does it install? We ask the
        engines as a coding agent and count how often they pick, install or just name you.
      </p>
      {brand ? (
        <>
          <div className="aiv-metrics">
            <Rate label="Picked" range={brand.pickRange} rate={brand.pickRate} />
            <Rate label="Installed" range={brand.installRange} rate={brand.installRate} />
            <Rate label="Named" range={brand.nameRange} rate={brand.nameRate} />
          </div>
          <p className="quiet-note">
            Out of {summary.answers} coding agent {summary.answers === 1 ? "answer" : "answers"} in the last check.
          </p>
          {summary.rivals.length > 0 && (
            <table className="app-table">
              <caption>You and your rivals</caption>
              <thead>
                <tr>
                  <th scope="col">Brand</th>
                  <th scope="col">Picked</th>
                  <th scope="col">Installed</th>
                  <th scope="col">Named</th>
                </tr>
              </thead>
              <tbody>
                {[brand, ...summary.rivals].map((row, index) => (
                  <tr key={row.name}>
                    <th scope="row">
                      {row.name}
                      {index === 0 ? " (you)" : ""}
                    </th>
                    <td>
                      {row.pickRate}%{likely(row.pickRange)}
                    </td>
                    <td>
                      {row.installRate}%{likely(row.installRange)}
                    </td>
                    <td>
                      {row.nameRate}%{likely(row.nameRange)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {Object.keys(summary.byEngine || {}).length > 1 && (
            <p className="quiet-note">
              Picked by engine:{" "}
              {Object.entries(summary.byEngine)
                .map(([key, row]) => `${PROVIDER_LABELS[key] || key} ${row.pickRate}%${likely(row.pickRange)}`)
                .join(" · ")}
            </p>
          )}
          {summary.byPrompt?.length > 0 && (
            <table className="app-table">
              <caption>Each task</caption>
              <thead>
                <tr>
                  <th scope="col">Task</th>
                  <th scope="col">Picked you</th>
                  <th scope="col">Agents&apos; top pick</th>
                </tr>
              </thead>
              <tbody>
                {summary.byPrompt.map((row) => (
                  <tr key={row.prompt}>
                    <th scope="row">{row.prompt}</th>
                    <td>
                      {row.picked} of {row.answers}
                    </td>
                    <td>
                      {row.topPick ? `${row.topPick.name} (${row.topPick.answers})` : "None of the tracked brands"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {summary.topPackages?.length > 0 && (
            <p className="quiet-note">
              Packages agents installed most:{" "}
              {summary.topPackages.map((pkg) => `${pkg.name} (${pkg.answers})`).join(", ")}
            </p>
          )}
        </>
      ) : (
        <p className="quiet-note">{mode === "off" ? "Switched off." : "The next full check asks coding agents too."}</p>
      )}
      <Readiness readiness={summary?.readiness || settings.readiness} />
      <div className="site-row-actions">
        <label htmlFor={`aiv-coding-mode-${site.id}`}>Track coding agents</label>
        <select
          id={`aiv-coding-mode-${site.id}`}
          onChange={(event) => save.mutate({ mode: event.target.value })}
          value={mode}
          {...busyControl(save.isPending)}
        >
          {Object.entries(MODE_LABELS).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
        <button className="text-button" onClick={() => setEditing((value) => !value)} type="button">
          {editing ? "Close" : "Edit tasks"}
        </button>
      </div>
      {failureFor("mode")}
      {editing && (
        <form
          className="aiv-form"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate({
              prompts: prompts
                .split("\n")
                .map((line) => line.trim())
                .filter(Boolean)
            });
          }}
        >
          <label htmlFor={`aiv-coding-prompts-${site.id}`}>
            Tasks to give coding agents (one per line, up to 5). Leave empty and we write them from your site.
          </label>
          <textarea
            id={`aiv-coding-prompts-${site.id}`}
            onChange={(event) => setPrompts(event.target.value)}
            rows={5}
            value={prompts}
            {...busyControl(save.isPending)}
          />
          <BusyButton className="app-button-secondary" disabled={save.isPending} type="submit">
            Save tasks
          </BusyButton>
          {failureFor("prompts")}
        </form>
      )}
    </div>
  );
}
