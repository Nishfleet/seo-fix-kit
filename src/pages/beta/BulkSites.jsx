import "./bulk-sites.css";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import StatusMessage from "../../StatusMessage.jsx";
import { useFieldErrors } from "../../lib/use-field-errors.jsx";
import { Badge } from "../../components/AppStates.jsx";
import { queryKeys } from "../../lib/queries.js";
import { postSiteClaimBulk } from "../../lib/requests.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { forCount } from "../../../shared/for-count.js";

const RESULT_LABELS = {
  added: ["Added", "good"],
  existing: ["Already added", "neutral"],
  duplicate: ["Listed twice", "neutral"],
  invalid: ["Not added", "bad"],
  over_limit: ["Over your limit", "warn"]
};

function summaryText(summary = {}, limit = {}) {
  const parts = [`${summary.added || 0} added`];
  if (summary.existing) parts.push(`${summary.existing} already added`);
  if (summary.invalid) parts.push(`${summary.invalid} not valid`);
  if (summary.overLimit)
    parts.push(
      forCount(
        limit.sites,
        `${summary.overLimit} over your plan’s limit of 1 site`,
        `${summary.overLimit} over your plan’s limit of ${limit.sites} sites`
      )
    );
  const next = summary.added ? " Verify each new site with the steps under Your sites." : "";
  return `${parts.join(", ")}.${next}`;
}

function summaryTone(summary = {}) {
  if (!summary.invalid && !summary.overLimit) return summary.added ? "success" : "";
  return summary.added ? "" : "error";
}

export function BulkSites() {
  const checks = useFieldErrors();
  const queryClient = useQueryClient();
  const [list, setList] = useState("");
  const [fileError, setFileError] = useState("");
  const addAll = useMutation({
    mutationFn: postSiteClaimBulk,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.account })
  });
  const results = addAll.data?.results || [];

  async function onFile(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > 20_000) {
      setFileError("That file is too big. Use a CSV or text file with one domain per line.");
      return;
    }
    setFileError("");
    setList(await file.text());
  }

  return (
    <form
      {...checks.formProps}
      className="site-claim-form bulk-sites-form"
      onSubmit={checks.guard(
        (event) => {
          event.preventDefault();
          addAll.mutate(list);
        },
        () => {
          setFileError("");
          addAll.reset();
        }
      )}
    >
      <label htmlFor="bulk-site-list">Domains, one per line</label>
      <textarea
        {...checks.fieldProps("bulk-site-list", "Domains")}
        autoCapitalize="none"
        onChange={(event) => setList(event.target.value)}
        placeholder={"example.com\nclient-two.com\nhttps://shop.example.org"}
        required
        rows={6}
        spellCheck={false}
        value={list}
      />
      {checks.errorFor("bulk-site-list")}
      <div className="bulk-sites-actions">
        <BusyButton className="app-button" disabled={addAll.isPending} type="submit">
          {addAll.isPending ? "Adding…" : "Add all"}
        </BusyButton>
        <input
          accept=".csv,.txt,text/csv,text/plain"
          className="visually-hidden"
          id="bulk-site-file"
          onChange={onFile}
          type="file"
        />
        <label className="app-button-secondary" htmlFor="bulk-site-file">
          Upload a CSV or text file
        </label>
      </div>
      {fileError && <StatusMessage tone="error">{fileError}</StatusMessage>}
      {addAll.isError && <StatusMessage tone="error">{addAll.error.message}</StatusMessage>}
      {addAll.isSuccess && (
        <div aria-live="polite">
          <StatusMessage tone={summaryTone(addAll.data.summary)}>
            {summaryText(addAll.data.summary, addAll.data.limit)}
          </StatusMessage>
          <ul className="bulk-sites-results" aria-label="Results">
            {results.map((result, index) => {
              const [label, tone] = RESULT_LABELS[result.status] || RESULT_LABELS.invalid;
              return (
                <li key={`${index}-${result.input}`}>
                  <span>{result.host || result.input}</span>
                  <Badge tone={tone}>{label}</Badge>
                  {result.reason && <small>{result.reason}</small>}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </form>
  );
}
