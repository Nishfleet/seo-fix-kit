import { useQuery } from "@tanstack/react-query";
import { lazy, Suspense, useState } from "react";
import { CopyButton } from "../../components/CopyButton.jsx";
import { apiFetch } from "../../api.js";
import { fetchGoogleStatus, writeAdCopy } from "../../lib/requests.js";
import { queryKeys } from "../../lib/queries.js";
import StatusMessage from "../../StatusMessage.jsx";
import { formatCount } from "../../lib/format.js";
import { KeywordRankRow } from "./ImportedDataPanels.jsx";
import { TableExport } from "../../components/TableExport.jsx";
import { Link } from "../../lib/router.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { useFocusWhenGone } from "../../lib/use-focus-when-gone.js";
import { focusRevealed } from "../../lib/focus-revealed.js";
import { forCount } from "../../../shared/for-count.js";

const CompetitorAdsPanel = lazy(() => import("./CompetitorAdsPanel.jsx"));

function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  link.click();
  URL.revokeObjectURL(url);
}

const PLATFORM_NAMES = { google: "Google Ads", microsoft: "Microsoft Advertising", openai: "OpenAI Ads" };

function OpenaiAccountSection({ account, reportId }) {
  const money = (value) =>
    new Intl.NumberFormat(undefined, { style: "currency", currency: account.currency || "USD" }).format(value || 0);
  const { totals } = account;
  return (
    <>
      <h3>ChatGPT ads (OpenAI Ads){account.account?.name ? <>: {account.account.name}</> : ""}</h3>
      <p>
        Last {account.days} {forCount(account.days, "day", "days")}: {money(totals.spend)} spent,{" "}
        {formatCount(totals.impressions)} {forCount(totals.impressions, "impression", "impressions")},{" "}
        {formatCount(totals.clicks)} {forCount(totals.clicks, "click", "clicks")} ({totals.ctr}% CTR)
        {totals.clicks ? <>, {money(totals.cpc)} a click</> : ""}. Compare it with how often ChatGPT names you for free
        on <Link to="/beta/ai-visibility">AI visibility</Link>.
      </p>
      <TableExport
        filename="chatgpt-ads-campaigns"
        label="ChatGPT ad campaigns"
        rows={[
          ["Campaign", "Status", "Spend", "Impressions", "Clicks", "CTR %"],
          ...account.campaigns.map((row) => [row.name, row.status, row.spend, row.impressions, row.clicks, row.ctr])
        ]}
      />
      <div className="keyword-rank-grid">
        {account.problems.map((item) => (
          <KeywordRankRow
            key={item.key}
            label={item.severity}
            title={item.title}
            detail={item.evidence}
            proof={item.fix}
            tone={item.severity === "notice" ? "is-live" : "is-lost"}
          />
        ))}
      </div>
      {reportId && account.changes?.length > 0 && (
        <ApplyChanges account={account} reportId={reportId} platform="openai" />
      )}
    </>
  );
}

function checkLine(ok, good, bad) {
  return <li className={ok ? "is-live" : "is-lost"}>{ok ? good : bad}</li>;
}

