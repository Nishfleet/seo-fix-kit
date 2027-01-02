import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  AI_FIX_LIMITS,
  aiFixesBlockState,
  aiFixNeedSentences,
  descriptionPixels,
  titlePixels
} from "../../../shared/ai-page-fixes.js";
import { EmptyState } from "../../components/AppStates.jsx";
import { CopyButton } from "../../components/CopyButton.jsx";
import { lazyWithPreload } from "../../lib/lazy-with-preload.js";
import { queryKeys } from "../../lib/queries.js";
import { aiFixAction } from "../../lib/requests.js";
import { useFieldErrors } from "../../lib/use-field-errors.jsx";
import { aiFixesQuery } from "./report-view-queries.js";
import "./AiFixesPanel.css";
import { sentences } from "../../lib/sentences.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { forCount } from "../../../shared/for-count.js";
import { useViewFilter } from "../../lib/use-view-filter.js";

const Golden = lazyWithPreload(() => import("./GoldenPages.jsx"));
const GoldenPages = Golden.Component;

/** @param {import("@tanstack/react-query").QueryClient} queryClient @param {{ reportId: string }} props
 * @returns {Promise<void>} settles once the panel has its drafts and, where AI writing is on, its golden pages */
export async function warm(queryClient, { reportId }) {
  const data = await queryClient.ensureQueryData(aiFixesQuery(reportId));
  if (data?.unlocked && data.configured) {
    const golden = await Golden.preload();
    await golden.warm(queryClient, { reportId });
  }
}

const KINDS = [
  { key: "title", label: "Titles" },
  { key: "description", label: "Descriptions" },
  { key: "alt", label: "Alt text" },
  { key: "schema", label: "Schema" },
  { key: "opening", label: "Openings" }
];
const STATUS = { draft: "Draft", approved: "Approved", rejected: "Skipped" };

function pathOf(url) {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
}

function Meter({ kind, value }) {
  if (kind !== "title" && kind !== "description") return null;
  const pixels = kind === "title" ? titlePixels(value) : descriptionPixels(value);
  const limit = kind === "title" ? AI_FIX_LIMITS.titlePx : AI_FIX_LIMITS.descriptionPx;
  return (
    <span className={`ai-fix-meter${pixels > limit ? " is-over" : ""}`}>
      {value.length} {forCount(value.length, "character", "characters")}, {pixels} of {limit}px
    </span>
  );
}

function Draft({ draft, onReview, busy, failure }) {
  const [value, setValue] = useState(draft.value);
  const edited = value.trim() !== draft.value;
  const label = draft.kind === "alt" ? pathOf(draft.target) : pathOf(draft.pageUrl);
  const schemaText = draft.kind === "schema" ? JSON.stringify(JSON.parse(draft.value), null, 2) : "";
  return (
    <li className={`ai-fix-draft is-${draft.status}`}>
      <div className="ai-fix-draft-head">
        <strong>{label}</strong>
        <span className="ai-fix-status">{STATUS[draft.status]}</span>
      </div>
      {draft.kind === "alt" && <img alt="" className="ai-fix-thumb" loading="lazy" src={draft.target} />}
      {draft.before && draft.kind !== "opening" && <p className="ai-fix-before">Now: {draft.before}</p>}
      {draft.kind === "alt" && draft.value === "" ? (
        <p>Decorative image: alt text left empty so screen readers skip it.</p>
      ) : draft.kind === "schema" ? (
        <pre className="ai-fix-schema">{schemaText}</pre>
      ) : (
        <>
          <label className="visually-hidden" htmlFor={`ai-fix-${draft.id}`}>
            Suggested text
          </label>
          <textarea
            id={`ai-fix-${draft.id}`}
            onChange={(event) => setValue(event.target.value)}
            rows={draft.kind === "opening" ? 4 : 2}
            value={value}
          />
          <Meter kind={draft.kind} value={value} />
        </>
      )}
      <div className="ai-fix-actions">
        <BusyButton
          className="app-button"
          disabled={busy || (draft.status === "approved" && !edited)}
          onClick={() => onReview([draft.id], "approved", edited ? value : undefined)}
          type="button"
        >
          {edited ? "Save and approve" : "Approve"}
        </BusyButton>
        {draft.status !== "rejected" && (
          <BusyButton
            className="app-button-secondary"
            disabled={busy}
            onClick={() => onReview([draft.id], "rejected")}
            type="button"
          >
            Skip
          </BusyButton>
        )}
        {draft.kind === "opening" && draft.status === "approved" && (
          <CopyButton className="app-button-secondary" value={draft.value} />
        )}
      </div>
      {failure}
    </li>
  );
}

