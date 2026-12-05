import { useState } from "react";
import { CopyButton } from "../../components/CopyButton.jsx";
import { writeAdCopy } from "../../lib/requests.js";
import StatusMessage from "../../StatusMessage.jsx";
import { formatCount } from "../../lib/format.js";
import { KeywordRankRow } from "./ImportedDataPanels.jsx";

function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  link.click();
  URL.revokeObjectURL(url);
}

function checkLine(ok, good, bad) {
  return <li className={ok ? "is-live" : "is-lost"}>{ok ? good : bad}</li>;
}

function AdsAccountSection({ account }) {
  const money = (value) =>
    new Intl.NumberFormat(undefined, { style: "currency", currency: account.currency || "USD" }).format(value || 0);
  return (
    <>
      <h3>Google Ads account{account.account?.name ? `: ${account.account.name}` : ""}</h3>
      <p>
        Last 30 days: {money(account.totals.cost)} spent, {formatCount(account.totals.conversions)} conversions
        {account.totals.cpa ? `, ${money(account.totals.cpa)} each` : ""}. {money(account.wasted.cost)} went to searches
        that never converted.
      </p>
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
    </>
  );
}

function AiAdCopy({ reportId }) {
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
        it.
      </p>
      <button className="app-button-secondary" disabled={state.status === "loading"} onClick={run} type="button">
        {state.status === "loading" ? "Writing…" : state.status === "ready" ? "Write again" : "Write ads"}
      </button>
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

export default function PaidAdsPanel({ ads, reportId }) {
  const plan = ads.keywordPlan || { alreadyWinning: [], bidGaps: [] };
  const copy = ads.adCopy || { headlines: [], descriptions: [] };
  const dropped = ads.clickIds?.dropped || [];
  return (
    <section className="keyword-rank-panel" aria-labelledby="paid-ads-title">
      <div className="section-heading">
        <p className="beta-eyebrow">Paid ads</p>
        <h2 id="paid-ads-title">Paid ads readiness</h2>
        <p>
          {ads.running
            ? `Ad tags found: ${ads.platforms.join(", ")}.`
            : "No ad tags found yet. Fix these before your first campaign so every click is tracked."}{" "}
          {!ads.account && "Connect Google Ads on Sites to check spend, search terms and Quality Score too."}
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

      {ads.account && <AdsAccountSection account={ads.account} />}

      {plan.alreadyWinning.length > 0 && (
        <>
          <h3>You already rank top 3 for these</h3>
          <p>If you pay for these searches, pause the ad for two weeks and see whether total clicks hold.</p>
          <div className="keyword-rank-grid">
            {plan.alreadyWinning.slice(0, 12).map((row) => (
              <KeywordRankRow
                key={row.query}
                label={`Position ${row.position}`}
                title={row.query}
                detail={`${formatCount(row.clicks)} organic clicks in 28 days`}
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
          <div className="keyword-rank-grid">
            {plan.bidGaps.slice(0, 12).map((gap) => (
              <KeywordRankRow
                key={gap.keyword}
                label={gap.intent === "commercial" ? "Buyer intent" : "Possible buyer"}
                title={gap.keyword}
                detail={
                  gap.monthly
                    ? `~${formatCount(gap.monthly)} Google searches a month`
                    : `Position ${gap.position}, ${formatCount(gap.impressions)} impressions`
                }
                proof={gap.topOfPageBid ? `Top-of-page bid up to $${gap.topOfPageBid}.` : ""}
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
            {ads.negatives.keywords.length} searches that rarely buy. Paste into a shared negative keyword list in
            Google Ads or Microsoft Advertising.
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
      {reportId && <AiAdCopy reportId={reportId} />}
    </section>
  );
}