function AdsAccountSection({ account, reportId, platform = "google" }) {
  const money = (value) =>
    new Intl.NumberFormat(undefined, { style: "currency", currency: account.currency || "USD" }).format(value || 0);
  return (
    <>
      <h3>
        {PLATFORM_NAMES[platform]} account
        {account.account?.name ? <>: {account.account.name}</> : ""}
      </h3>
      <p>
        Last 30 days: {money(account.totals.cost)} spent, {formatCount(account.totals.conversions)}{" "}
        {forCount(account.totals.conversions, "conversion", "conversions")}
        {account.totals.cpa ? <>, {money(account.totals.cpa)} each</> : ""}. {money(account.wasted.cost)} went to
        searches that never converted.
      </p>
      <TableExport
        filename={`${platform}-ads-problems`}
        label="ads account problems"
        rows={[
          ["Severity", "Problem", "Evidence", "Fix"],
          ...account.problems.map((item) => [item.severity, item.title, item.evidence, item.fix])
        ]}
      />
      <div className="keyword-rank-grid">
        {account.problems.map((item) => (
          <KeywordRankRow
            key={item.key}
            label={item.severity}
            title={item.title}
            detail={item.evidence}
            proof={item.fix}
            tone={item.severity === "notice" ? "is-live" : "is-lost"}
          />
        ))}
      </div>
      {account.negatives.keywords.length > 0 && (
        <>
          <h4>Negative keywords from your search terms</h4>
          <pre className="paid-ads-copy">{account.negatives.text}</pre>
          <CopyButton label="Copy negatives" value={account.negatives.text} />{" "}
          <button
            className="action-link"
            type="button"
            onClick={() => download("negative-keywords.csv", account.negatives.csv)}
          >
            Download for Google Ads Editor
          </button>
        </>
      )}
      {reportId && account.changes?.length > 0 && (
        <ApplyChanges account={account} reportId={reportId} platform={platform} />
      )}
    </>
  );
}

function ApplyChanges({ account, reportId, platform }) {
  const [picked, setPicked] = useState(() => new Set());
  const [confirming, setConfirming] = useState(false);
  const applyButton = useFocusWhenGone(confirming);
  const [state, setState] = useState(
    /** @type {{ status: string, result?: { applied: number, failed: number, skippedAlreadyApplied: number, results: any[] }, message?: string }} */ ({
      status: "idle"
    })
  );
  const toggle = (id) =>
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const apply = () => {
    setState({ status: "loading" });
    apiFetch(`/api/reports/${encodeURIComponent(reportId)}/ads-changes`, {
      method: "POST",
      body: { changeIds: [...picked], confirm: true, platform },
      fallbackError: "The ad account didn’t take the changes. Try again."
    }).then(
      (result) => {
        setState({ status: "ready", result });
        setConfirming(false);
      },
      (error) => setState({ status: "error", message: error?.message || "The ad account didn’t take the changes." })
    );
  };
  return (
    <>
      <h4>Changes we can make for you</h4>
      <p>Tick the ones you want. Nothing changes in {PLATFORM_NAMES[platform]} until you confirm.</p>
      <ul className="paid-ads-checks">
        {account.changes.map((change) => (
          <li key={change.id}>
            <label>
              <input checked={picked.has(change.id)} onChange={() => toggle(change.id)} type="checkbox" />{" "}
              {change.label ||
                `${change.matchType === "EXACT" ? `[${change.keyword}]` : `"${change.keyword}"`} in ${change.campaigns
                  .map((campaign) => campaign.name)
                  .join(", ")}`}
            </label>
          </li>
        ))}
      </ul>
      {!confirming ? (
        <BusyButton
          className="app-button-secondary"
          disabled={!picked.size}
          onClick={() => setConfirming(true)}
          ref={applyButton}
          type="button"
        >
          Apply {picked.size || ""} to {PLATFORM_NAMES[platform]}
        </BusyButton>
      ) : (
        <p>
          Add {picked.size} negative {picked.size === 1 ? "keyword" : "keywords"} to{" "}
          {account.account?.name || "your account"}?{" "}
          <BusyButton
            className="app-button-secondary"
            disabled={state.status === "loading"}
            onClick={apply}
            ref={focusRevealed}
            type="button"
          >
            {state.status === "loading" ? "Applying…" : "Yes, apply"}
          </BusyButton>{" "}
          <button className="action-link" onClick={() => setConfirming(false)} type="button">
            Cancel
          </button>
        </p>
      )}
      {state.status === "error" && <StatusMessage tone="error">{state.message}</StatusMessage>}
      {state.status === "ready" && (
        <StatusMessage tone={state.result.failed ? "error" : "success"}>
          Made {state.result.applied}
          {state.result.skippedAlreadyApplied ? <>, {state.result.skippedAlreadyApplied} were already in place</> : ""}
          {state.result.failed ? (
            <>
              . {state.result.failed} failed: {state.result.results.find((item) => item.error)?.error}
            </>
          ) : (
            "."
          )}
        </StatusMessage>
      )}
    </>
  );
}

