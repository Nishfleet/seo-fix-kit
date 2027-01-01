import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { TAG_RULE_LABELS, TAG_RULE_MATCHES, TAG_RULE_REGEX_MAX } from "../../../shared/rank-tag-rules.js";
import { Metric } from "../../components/Metric.jsx";
import { formatCount, formatShortDate } from "../../lib/format.js";
import { saveSerpSettings } from "../../lib/requests.js";
import { serpInsightsQuery } from "./report-view-queries.js";
import StatusMessage from "../../StatusMessage.jsx";
import { useFieldErrors } from "../../lib/use-field-errors.jsx";
import TagHistoryChart from "./TagHistoryChart.jsx";
import { TableExport } from "../../components/TableExport.jsx";
import { PlanBriefButton } from "./PlanBriefButton.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { handOnFocus } from "../../lib/focus-revealed.js";
import { forCount } from "../../../shared/for-count.js";
import { settleField } from "../../lib/settle-field.js";

const PLACEMENT = { top: "top of the page", middle: "among the first results", bottom: "lower down" };

const POSITION_NOTES = {
  lower:
    "Most searchers see you higher than this check. Your rank depends on place or device, so check the market you sell in.",
  higher:
    "This check sees you higher than most searchers do. You rank in some places or on some devices but not others, so the position isn't secure yet.",
  agree: "Google ranks a different page of yours for most searchers. Pick one page for this keyword."
};

const rank = (position) => (position ? `#${position}` : "not in top 10");

function featureNote(row) {
  const parts = [];
  if (row.aiPlacement) parts.push(`AI Overview ${PLACEMENT[row.aiPlacement]}`);
  if (row.snippetOwner)
    parts.push(row.ownSnippet ? "You hold the featured snippet" : `Snippet held by ${row.snippetOwner}`);
  if (row.aboveFold !== null) parts.push(row.aboveFold ? "You show above the fold" : "You sit below the fold");
  return parts.length ? `${parts.join(". ")}.` : "";
}

function FeatureCards({ features, labels }) {
  return (
    <>
      <h3>What Google shows for each keyword</h3>
      <TableExport
        filename="serp-features"
        label="search features by keyword"
        rows={[
          ["Keyword", "Your position", "Features", "Notes"],
          ...features.rows.map((row) => [
            row.keyword,
            row.position,
            row.codes.map((code) => labels[code] || code).join("; "),
            featureNote(row)
          ])
        ]}
      />
      <div className="keyword-rank-grid">
        {features.rows.slice(0, 20).map((row) => (
          <article key={row.keyword} className="keyword-rank-row">
            <div>
              <span>You: {rank(row.position)}</span>
              <strong>{row.keyword}</strong>
              <small>{row.codes.map((code) => labels[code]).join(", ") || "Plain results"}</small>
            </div>
            {featureNote(row) && <p>{featureNote(row)}</p>}
          </article>
        ))}
      </div>
    </>
  );
}

