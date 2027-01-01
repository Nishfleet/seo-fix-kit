import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { apiErrorMessage, apiRequest } from "../../api.js";
import DataAllowanceMeter from "../../components/DataAllowanceMeter.jsx";
import StatusMessage from "../../StatusMessage.jsx";
import { amazonSearchQuery } from "./report-view-queries.js";
import { busyControl } from "../../lib/busy-control.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { useInPlaceForm } from "../../lib/use-in-place-form.js";
import { forCount } from "../../../shared/for-count.js";

const DAY = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const day = (value) => (value ? DAY.format(new Date(value)) : "");
const lines = (text) =>
  String(text || "")
    .split(/[\n,]+/)
    .map((line) => line.trim())
    .filter(Boolean);

async function call(path, init) {
  const { ok, payload } = await apiRequest(path, init);
  if (!ok || !payload.ok) throw new Error(apiErrorMessage(payload, "That didn’t load. Try again."));
  return payload;
}

function spot(rank) {
  return rank === null || rank === undefined ? "Not in top 100" : `#${rank}`;
}

function changeText(change) {
  if (!change) return "";
  return change > 0 ? `up ${change}` : `down ${-change}`;
}

function KeywordRow({ row }) {
  const latest = row.latest;
  return (
    <tr>
      <th scope="row">{row.keyword}</th>
      <td>
        {latest ? spot(latest.organicRank) : "Not checked"}
        {latest && row.change ? <small> ({changeText(row.change)})</small> : null}
      </td>
      <td>{latest ? (latest.sponsoredRank === null ? "None" : `#${latest.sponsoredRank}`) : ""}</td>
      <td>
        {latest?.rivals?.length
          ? latest.rivals
              .slice(0, 4)
              .map((rival) => `${rival.brand} (${rival.organic + rival.sponsored})`)
              .join(", ")
          : ""}
      </td>
    </tr>
  );
}

function Details({ results }) {
  const checked = results.filter((row) => row.latest);
  if (!checked.length) return null;
  return (
    <details>
      <summary>Your listings and page 1, keyword by keyword</summary>
      {checked.map((row) => (
        <div key={row.keyword}>
          <h4>{row.keyword}</h4>
          {row.latest.ours.length ? (
            <ul>
              {row.latest.ours.map((item) => (
                <li key={`${item.position}-${item.asin}`}>
                  #{item.position} {item.sponsored ? "Sponsored" : "Organic"}: {item.title || item.asin}{" "}
                  <small>
                    (matched by {item.matchedBy === "asin" ? "ASIN" : item.matchedBy}
                    {item.asin ? `, ${item.asin}` : ""})
                  </small>
                </li>
              ))}
            </ul>
          ) : (
            <p className="quiet-note">None of your listings are in the first 100 results.</p>
          )}
          {row.latest.rivals.length > 0 && (
            <p className="quiet-note">
              Brands on page 1:{" "}
              {row.latest.rivals
                .map((rival) => `${rival.brand} ${rival.organic} organic, ${rival.sponsored} sponsored`)
                .join(" · ")}
            </p>
          )}
          {row.latest.checkUrl && (
            <a href={row.latest.checkUrl} rel="noreferrer" target="_blank">
              See this search on Amazon
            </a>
          )}
        </div>
      ))}
    </details>
  );
}