function PublishAd({ group, reportId, accounts }) {
  const [target, setTarget] = useState(() => {
    const words = new Set(group.keywords.flatMap((keyword) => keyword.toLowerCase().split(/\s+/)));
    let best = { platform: accounts[0].platform, adGroupId: accounts[0].account.adGroups[0]?.id || "", score: -1 };
    for (const { platform, account } of accounts)
      for (const adGroup of account.adGroups) {
        const score = adGroup.keywords
          .join(" ")
          .split(/\s+/)
          .filter((word) => words.has(word)).length;
        if (score > best.score) best = { platform, adGroupId: adGroup.id, score };
      }
    return `${best.platform}:${best.adGroupId}`;
  });
  const [state, setState] = useState({ status: "idle", message: "" });
  const [platform, adGroupId] = target.split(":");
  const publish = () => {
    setState({ status: "loading", message: "" });
    apiFetch(`/api/reports/${encodeURIComponent(reportId)}/ad-drafts`, {
      method: "POST",
      body: { ...group, adGroupId, platform, confirm: true },
      fallbackError: "The ad wasn’t added. Try again."
    }).then(
      (result) =>
        setState({
          status: "ready",
          message:
            result.status === "already_published"
              ? "This ad is already in that ad group."
              : "Added as a paused ad. Review it in your ad account, then turn it on."
        }),
      (error) => setState({ status: "error", message: error?.message || "The ad wasn’t added." })
    );
  };
  return (
    <div>
      <label>
        Add to{" "}
        <select onChange={(event) => setTarget(event.target.value)} value={target}>
          {accounts.flatMap(({ platform: name, account }) =>
            account.adGroups.map((adGroup) => (
              <option key={`${name}:${adGroup.id}`} value={`${name}:${adGroup.id}`}>
                {name === "microsoft" ? "Microsoft" : "Google"}: {adGroup.campaign} / {adGroup.name}
              </option>
            ))
          )}
        </select>
      </label>{" "}
      {state.status === "confirm" || state.status === "loading" ? (
        <>
          <BusyButton
            className="app-button-secondary"
            disabled={state.status === "loading"}
            onClick={publish}
            type="button"
          >
            {state.status === "loading" ? "Adding…" : "Yes, add it paused"}
          </BusyButton>{" "}
          <button className="action-link" onClick={() => setState({ status: "idle", message: "" })} type="button">
            Cancel
          </button>
        </>
      ) : (
        <button className="action-link" onClick={() => setState({ status: "confirm", message: "" })} type="button">
          Add as a paused ad
        </button>
      )}
      {state.message && (
        <StatusMessage tone={state.status === "error" ? "error" : "success"}>{state.message}</StatusMessage>
      )}
    </div>
  );
}