function SchemaFromUrl({ pages, busy, onStart }) {
  const [pageUrl, setPageUrl] = useState(pages[0] || "");
  const [sourceUrl, setSourceUrl] = useState("");
  const checks = useFieldErrors();
  return (
    <details className="ai-schema-from-url">
      <summary>Start structured data from another page</summary>
      <p className="cms-note">
        Point at a page whose rich result you like. We copy its JSON-LD or microdata, swap in this page’s own facts,
        check it against Google’s rich result rules, and add it as a structured data fix for you to review. $0.08 from
        your monthly AI allowance.
      </p>
      <form
        {...checks.formProps}
        onSubmit={checks.guard((event) => {
          event.preventDefault();
          onStart({ pageUrl, sourceUrl });
        })}
      >
        <label>
          Your page
          <select onChange={(event) => setPageUrl(event.target.value)} value={pageUrl}>
            {pages.map((url) => (
              <option key={url} value={url}>
                {pathOf(url)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Page to start from
          <input
            {...checks.fieldProps("schema-source-url", "Page to start from")}
            onChange={(event) => setSourceUrl(event.target.value)}
            placeholder="https://example.com/product/best-seller"
            required
            type="url"
            value={sourceUrl}
          />
        </label>
        {checks.errorFor("schema-source-url")}
        <BusyButton className="app-button-secondary" disabled={busy || !pageUrl} type="submit">
          {busy ? "Adapting…" : "Adapt it for my page"}
        </BusyButton>
      </form>
    </details>
  );
}

export default function AiFixesPanel({ reportId }) {
  const queryClient = useQueryClient();
  const [kind, setKind] = useViewFilter(
    "fix-kind",
    "title",
    KINDS.map((item) => item.key)
  );
  const [message, setMessage] = useState(null);
  const aiFixes = aiFixesQuery(reportId);
  const key = aiFixes.queryKey;
  const { data } = useQuery({ ...aiFixes, enabled: Boolean(reportId) });
  const saved = (result) => {
    queryClient.setQueryData(key, (/** @type {Record<string, unknown>} */ old) => ({
      ...(old || {}),
      drafts: result.drafts
    }));
    queryClient.invalidateQueries({ queryKey: queryKeys.cmsFixes(reportId), exact: true });
  };
  const generate = useMutation({
    mutationFn: (/** @type {Record<string, unknown> | void} */ body) => aiFixAction(reportId, "generate", body || {}),
    onSuccess: (result) => {
      saved(result);
      if (result.baselines)
        queryClient.invalidateQueries({ queryKey: [...queryKeys.cmsFixes(reportId), "golden"], exact: true });
      setMessage({
        tone: "good",
        text: result.stoppedForAllowance ? (
          <>
            Wrote {result.written} {forCount(result.written, "fix", "fixes")}, then stopped: this month's AI allowance
            is used up.
          </>
        ) : result.baselines ? (
          <>
            Wrote {result.written} {forCount(result.written, "fix", "fixes")} from each page’s top searches and saved a
            28-day click baseline for {result.baselines} {result.baselines === 1 ? "page" : "pages"}. Review{" "}
            {forCount(result.written, "it", "them")} below.
          </>
        ) : (
          <>
            Wrote {result.written} {forCount(result.written, "fix", "fixes")}. Review{" "}
            {forCount(result.written, "it", "them")} below.
          </>
        )
      });
    },
    onError: (caught) => setMessage({ tone: "error", text: caught.message })
  });
  const review = useMutation({
    mutationFn: (/** @type {{ ids: string[], status: string, value?: string }} */ body) =>
      aiFixAction(reportId, "review", body),
    onSuccess: saved
  });
  const fromUrl = useMutation({
    mutationFn: (/** @type {{ pageUrl: string, sourceUrl: string }} */ body) =>
      aiFixAction(reportId, "schema-from-url", body),
    onSuccess: (result) => {
      saved(result);
      setKind("schema");
      const notes = [
        result.problems?.length ? `Still missing for rich results: ${result.problems.join("; ")}.` : "",
        result.leftOut?.length ? `Left out because your page doesn’t say it: ${result.leftOut.join(", ")}.` : ""
      ];
      setMessage({
        tone: "good",
        text: sentences([`Added ${(result.types || []).join(", ") || "structured data"} for review below.`, ...notes])
      });
    },
    onError: (caught) => setMessage({ tone: "error", text: caught.message })
  });
  if (!data?.unlocked) return null;
  const drafts = data.drafts || [];
  const shown = drafts.filter((draft) => draft.kind === kind);
  const waiting = shown.filter((draft) => draft.status === "draft");
  const state = aiFixesBlockState(data);
  const nothingToWrite = state === "nothing";
  const reviewFailure = (ids) =>
    review.error && review.variables.ids.join() === ids.join() ? (
      <p className="cms-note cms-error" role="alert">
        {review.error.message}
      </p>
    ) : null;
  const onReview = (ids, status, value) => review.mutate({ ids, status, ...(value === undefined ? {} : { value }) });
  return (
    <div className="ai-fixes-panel">
      <div className="section-heading">
        <p className="beta-eyebrow">AI-written fixes</p>
        <h3>Titles, descriptions and alt text, written for you</h3>
        {!nothingToWrite && (
          <p>
            {sentences([
              ...aiFixNeedSentences(data.onBoard),
              "We write each one in your brand’s voice, inside Google’s pixel limits, from what the page actually says.",
              "Nothing changes on your site until you approve it and apply it below."
            ])}
          </p>
        )}
      </div>
      {nothingToWrite && (
        <EmptyState
          icon="check"
          text="No page in this report is flagged for a missing or weak title, description or alt text. Run a new audit after you change pages, and anything new to write shows up here."
          title="Nothing to write"
          tone="good"
        />
      )}
      {state === "nothing" ? null : state === "off" ? (
        <p className="cms-note">AI-written fixes are switching on soon.</p>
      ) : state === "rerun" ? (
        <p className="cms-note">
          This report was saved without the page text the AI writes from. Run a new audit to get AI-written titles,
          descriptions and alt text for these pages.
        </p>
      ) : (
        <BusyButton
          className={drafts.length ? "app-button-secondary" : "app-button"}
          disabled={generate.isPending}
          onClick={() => generate.mutate(undefined)}
          type="button"
        >
          {generate.isPending ? "Writing… this takes a minute" : drafts.length ? "Write again" : "Write fixes with AI"}
        </BusyButton>
      )}
      {data.configured && (
        <GoldenPages
          busy={generate.isPending}
          onWrite={(pageUrls) => {
            setKind("title");
            generate.mutate({ kinds: ["meta"], pageUrls, source: "golden" });
          }}
          reportId={reportId}
        />
      )}
      {data.configured && (data.pages || []).length > 0 && (
        <SchemaFromUrl busy={fromUrl.isPending} onStart={(body) => fromUrl.mutate(body)} pages={data.pages} />
      )}
      {message && (
        <p className={`cms-note ${message.tone === "error" ? "cms-error" : ""}`} role="status">
          {message.text}
        </p>
      )}
      {drafts.length > 0 && (
        <>
          <div className="severity-filter" role="group" aria-label="Kind of fix">
            {KINDS.map((item) => {
              const count = drafts.filter((draft) => draft.kind === item.key).length;
              return (
                <button aria-pressed={kind === item.key} key={item.key} onClick={() => setKind(item.key)} type="button">
                  {item.label} {count}
                </button>
              );
            })}
          </div>
          {kind === "opening" && (
            <p className="cms-note">
              Answer-first openings help AI answers quote you. Approve one, copy it, and paste it as the page’s first
              paragraph.
            </p>
          )}
          {waiting.length > 1 && (
            <BusyButton
              className="app-button-secondary"
              disabled={review.isPending}
              onClick={() =>
                onReview(
                  waiting.map((draft) => draft.id),
                  "approved"
                )
              }
              type="button"
            >
              Approve all {waiting.length}
            </BusyButton>
          )}
          {waiting.length > 1 && reviewFailure(waiting.map((draft) => draft.id))}
          {shown.length ? (
            <ul className="ai-fix-list">
              {shown.map((draft) => (
                <Draft
                  busy={review.isPending}
                  draft={draft}
                  failure={
                    waiting.length === 1 || review.variables?.ids.length === 1 ? reviewFailure([draft.id]) : null
                  }
                  key={`${draft.id}:${draft.value}`}
                  onReview={onReview}
                />
              ))}
            </ul>
          ) : (
            <p className="cms-note">Nothing to change here.</p>
          )}
        </>
      )}
    </div>
  );
}