export default function AmazonSearchPanel({ reportId }) {
  const path = `/api/reports/${encodeURIComponent(reportId)}/amazon-search`;
  const queryClient = useQueryClient();
  const query = amazonSearchQuery(reportId);
  const data = useQuery(query).data;
  const [state, setState] = useState({ error: "", busy: "" });
  const [form, setForm] = useState(null);
  const { opener, region, field } = useInPlaceForm(Boolean(form), (open) => {
    if (!open) setForm(null);
  });

  if (!data) return null;

  function edit() {
    setForm({
      keywords: data.keywords.join("\n"),
      asins: data.asins.join("\n"),
      brands: (data.brands.length ? data.brands : data.suggested.brands).join(", "),
      marketplace: data.marketplace,
      weekly: data.weekly
    });
  }

  async function run(kind, init) {
    setState((current) => ({ ...current, busy: kind, error: "" }));
    try {
      const next = await call(kind === "check" ? `${path}/check` : path, init);
      const failed = (next.errors || []).map((row) => row.error);
      queryClient.setQueryData(query.queryKey, next);
      setState({ error: failed.length ? failed[0] : "", busy: "" });
      if (kind === "save") setForm(null);
    } catch (error) {
      setState((current) => ({ ...current, busy: "", error: error.message }));
    }
  }

  const save = () =>
    run("save", {
      method: "PUT",
      body: {
        keywords: lines(form.keywords),
        asins: lines(form.asins),
        brands: lines(form.brands),
        marketplace: form.marketplace,
        weekly: form.weekly
      }
    });

  const held = busyControl(state.busy === "save");
  return (
    <section className="keyword-rank-panel" aria-labelledby="amazon-search-title">
      <div className="section-heading">
        <p className="beta-eyebrow">Amazon search</p>
        <h2 id="amazon-search-title">Where your products show on Amazon</h2>
        <p>
          Your spot in the first 100 Amazon results for each keyword, organic and sponsored, and the brands that share
          page 1 with you.
        </p>
      </div>
      {data.locked ? (
        <StatusMessage>{data.message}</StatusMessage>
      ) : (
        <>
          {!data.available && <StatusMessage>Amazon checks are switching on soon.</StatusMessage>}
          {state.error && <StatusMessage tone="error">{state.error}</StatusMessage>}
          {data.summary.checked > 0 && (
            <p>
              {data.summary.organicTop10} of {data.summary.checked}{" "}
              {forCount(data.summary.checked, "keyword", "keywords")} in the organic top 10.{" "}
              {data.summary.sponsoredOnly > 0 && (
                <>
                  {data.summary.sponsoredOnly} only through {forCount(data.summary.sponsoredOnly, "ad", "ads")}.{" "}
                </>
              )}
              {data.summary.missing > 0 && <>{data.summary.missing} not in the top 100.</>}
            </p>
          )}
          {data.keywords.length > 0 && !form && (
            <div className="search-performance-scroll">
              <table className="search-performance-table">
                <thead>
                  <tr>
                    <th scope="col">Keyword</th>
                    <th scope="col">Organic</th>
                    <th scope="col">Sponsored</th>
                    <th scope="col">Top rival brands</th>
                  </tr>
                </thead>
                <tbody>
                  {data.results.map((row) => (
                    <KeywordRow key={row.keyword} row={row} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {!form && <Details results={data.results} />}
          {form ? (
            <div className="content-score-form" ref={region}>
              <label>
                Amazon keywords, one per line (up to {data.limits.keywords})
                <textarea
                  ref={field}
                  onChange={(event) => setForm({ ...form, keywords: event.target.value })}
                  rows={5}
                  value={form.keywords}
                  {...held}
                />
              </label>
              <label>
                Your brand names on Amazon
                <input
                  onChange={(event) => setForm({ ...form, brands: event.target.value })}
                  value={form.brands}
                  {...held}
                />
              </label>
              <label>
                Your ASINs, one per line (optional)
                <textarea
                  onChange={(event) => setForm({ ...form, asins: event.target.value })}
                  rows={3}
                  value={form.asins}
                  {...held}
                />
              </label>
              <label>
                Marketplace
                <select
                  onChange={(event) => setForm({ ...form, marketplace: event.target.value })}
                  value={form.marketplace}
                  {...held}
                >
                  {data.marketplaces.map((code) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <input
                  checked={form.weekly}
                  onChange={(event) => setForm({ ...form, weekly: event.target.checked })}
                  type="checkbox"
                  {...held}
                />{" "}
                Check every week
              </label>
              <p className="cms-edge-actions">
                <BusyButton
                  className="app-button-secondary"
                  disabled={Boolean(state.busy)}
                  onClick={save}
                  type="button"
                >
                  {state.busy === "save" ? "Saving…" : "Save"}
                </BusyButton>
                <button className="action-link" onClick={() => setForm(null)} type="button">
                  Cancel
                </button>
              </p>
            </div>
          ) : (
            <p className="cms-edge-actions">
              <button className="action-link" onClick={edit} ref={opener} type="button">
                {data.keywords.length ? "Edit keywords and brands" : "Add Amazon keywords"}
              </button>
              {data.keywords.length > 0 && data.available && (
                <BusyButton
                  className="app-button-secondary"
                  disabled={Boolean(state.busy)}
                  onClick={() => run("check", { method: "POST", body: {} })}
                  type="button"
                >
                  {state.busy === "check" ? "Checking Amazon…" : "Check now"}
                </BusyButton>
              )}
            </p>
          )}
          {data.keywords.length > 0 && (
            <p className="quiet-note">
              Each check uses about ${data.limits.costPerKeywordUsd} per keyword from your data allowance.
              {data.checkedAt && <> Last checked {day(data.checkedAt)}.</>}
              {data.dueAt && <> Next weekly check {day(data.dueAt)}.</>}
            </p>
          )}
          <DataAllowanceMeter />
        </>
      )}
    </section>
  );
}