function AiAdCopy({ reportId, accounts = [] }) {
  const [state, setState] = useState(
    /** @type {{ status: string, result?: { adGroups: any[], csv: string }, message?: string }} */ ({ status: "idle" })
  );
  const run = () => {
    setState({ status: "loading" });
    writeAdCopy(reportId).then(
      (result) => setState({ status: "ready", result }),
      (error) => setState({ status: "error", message: error?.message || "The ads weren’t written. Try again." })
    );
  };
  return (
    <>
      <h3>Ads written for your keywords</h3>
      <p>
        AI writes ad groups from what your page actually says. Your Search Console and Google Ads data are never sent to
        it. Each ad is labelled AI-generated here and in the download, so review it before you publish.
      </p>
      <BusyButton className="app-button-secondary" disabled={state.status === "loading"} onClick={run} type="button">
        {state.status === "loading" ? "Writing…" : state.status === "ready" ? "Write again" : "Write ads"}
      </BusyButton>
      {state.status === "error" && <StatusMessage tone="error">{state.message}</StatusMessage>}
      {state.status === "ready" && (
        <>
          {state.result.adGroups.map((group) => (
            <div key={group.name}>
              <h4>{group.name}</h4>
              <p>{group.keywords.join(", ")}</p>
              <ol className="paid-ads-copy">
                {[...group.headlines, ...group.descriptions].map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ol>
              {accounts.length > 0 && <PublishAd accounts={accounts} group={group} reportId={reportId} />}
            </div>
          ))}
          <button
            className="action-link"
            type="button"
            onClick={() => download("ai-responsive-search-ads.csv", state.result.csv)}
          >
            Download for Google Ads Editor
          </button>
        </>
      )}
    </>
  );
}

const joinOr = (names) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`);

function useConnectableAds() {
  const status = (path) => () => apiFetch(path, { requireOkFlag: false });
  const google = useQuery({ queryKey: queryKeys.google, queryFn: fetchGoogleStatus, retry: false });
  const microsoft = useQuery({ queryKey: ["microsoft-ads"], queryFn: status("/api/microsoft-ads"), retry: false });
  const openai = useQuery({ queryKey: ["openai-ads"], queryFn: status("/api/openai-ads"), retry: false });
  return [
    google.data?.adsReady && PLATFORM_NAMES.google,
    microsoft.data?.configured && PLATFORM_NAMES.microsoft,
    openai.data?.configured && PLATFORM_NAMES.openai
  ].filter(Boolean);
}

export default function PaidAdsPanel({ ads, reportId }) {
  const connectable = useConnectableAds();
  const plan = ads.keywordPlan || { alreadyWinning: [], bidGaps: [] };
  const copy = ads.adCopy || { headlines: [], descriptions: [] };
  const dropped = ads.clickIds?.dropped || [];
  return (
    <section className="keyword-rank-panel" aria-labelledby="paid-ads-title">
      <div className="section-heading">
        <p className="beta-eyebrow">Paid ads</p>
        <h2 id="paid-ads-title">Paid ads readiness</h2>
        <p>
          {ads.running ? (
            <>Ad tags found: {ads.platforms.join(", ")}.</>
          ) : (
            "No ad tags found yet. Fix these before your first campaign so every click is tracked."
          )}{" "}
          {!ads.account &&
            !ads.microsoftAccount &&
            !ads.openaiAccount &&
            connectable.length > 0 &&
            `Connect ${joinOr(connectable)} on Sites to check spend, search terms and Quality Score too.`}
        </p>
      </div>
      <ul className="paid-ads-checks">
        {checkLine(
          !ads.adsBot?.blocked?.length,
          "Google Ads can check your landing pages.",
          "robots.txt blocks Google Ads from your landing pages."
        )}
        {checkLine(
          !dropped.length,
          ads.clickIds?.checked ? "Redirects keep gclid, msclkid, fbclid and UTM tags." : "Click IDs weren't checked.",
          `A redirect drops ${dropped[0]?.dropped?.join(", ")}.`
        )}
        {ads.platforms.includes("Google Ads") &&
          checkLine(
            ads.consent?.mode && ads.consent?.v2,
            "Consent mode v2 is set.",
            ads.consent?.mode ? "Consent mode lacks the v2 ad signals." : "No consent mode on the Google Ads tag."
          )}
      </ul>

      {ads.account && <AdsAccountSection account={ads.account} reportId={reportId} />}
      {ads.microsoftAccount && (
        <AdsAccountSection account={ads.microsoftAccount} reportId={reportId} platform="microsoft" />
      )}
      {ads.openaiAccount && <OpenaiAccountSection account={ads.openaiAccount} reportId={reportId} />}

      {plan.alreadyWinning.length > 0 && (
        <>
          <h3>You already rank top 3 for these</h3>
          <TableExport
            filename="already-ranking-top-3"
            label="searches you already rank top 3 for"
            rows={[
              ["Search", "Position", "Organic clicks (28 days)"],
              ...plan.alreadyWinning.map((row) => [row.query, row.position, row.clicks])
            ]}
          />
          <p>If you pay for these searches, pause the ad for two weeks and see whether total clicks hold.</p>
          <div className="keyword-rank-grid">
            {plan.alreadyWinning.slice(0, 12).map((row) => (
              <KeywordRankRow
                key={row.query}
                label={<>Position {row.position}</>}
                title={row.query}
                detail={
                  <>
                    {formatCount(row.clicks)} organic {forCount(row.clicks, "click", "clicks")} in 28 days
                  </>
                }
                proof=""
                tone="is-live"
              />
            ))}
          </div>
        </>
      )}

      {plan.bidGaps.length > 0 && (
        <>
          <h3>Worth bidding on while SEO catches up</h3>
          <TableExport
            filename="bid-gaps"
            label="keywords worth bidding on"
            rows={[
              ["Keyword", "Intent", "Monthly searches", "Position", "Impressions", "Top of page bid"],
              ...plan.bidGaps.map((gap) => [
                gap.keyword,
                gap.intent,
                gap.monthly,
                gap.position,
                gap.impressions,
                gap.topOfPageBid
              ])
            ]}
          />
          <div className="keyword-rank-grid">
            {plan.bidGaps.slice(0, 12).map((gap) => (
              <KeywordRankRow
                key={gap.keyword}
                label={gap.intent === "commercial" ? "Buyer intent" : "Possible buyer"}
                title={gap.keyword}
                detail={
                  gap.monthly ? (
                    <>
                      ~{formatCount(gap.monthly)} Google {forCount(gap.monthly, "search", "searches")} a month
                    </>
                  ) : (
                    <>
                      Position {gap.position}, {formatCount(gap.impressions)}{" "}
                      {forCount(gap.impressions, "impression", "impressions")}
                    </>
                  )
                }
                proof={gap.topOfPageBid ? <>Top-of-page bid up to ${gap.topOfPageBid}.</> : ""}
                tone="is-lost"
              />
            ))}
          </div>
        </>
      )}

      {ads.negatives?.keywords?.length > 0 && (
        <>
          <h3>Negative keywords to add</h3>
          <p>
            {ads.negatives.keywords.length} {forCount(ads.negatives.keywords.length, "search", "searches")} that rarely
            buy. Paste into a shared negative keyword list in Google Ads or Microsoft Advertising.
          </p>
          <pre className="paid-ads-copy">{ads.negatives.text}</pre>
          <CopyButton label="Copy negatives" value={ads.negatives.text} />
        </>
      )}

      {copy.headlines.length > 0 && (
        <>
          <h3>Responsive search ad draft</h3>
          <p>Built from your own page text, within Google's 30 and 90 character limits. Review before you publish.</p>
          <ol className="paid-ads-copy">
            {copy.headlines.map((headline) => (
              <li key={headline}>{headline}</li>
            ))}
          </ol>
          <ul className="paid-ads-copy">
            {copy.descriptions.map((description) => (
              <li key={description}>{description}</li>
            ))}
          </ul>
          <button className="action-link" type="button" onClick={() => download("responsive-search-ad.csv", copy.csv)}>
            Download for Google Ads Editor
          </button>
        </>
      )}
      {reportId && (
        <AiAdCopy
          reportId={reportId}
          accounts={[
            { platform: "google", account: ads.account },
            { platform: "microsoft", account: ads.microsoftAccount }
          ].filter((item) => item.account?.adGroups?.length)}
        />
      )}
      {reportId && (
        <Suspense fallback={null}>
          <CompetitorAdsPanel reportId={reportId} />
        </Suspense>
      )}
    </section>
  );
}
