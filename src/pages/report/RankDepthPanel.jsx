import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { apiErrorMessage, apiRequest } from "../../api.js";
import { PanelLoadError } from "../../components/AppStates.jsx";
import { Metric } from "../../components/Metric.jsx";
import { formatCount, formatDay } from "../../lib/format.js";
import { saveSerpSettings } from "../../lib/requests.js";
import StatusMessage from "../../StatusMessage.jsx";
import { ChangeBadge, RankSpark } from "./RankTrackingPanel.jsx";
import { serpInsightsQuery } from "./report-view-queries.js";
import { Link } from "../../lib/router.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { busyControl } from "../../lib/busy-control.js";
import { handOnFocus } from "../../lib/focus-revealed.js";
import { forCount } from "../../../shared/for-count.js";

function pagePath(url) {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}` || "/";
  } catch {
    return url;
  }
}

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

function GroupBar({ reportId, selected, groups, onSaved, onClear }) {
  const [group, setGroup] = useState("");
  const [busy, setBusy] = useState("");
  const keywords = [...selected];

  async function save(action) {
    const name = group.trim();
    if (!name) return;
    setBusy(action);
    try {
      const payload = await saveSerpSettings(reportId, { keywords, [action]: [name] });
      const done = Number(payload.tagged?.keywords || 0);
      const skipped = Number(payload.tagged?.skipped || 0);
      const message =
        action === "add"
          ? `Added ${plural(done, "keyword")} to ${name}.`
          : `Removed ${plural(done, "keyword")} from ${name}.`;
      onSaved(
        payload.serp,
        skipped ? `${message} ${plural(skipped, "keyword")} haven’t been checked yet, so they were skipped.` : message
      );
    } catch (error) {
      onSaved(null, "", error.message || "That didn’t save. Try again.");
    } finally {
      setBusy("");
    }
  }

  return (
    <div
      ref={handOnFocus}
      aria-label={`${plural(keywords.length, "keyword")} selected`}
      className="bulk-bar"
      role="toolbar"
    >
      <strong className="bulk-bar-count">{keywords.length} selected</strong>
      <label className="bulk-bar-field">
        <span>Group</span>
        <input
          list="rank-depth-groups"
          maxLength={40}
          onChange={(event) => setGroup(event.target.value)}
          placeholder="e.g. pricing"
          value={group}
        />
        <datalist id="rank-depth-groups">
          {groups.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      </label>
      <div className="bulk-bar-actions">
        <BusyButton
          className="app-button-secondary"
          disabled={Boolean(busy) || !group.trim()}
          onClick={() => save("add")}
          type="button"
        >
          {busy === "add" ? "Adding…" : "Add to group"}
        </BusyButton>
        <BusyButton
          className="app-button-secondary"
          disabled={Boolean(busy) || !group.trim()}
          onClick={() => save("remove")}
          type="button"
        >
          {busy === "remove" ? "Removing…" : "Remove from group"}
        </BusyButton>
        <BusyButton className="text-button" disabled={Boolean(busy)} onClick={onClear} type="button">
          Clear
        </BusyButton>
      </div>
    </div>
  );
}

function GroupPills({ tags }) {
  if (!tags) return null;
  const manual = tags.tags || [];
  const automatic = (tags.autoTags || []).filter((tag) => !manual.includes(tag));
  if (!manual.length && !automatic.length) return null;
  return (
    <span className="rank-depth-groups">
      {manual.map((tag) => (
        <span className="status-pill notice" key={tag}>
          {tag}
        </span>
      ))}
      {automatic.map((tag) => (
        <span className="status-pill notice" key={`auto-${tag}`} title="Added by a group rule">
          {tag} · auto
        </span>
      ))}
    </span>
  );
}

function positionLabel(row) {
  if (row.position) return `#${row.position}`;
  if (row.searchConsole) return `About #${Math.round(row.searchConsole)} in Search Console`;
  return row.checkedAt ? `Not in top ${row.depth}` : "Not checked yet";
}

function mobileLabel(mobile) {
  if (!mobile) return "Not checked yet";
  return mobile.position ? `#${mobile.position}` : "Not in top 10";
}