function ShareTable({ rows, caption, filename }) {
  return (
    <div className="scroll-x">
      <h3 className="table-caption" aria-hidden="true">
        {caption}
      </h3>
      <TableExport
        filename={filename}
        label={caption}
        rows={[
          ["Site", "You or named", "Share of clicks (%)", "Keywords in top 10"],
          ...rows.map((row) => [row.domain, row.own ? "you" : row.named ? "named" : "", row.share, row.keywords])
        ]}
      />
      <table className="log-bots">
        <caption className="visually-hidden">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Site</th>
            <th scope="col">Share of clicks</th>
            <th scope="col">Keywords in top 10</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.domain}>
              <th scope="row">
                {row.domain}
                {row.own ? " (you)" : row.named ? " (named)" : ""}
              </th>
              <td>{row.share}%</td>
              <td>{formatCount(row.keywords)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Settings({ serp, busy, onSave }) {
  const [keyword, setKeyword] = useState(serp.tags[0]?.keyword || "");
  const current = serp.tags.find((row) => row.keyword === keyword);
  const [tags, setTags] = useState(current?.tags.join(", ") || "");
  const alerts = serp.alerts || {
    dropBy: serp.drops.threshold,
    notifyGains: true,
    bands: [3, 10],
    notifyPageChanges: true
  };
  const [dropBy, setDropBy] = useState(String(alerts.dropBy));
  const [bands, setBands] = useState(alerts.bands.join(", "));
  const [notifyGains, setNotifyGains] = useState(alerts.notifyGains);
  const [notifyPageChanges, setNotifyPageChanges] = useState(alerts.notifyPageChanges);
  const alertChecks = useFieldErrors();
  return (
    <>
      <div className="cms-connect">
        <form
          className="invite-form"
          onSubmit={(event) => {
            event.preventDefault();
            onSave({ keyword, tags: tags.split(",") });
          }}
        >
          <label>
            Keyword
            <select
              value={keyword}
              onChange={(event) => {
                setKeyword(event.target.value);
                setTags(serp.tags.find((row) => row.keyword === event.target.value)?.tags.join(", ") || "");
              }}
            >
              {serp.tags.map((row) => (
                <option key={row.keyword} value={row.keyword}>
                  {row.keyword}
                </option>
              ))}
            </select>
          </label>
          <label>
            Groups, comma separated
            <input value={tags} maxLength={200} onChange={(event) => setTags(event.target.value)} />
          </label>
          {current?.autoTags?.length > 0 && (
            <p className="field-note">Also in, by rule: {current.autoTags.join(", ")}.</p>
          )}
          <BusyButton type="submit" className="app-button-secondary" disabled={busy}>
            Save groups
          </BusyButton>
        </form>
        <form
          {...alertChecks.formProps}
          className="invite-form"
          onSubmit={alertChecks.guard((event) => {
            event.preventDefault();
            onSave({
              dropBy: Number(dropBy),
              notifyGains,
              notifyPageChanges,
              bands: bands
                .split(/[\s,]+/)
                .filter(Boolean)
                .map(Number)
            });
          })}
        >
          <label>
            Alert when a keyword falls or rises this many places
            <input
              {...alertChecks.fieldProps("serp-alert-places", "Places")}
              type="number"
              min="1"
              max="50"
              value={dropBy}
              onChange={(event) => setDropBy(event.target.value)}
            />
          </label>
          {alertChecks.errorFor("serp-alert-places")}
          <label>
            Alert when a keyword enters or leaves the top
            <input
              value={bands}
              maxLength={20}
              placeholder="3, 10"
              inputMode="numeric"
              onChange={(event) => setBands(event.target.value)}
            />
          </label>
          <label>
            <input type="checkbox" checked={notifyGains} onChange={(event) => setNotifyGains(event.target.checked)} />{" "}
            Tell me when keywords rise
          </label>
          <label>
            <input
              type="checkbox"
              checked={notifyPageChanges}
              onChange={(event) => setNotifyPageChanges(event.target.checked)}
            />{" "}
            Tell me when a different page starts ranking
          </label>
          <BusyButton type="submit" className="app-button-secondary" disabled={busy}>
            Save alerts
          </BusyButton>
        </form>
      </div>
      <h3>Groups by rule</h3>
      <TagRules rules={serp.tagRules || []} busy={busy} onSave={onSave} />
    </>
  );
}
const RULE_HINTS = {
  contains: "Words in the keyword, e.g. price",
  regex: "A pattern, e.g. ^(buy|order) ",
  url: "Part of the page path, e.g. /blog/",
  position: "Positions, e.g. 1-3 or 11+",
  volume: "Monthly searches, e.g. 1000"
};

function TagRules({ rules, busy, onSave }) {
  const checks = useFieldErrors();
  const tagId = useId();
  const valueId = useId();
  const [tag, setTag] = useState("");
  const [match, setMatch] = useState("contains");
  const [value, setValue] = useState("");
  return (
    <form
      {...checks.formProps}
      className="invite-form tag-rule-form"
      onSubmit={checks.guard(async (event) => {
        event.preventDefault();
        if (await onSave({ addRule: { tag, match, value } })) {
          settleField(setTag, tag, "");
          settleField(setValue, value, "");
        }
      })}
    >
      <p className="field-note">
        Rules keep groups up to date on their own. A keyword joins the group while it matches, and leaves when it stops.
      </p>
      <label>
        Group
        <input
          {...checks.fieldProps(tagId, "Group")}
          value={tag}
          maxLength={40}
          required
          onChange={(event) => setTag(event.target.value)}
        />
      </label>
      {checks.errorFor(tagId)}
      <label>
        Add keywords when
        <select value={match} onChange={(event) => setMatch(event.target.value)}>
          {TAG_RULE_MATCHES.map((key) => (
            <option key={key} value={key}>
              {TAG_RULE_LABELS[key]}
            </option>
          ))}
        </select>
      </label>
      <label>
        Value
        <input
          {...checks.fieldProps(valueId, "Value")}
          value={value}
          maxLength={TAG_RULE_REGEX_MAX}
          placeholder={RULE_HINTS[match]}
          required
          onChange={(event) => setValue(event.target.value)}
        />
      </label>
      {checks.errorFor(valueId)}
      <BusyButton type="submit" className="app-button-secondary" disabled={busy}>
        Add rule
      </BusyButton>
      {rules.length > 0 && (
        <ul className="tag-rule-list" aria-label="Group rules">
          {rules.map((rule) => (
            <li ref={handOnFocus} key={rule.id}>
              <span>
                <strong>{rule.tag}</strong>: {TAG_RULE_LABELS[rule.match] || rule.match} “{rule.value}” ·{" "}
                {formatCount(rule.keywords)} {rule.keywords === 1 ? "keyword" : "keywords"} now
              </span>
              <BusyButton
                className="text-button"
                disabled={busy}
                onClick={() => onSave({ deleteRule: rule.id })}
                type="button"
              >
                Delete
              </BusyButton>
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}

export default function SerpInsightsPanel({ reportId }) {
  const queryClient = useQueryClient();
  const query = serpInsightsQuery(reportId);
  const serp = useQuery(query).data;
  const [state, setState] = useState({ error: "", busy: false });

  async function onSave(body) {
    setState({ busy: true, error: "" });
    try {
      const payload = await saveSerpSettings(reportId, body);
      queryClient.setQueryData(query.queryKey, payload.serp);
      setState({ error: "", busy: false });
      return true;
    } catch (error) {
      setState({ busy: false, error: error.message });
      return false;
    }
  }

  if (!serp?.site || !serp.keywords) return null;
  const own = serp.shareOfVoice.rows[0];
  const entered = serp.drops.moves?.entered || [];
  const moved = [
    ...entered,
    ...(serp.drops.moves?.gained || []).filter((row) => !entered.some((item) => item.keyword === row.keyword))
  ];
  const trend = serp.shareOfVoice.trend;
  const turbulenceToday = serp.turbulence.market[serp.turbulence.market.length - 1];
  const labels = Object.fromEntries(serp.features.counts.map((row) => [row.code, row.label]));
  const unanswered = serp.questions.reduce((sum, row) => sum + row.missing.length, 0);

  return (
    <section className="serp-insights-panel" aria-labelledby="serp-insights-title">
      <div className="section-heading">
        <p className="beta-eyebrow">Google results · {serp.market}</p>
        <h2 id="serp-insights-title">What Google shows for your keywords</h2>
        <p>
          Read from the {formatCount(serp.keywords)} results {forCount(serp.keywords, "page", "pages")} your rank checks
          already saved, over {formatCount(serp.checks)} check {forCount(serp.checks, "day", "days")}. No extra data
          cost.
        </p>
      </div>
      {state.error && <StatusMessage tone="error">{state.error}</StatusMessage>}
      <div className="performance-grid">
        <Metric label="Your share of clicks" value={`${own.share}%`} />
        <Metric label="Questions to answer" value={formatCount(unanswered)} />
        <Metric label="Wrong page ranking" value={formatCount(serp.wrongPages.length)} />
        <Metric
          label={<>Rank drops of {serp.drops.threshold}+</>}
          value={formatCount(serp.drops.rows.length)}
          tone={serp.drops.rows.length ? "warning" : undefined}
        />
      </div>

      {serp.drops.rows.length > 0 && (
        <>
          <h3>Dropped since the last check</h3>
          <TableExport
            filename="rank-drops"
            label="rank drops"
            rows={[
              ["Keyword", "From", "To", "Page"],
              ...serp.drops.rows.map((row) => [row.keyword, row.from, row.to, row.url])
            ]}
          />
          <div className="keyword-rank-grid">
            {serp.drops.rows.slice(0, 10).map((row) => (
              <article key={row.keyword} className="keyword-rank-row is-lost">
                <div>
                  <span>
                    {rank(row.from)} → {rank(row.to)}
                  </span>
                  <strong>{row.keyword}</strong>
                  <small>{row.url}</small>
                </div>
              </article>
            ))}
          </div>
        </>
      )}

      {moved.length > 0 && (
        <>
          <h3>Moved up since the last check</h3>
          <TableExport
            filename="rank-gains"
            label="rank gains"
            rows={[["Keyword", "From", "To", "Page"], ...moved.map((row) => [row.keyword, row.from, row.to, row.url])]}
          />
          <div className="keyword-rank-grid">
            {moved.slice(0, 10).map((row) => (
              <article key={row.keyword} className="keyword-rank-row">
                <div>
                  <span>
                    {rank(row.from)} → {rank(row.to)}
                    {row.band ? <> · entered the top {row.band}</> : null}
                  </span>
                  <strong>{row.keyword}</strong>
                  <small>{row.url}</small>
                </div>
              </article>
            ))}
          </div>
        </>
      )}

      {serp.questions.length > 0 && (
        <>
          <h3>People also ask questions your page doesn&apos;t answer</h3>
          <TableExport
            filename="unanswered-questions"
            label="unanswered questions"
            rows={[
              ["Keyword", "Page", "Questions missing"],
              ...serp.questions.map((row) => [row.keyword, row.url, row.missing.join("; ")])
            ]}
          />
          <div className="keyword-rank-grid">
            {serp.questions.slice(0, 10).map((row) => (
              <article key={row.keyword} className="keyword-rank-row">
                <div>
                  <span>{row.keyword}</span>
                  <strong>{row.url}</strong>
                  <small>{row.missing.join(" · ")}</small>
                </div>
                <p>Add each question as a heading with a short, direct answer under it.</p>
              </article>
            ))}
          </div>
        </>
      )}

      {serp.pageTypes?.rows.length > 0 && (
        <>
          <h3>What kind of page ranks</h3>
          <p className="app-card-subtle">
            Read from each top 10 result&apos;s address and title.
            {serp.pageTypes.mismatches > 0
              ? ` On ${formatCount(serp.pageTypes.mismatches)} ${
                  serp.pageTypes.mismatches === 1 ? "keyword" : "keywords"
                }, most of the top 10 is a different kind of page from yours.`
              : ""}
          </p>
          <TableExport
            filename="ranking-page-types"
            label="ranking page types"
            rows={[
              ["Keyword", "Your position", "Your page type", "Top 10 by page type", "Takeaway"],
              ...serp.pageTypes.rows.map((row) => [
                row.keyword,
                row.position || "",
                row.ownLabel,
                row.counts.map((item) => item.text).join("; "),
                row.takeaway
              ])
            ]}
          />
          <div className="keyword-rank-grid">
            {serp.pageTypes.rows.slice(0, 10).map((row) => (
              <article key={`type-${row.keyword}`} className={`keyword-rank-row${row.mismatch ? " is-lost" : ""}`}>
                <div>
                  <span>
                    {row.keyword}
                    {row.position > 0 ? ` · ${rank(row.position)}` : ""}
                  </span>
                  <strong>{row.takeaway}</strong>
                  <small>{row.counts.map((item) => item.text).join(" · ")}</small>
                </div>
                {row.mismatch && (
                  <p>
                    Google favours {row.counts[0].label} here. Make or link a page of that kind, or reshape yours to
                    match what searchers expect.
                  </p>
                )}
              </article>
            ))}
          </div>
        </>
      )}

      {(serp.wrongPages.length > 0 || serp.switches.length > 0) && (
        <>
          <h3>Google ranks the wrong page</h3>
          <TableExport
            filename="wrong-page-ranking"
            label="wrong page ranking"
            rows={[
              ["Keyword", "Issue", "Position", "Ranking page", "Better page or alternates"],
              ...serp.wrongPages.map((row) => [row.keyword, "wrong page", row.position, row.rankingUrl, row.betterUrl]),
              ...serp.switches.map((row) => [
                row.keyword,
                "switching pages",
                "",
                row.urls[0],
                row.urls.slice(1).join(" ")
              ])
            ]}
          />
          <div className="keyword-rank-grid">
            {serp.wrongPages.slice(0, 10).map((row) => (
              <article key={`wrong-${row.keyword}`} className="keyword-rank-row is-lost">
                <div>
                  <span>
                    {row.keyword} · {rank(row.position)}
                  </span>
                  <strong>{row.rankingUrl}</strong>
                  <small>Better match: {row.betterUrl}</small>
                </div>
                <p>
                  Link to the better page from the ranking one with the keyword as anchor text, and tighten its title.
                </p>
              </article>
            ))}
            {serp.switches.slice(0, 5).map((row) => (
              <article key={`switch-${row.keyword}`} className="keyword-rank-row">
                <div>
                  <span>Google keeps switching pages</span>
                  <strong>{row.keyword}</strong>
                  <small>{row.urls.join(" · ")}</small>
                </div>
                <p>Pick one page for this keyword and merge or redirect the other.</p>
              </article>
            ))}
          </div>
        </>
      )}

      {serp.positionCheck?.rows.length > 0 && (
        <>
          <h3>Our rank check vs your Search Console</h3>
          <TableExport
            filename="rank-check-vs-search-console"
            label="rank check vs Search Console"
            rows={[
              ["Keyword", "This check", "Search Console position", "Search Console top page", "Impressions", "Note"],
              ...serp.positionCheck.rows.map((row) => [
                row.keyword,
                row.tracked,
                row.searchConsole,
                row.searchConsoleUrl,
                row.impressions,
                POSITION_NOTES[row.verdict]
              ])
            ]}
          />
          <p className="quiet-note">
            They agree on {formatCount(serp.positionCheck.agree)} of {formatCount(serp.positionCheck.checked)}{" "}
            {forCount(serp.positionCheck.checked, "keyword", "keywords")}. Search Console averages every searcher, place
            and device; our check is one desktop search in {serp.market}.
          </p>
          <div className="keyword-rank-grid">
            {serp.positionCheck.rows.slice(0, 10).map((row) => (
              <article key={`gsc-${row.keyword}`} className="keyword-rank-row">
                <div>
                  <span>
                    This check: {rank(row.tracked)} · Search Console: #{row.searchConsole}
                  </span>
                  <strong>{row.keyword}</strong>
                  <small>
                    {row.searchConsoleUrl ? (
                      <>Search Console's top page: {row.searchConsoleUrl}</>
                    ) : (
                      <>
                        {formatCount(row.impressions)} {forCount(row.impressions, "impression", "impressions")}
                      </>
                    )}
                  </small>
                </div>
                <p>{POSITION_NOTES[row.verdict]}</p>
              </article>
            ))}
          </div>
        </>
      )}

      {serp.features.rows.length > 0 && <FeatureCards features={serp.features} labels={labels} />}

      <ShareTable
        filename="share-of-voice"
        rows={serp.shareOfVoice.rows}
        caption="Share of voice against your named competitors"
      />
      {trend.length > 1 && (
        <p className="quiet-note">
          Your share by week: {trend.map((row) => `${formatShortDate(row.week)} ${row.share}%`).join(" · ")}.
        </p>
      )}
      {serp.competitors.length > 0 && (
        <ShareTable filename="serp-competitors" rows={serp.competitors} caption="Competitors found in your results" />
      )}

      {serp.groups.length > 0 && (
        <div className="scroll-x">
          <h3 className="table-caption" aria-hidden="true">
            Keyword groups
          </h3>
          <TableExport
            filename="keyword-groups"
            label="keyword groups"
            rows={[
              ["Group", "Keywords", "Top 3", "Top 10", "Average position", "Share of clicks (%)"],
              ...serp.groups.map((row) => [row.tag, row.keywords, row.top3, row.top10, row.averagePosition, row.share])
            ]}
          />
          <table className="log-bots">
            <caption className="visually-hidden">Keyword groups</caption>
            <thead>
              <tr>
                <th scope="col">Group</th>
                <th scope="col">Keywords</th>
                <th scope="col">Top 3</th>
                <th scope="col">Top 10</th>
                <th scope="col">Average position</th>
                <th scope="col">Share of clicks</th>
              </tr>
            </thead>
            <tbody>
              {serp.groups.map((row) => (
                <tr key={row.tag}>
                  <th scope="row">
                    {row.tag}
                    {row.automatic && <small className="rank-depth-daily"> · by rule</small>}
                  </th>
                  <td>{formatCount(row.keywords)}</td>
                  <td>{formatCount(row.top3)}</td>
                  <td>{formatCount(row.top10)}</td>
                  <td>{row.averagePosition ?? "–"}</td>
                  <td>{row.share}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {(serp.tagHistory || []).some((row) => row.points.length > 1) && (
        <TagHistoryChart history={serp.tagHistory.filter((row) => row.points.length > 1)} />
      )}

      {serp.clusters.length > 0 && (
        <>
          <h3>Topic clusters</h3>
          <TableExport
            filename="topic-clusters"
            label="topic clusters"
            rows={[
              ["Cluster", "Keywords", "Best position", "Your pages", "Keyword list"],
              ...serp.clusters.map((row) => [
                row.name,
                row.keywords.length,
                row.bestPosition,
                row.ownPages,
                row.keywords.join("; ")
              ])
            ]}
          />
          <p className="quiet-note">
            Keywords whose results share 3 or more pages with the group's top keyword. One strong page can rank for each
            group.
          </p>
          <div className="keyword-rank-grid">
            {serp.clusters.slice(0, 8).map((row) => (
              <article key={row.name} className="keyword-rank-row">
                <div>
                  <span>
                    {formatCount(row.keywords.length)} {forCount(row.keywords.length, "keyword", "keywords")} · best{" "}
                    {rank(row.bestPosition)}
                  </span>
                  <strong>{row.name}</strong>
                  <small>{row.keywords.join(", ")}</small>
                </div>
                {row.ownPages > 1 && <p>{row.ownPages} of your pages split this topic. Consider one page for it.</p>}
                <PlanBriefButton from="topic-cluster" keyword={row.name} reportId={reportId} />
              </article>
            ))}
          </div>
        </>
      )}

      {turbulenceToday && (
        <p className="quiet-note">
          Google turbulence in {serp.market}: {turbulenceToday.score}/10 on {turbulenceToday.day} across{" "}
          {formatCount(turbulenceToday.keywords)} tracked {forCount(turbulenceToday.keywords, "keyword", "keywords")}
          {serp.turbulence.site ? <>; your keywords moved {serp.turbulence.site.score}/10 at their last check</> : ""}.
          High days usually mean a Google update, not something you changed.
        </p>
      )}

      <h3>Group keywords and set alerts</h3>
      <Settings
        key={JSON.stringify(serp.alerts || serp.drops.threshold)}
        serp={serp}
        busy={state.busy}
        onSave={onSave}
      />
    </section>
  );
}