export default function RankDepthPanel({ reportId }) {
  const queryClient = useQueryClient();
  const path = `/api/reports/${encodeURIComponent(reportId)}/rank-depth`;
  const key = ["rank-depth", reportId];
  const loaded = useQuery({
    queryKey: key,
    queryFn: async () => {
      const { ok, payload } = await apiRequest(path);
      if (!ok || !payload.ok) throw new Error(apiErrorMessage(payload, "Positions didn’t load."));
      return payload.rankDepth;
    }
  });
  const serpInsights = serpInsightsQuery(reportId);
  const serpKey = serpInsights.queryKey;
  const serp = useQuery(serpInsights);
  const [state, setState] = useState({ status: "idle", error: "" });
  const [selected, setSelected] = useState(() => new Set());
  const [notice, setNotice] = useState("");
  const saving = useRef(false);
  const data = loaded.data;
  const tagsByKeyword = new Map((serp.data?.tags || []).map((row) => [row.keyword, row]));
  const groupNames = (serp.data?.groups || []).map((row) => row.tag);
  const canGroup = Boolean(serp.data?.site);
  if (loaded.isError) return <PanelLoadError query={loaded} title="Google rankings" />;
  if (!data || !data.available || !data.rows.length) return null;

  async function toggle(event) {
    if (saving.current) return;
    saving.current = true;
    const daily = event.target.checked;
    setState({ status: "saving", error: "" });
    const { ok, payload } = await apiRequest(path, { method: "PUT", body: { daily } }).finally(() => {
      saving.current = false;
    });
    if (!ok || !payload.ok) {
      setState({ status: "error", error: apiErrorMessage(payload, "That didn’t save. Try again.") });
      return;
    }
    queryClient.setQueryData(key, payload.rankDepth);
    setState({ status: "idle", error: "" });
  }

  function pick(keyword) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(keyword)) next.delete(keyword);
      else next.add(keyword);
      return next;
    });
  }

  function grouped(nextSerp, message, error) {
    if (error) {
      setState({ status: "error", error });
      return;
    }
    queryClient.setQueryData(serpKey, nextSerp);
    setState({ status: "idle", error: "" });
    setNotice(message);
    setSelected(new Set());
  }

  const dailyCount = data.plan.dailyKeywords ?? data.plan.daily;
  const bothDevices = (data.plan.dailyDevices || []).length > 1;
  const onDevices = bothDevices ? " on desktop and mobile" : "";
  const showMobile = data.rows.some((row) => row.mobile !== undefined);
  const allPicked = data.rows.length > 0 && data.rows.every((row) => selected.has(row.keyword));
  const beyond = data.rows.filter((row) => !(row.position > 0) && row.searchConsole > 10).length;
  const top10 = data.rows.filter((row) => row.position > 0 && row.position <= 10).length;
  return (
    <section className="rank-depth-panel" aria-labelledby="rank-depth-heading">
      <div className="section-heading">
        <p className="beta-eyebrow">Google rankings</p>
        <h2 id="rank-depth-heading">Where each keyword ranks in Google's top 10</h2>
        <p>
          {data.plan.daily > 0 ? (
            <>
              Your {formatCount(dailyCount)} busiest {forCount(dailyCount, "keyword", "keywords")} can be checked in
              Google every day{onDevices}, and the rest every week. Past the top 10, positions come free from Search
              Console. With daily checks on, a keyword that moves there gets an extra Google check that day.
            </>
          ) : (
            "Tracked keywords are checked in Google after each audit. Past the top 10, positions come free from Search Console."
          )}
        </p>
        {data.plan.daily > 0 && data.plan.daily < data.plan.addonDaily && (
          <p className="app-footnote">
            Need more? The {formatCount(data.plan.addonDaily)} daily keywords add-on is under{" "}
            <Link to="/beta/billing">Billing</Link>.
          </p>
        )}
      </div>
      <div className="rank-depth-metrics">
        <Metric label="In the top 10" value={formatCount(top10)} />
        <Metric label="Past the top 10" value={formatCount(beyond)} />
        <Metric label="Keywords tracked" value={formatCount(data.rows.length)} />
      </div>
      {data.plan.daily > 0 && (
        <label className="rank-depth-toggle">
          <input
            checked={data.daily.enabled}
            {...busyControl(state.status === "saving")}
            onChange={toggle}
            type="checkbox"
          />
          Check my {formatCount(Math.min(dailyCount, data.rows.length))} busiest{" "}
          {forCount(Math.min(dailyCount, data.rows.length), "keyword", "keywords")} every day{onDevices}
        </label>
      )}
      {state.status === "error" && <StatusMessage tone="error">{state.error}</StatusMessage>}
      {notice && state.status !== "error" && <StatusMessage tone="success">{notice}</StatusMessage>}
      {canGroup && selected.size > 0 && (
        <GroupBar
          groups={groupNames}
          onClear={() => setSelected(new Set())}
          onSaved={grouped}
          reportId={reportId}
          selected={selected}
        />
      )}
      <div className="search-performance-scroll">
        <table className="search-performance-table">
          <thead>
            <tr>
              {canGroup && (
                <th scope="col">
                  <input
                    aria-label="Select every keyword"
                    checked={allPicked}
                    onChange={() => setSelected(allPicked ? new Set() : new Set(data.rows.map((row) => row.keyword)))}
                    type="checkbox"
                  />
                </th>
              )}
              <th scope="col">Keyword</th>
              <th scope="col">{showMobile ? "Desktop" : "Position"}</th>
              {showMobile && <th scope="col">Mobile</th>}
              <th scope="col">Ranking page</th>
              <th scope="col">Change</th>
              <th scope="col">Last 14 checks</th>
              <th scope="col">Checked</th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((row) => (
              <tr key={row.keyword}>
                {canGroup && (
                  <td>
                    <input
                      aria-label={`Select ${row.keyword}`}
                      checked={selected.has(row.keyword)}
                      onChange={() => pick(row.keyword)}
                      type="checkbox"
                    />
                  </td>
                )}
                <th scope="row">
                  {row.keyword}
                  {row.daily && <small className="rank-depth-daily"> · daily</small>}
                  <GroupPills tags={tagsByKeyword.get(row.keyword)} />
                </th>
                <td>{positionLabel(row)}</td>
                {showMobile && (
                  <td>
                    {mobileLabel(row.mobile)}
                    {row.mobile?.change ? (
                      <>
                        {" "}
                        <ChangeBadge change={row.mobile.change} />
                      </>
                    ) : null}
                  </td>
                )}
                <td>
                  {row.url ? (
                    <a href={row.url} rel="noopener noreferrer" target="_blank" title={row.url}>
                      {pagePath(row.url)}
                    </a>
                  ) : (
                    "—"
                  )}
                </td>
                <td>
                  <ChangeBadge change={row.change} />
                </td>
                <td>
                  <RankSpark history={row.history} keyword={row.keyword} />
                </td>
                <td>{row.checkedAt ? formatDay(row.checkedAt) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
