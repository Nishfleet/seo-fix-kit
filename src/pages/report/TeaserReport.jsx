import { useState } from "react";
import { checkoutReturnNotice } from "../../lib/labels.js";
import StatusMessage from "../../StatusMessage.jsx";
import { EarlyBird } from "../../components/EarlyBird.jsx";
import { Metric } from "../../components/Metric.jsx";
import { fixPackCheckoutErrorOutcome, fixPackCheckoutOutcome } from "../../fix-pack-checkout.js";
import { usePricingPreview } from "../../hooks/usePricingPreview.js";
import { formatCount } from "../../lib/format.js";
import Sentence from "../../components/Sentence.jsx";
import { requestFixQuote } from "../../lib/requests.js";
import { checkoutLeftOpen, problemAreas, problemCounts, teaserStakes } from "../../lib/teaser-stakes.js";
import { FixRequestStatusPanel } from "./RepairOfferPanels.jsx";
import { ScoreRing, ServedErrorNotice } from "./ScoreRing.jsx";
import { Card, Columns, Panel } from "../../components/look/Look.jsx";
import { HostName } from "../../components/look/HostName.jsx";
import { newLookOn, wholePrice } from "../../lib/new-look.js";
import { longDate } from "../../lib/look-date.js";
import { useLocationSelector } from "../../lib/router-hooks.js";
import { Link } from "../../lib/router.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { forCount } from "../../../shared/for-count.js";
import { useRememberedHeight } from "../../lib/remembered-height.js";
import { reportHeightsKey } from "../../lib/report-shape.js";

const SEVERITY_LABELS = { critical: "Critical", warning: "Warning", notice: "Notice" };
const CHECKOUT_LEFT_OPEN = "You opened checkout earlier and didn’t finish it, so nothing was charged.";

const plural = (count, one, many = `${one}s`) => `${formatCount(count)} ${count === 1 ? one : many}`;

/** @param {{ severity: string, area?: string, pages?: number }} item @returns {string} the row's severity, area and
 *   page count in one line, the way the full report's problem rows say them under the title on narrow screens */
const teaserRowMeta = (item) =>
  [
    SEVERITY_LABELS[item.severity] || item.severity,
    item.area,
    "pages" in item && Number.isFinite(item.pages) ? plural(item.pages, "page").replace(" ", "\u00a0") : ""
  ]
    .filter(Boolean)
    .join(" · ");

export function TeaserReport({ report }) {
  const locked = report.locked || { total: 0, critical: 0, warning: 0, notice: 0, pages: 0, areas: [], locked: [] };
  const problems = locked.problems || locked.locked;
  const areas = locked.problems ? problemAreas(locked.problems) : locked.areas;
  const [status, setStatus] = useState("idle");
  const [message, setMessage] = useState("");
  const servedError = Boolean(report.servedError);
  const pricing = usePricingPreview(locked.total > 0 && !servedError);
  const host = report.url ? new URL(report.url).hostname : "your site";
  const checkoutParam = new URLSearchParams(window.location.search).get("checkout");
  const stakes = teaserStakes({ report, locked });
  const counts = locked.problems ? problemCounts(locked.problems) : locked;
  const leftOpen = checkoutLeftOpen(report.fixRequest, checkoutParam);

  async function unlock() {
    setStatus("submitting");
    setMessage("");
    try {
      const outcome = fixPackCheckoutOutcome(await requestFixQuote(report.id, null));
      setStatus(outcome.status);
      setMessage(outcome.message);
      if (outcome.checkoutUrl) window.location.assign(outcome.checkoutUrl);
    } catch (error) {
      const outcome = fixPackCheckoutErrorOutcome(error);
      setStatus(outcome.status);
      setMessage(outcome.message);
    }
  }

  if (newLookOn())
    return (
      <NewTeaser
        checkoutParam={checkoutParam}
        host={host}
        locked={locked}
        message={message}
        pricing={pricing}
        report={report}
        servedError={servedError}
        leftOpen={leftOpen}
        stakes={stakes}
        status={status}
        unlock={unlock}
      />
    );

  return (
    <div className="report-layout teaser-report">
      <header className="report-header">
        <div className="report-header-main">
          <h1>{host}</h1>
          <p className="report-header-meta">
            <span>
              {report.summary?.pagesRendered < report.summary?.pagesScanned
                ? `${plural(report.summary?.pagesScanned || 0, "page")} checked, ${report.summary.pagesRendered} in a real browser`
                : `${plural(report.summary?.pagesScanned || 0, "page")} checked in a real browser`}
            </span>
          </p>
        </div>
        <ScoreRing report={report} />
      </header>
      <ServedErrorNotice report={report} />

      {checkoutParam === "cancelled" && (
        <StatusMessage tone="info">{checkoutReturnNotice("cancelled").text}</StatusMessage>
      )}
      {(checkoutParam === "return" || report.fixRequest) && !leftOpen && (
        <FixRequestStatusPanel fixRequest={report.fixRequest} checkoutReturned={checkoutParam === "return"} />
      )}

      <section className="app-stats report-stats" aria-label="Audit summary">
        <Metric label="Critical" tone="critical" value={counts.critical} />
        <Metric label="Warnings" tone="warning" value={counts.warning} />
        <Metric label="Notices" tone="notice" value={counts.notice} />
        <Metric label="False alarms filtered" tone="good" value={report.summary?.guardedFalsePositives || 0} />
      </section>

      {!servedError && (
        <section className="app-card teaser-card" aria-labelledby="teaser-title">
          <div className="app-card-head">
            <h2 id="teaser-title">
              {locked.total ? (
                <>{`We found ${plural(problems.length, "problem")} on ${host}`}</>
              ) : (
                <>{`We found no problems on ${host}`}</>
              )}
            </h2>
          </div>
          {areas.length > 0 && (
            <ul className="teaser-areas">
              {areas.map((row) => (
                <li key={row.area}>
                  <strong>{row.area}</strong>
                  <span>
                    {[
                      row.critical && `${row.critical} critical`,
                      row.warning && plural(row.warning, "warning"),
                      row.notice && plural(row.notice, "notice")
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {problems.length > 0 && (
            <ol className="teaser-locked" aria-label="Locked problems">
              {problems.slice(0, 8).map((item) => (
                <li key={item.id} className={item.severity}>
                  <span className="teaser-severity">{SEVERITY_LABELS[item.severity] || item.severity}</span>
                  {item.title ? (
                    <span className="teaser-title">{item.title}</span>
                  ) : (
                    <span className="teaser-blur" aria-hidden="true">
                      ████████ ██████ ██ ████ ███████
                    </span>
                  )}
                  <span className="teaser-meta">
                    <span className="teaser-area">{item.area}</span>
                    {item.pages > 1 && (
                      <span className="teaser-area">
                        {forCount(item.pages, "1 page", `${formatCount(item.pages)} pages`)}
                      </span>
                    )}
                    {item.scoreGain > 0 && (
                      <span className="teaser-points">
                        {forCount(item.scoreGain, "+1 pt", `+${item.scoreGain} pts`)}
                      </span>
                    )}
                    {item.clicksAtStake > 0 && (
                      <span className="teaser-points">
                        {forCount(
                          item.clicksAtStake,
                          "1 click/mo at stake",
                          `${formatCount(item.clicksAtStake)} clicks/mo at stake`
                        )}
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ol>
          )}
          {problems.length > 8 && <p className="quiet-note">{`and ${plural(problems.length - 8, "more problem")}.`}</p>}
          {report.storeMarkup && (
            <p className="teaser-gain">
              Your store scores <strong>{report.storeMarkup.score}/100</strong> for AI shopping readiness across{" "}
              {plural(report.storeMarkup.products, "product")}. Unlock to see what holds it back and get ChatGPT and
              Perplexity product feeds.
            </p>
          )}
          {report.rankTracking && (
            <p className="teaser-gain">
              You rank in Google's top 10 for <strong>{report.rankTracking.top10}</strong> of{" "}
              {plural(report.rankTracking.tracked, "tracked keyword")}. Unlock to see which, and who outranks you.
            </p>
          )}
          {report.cruxHistory && (
            <p className="teaser-gain">
              Chrome's real-visitor data rates <strong>{report.cruxHistory.poor}</strong> of your 3 speed measures poor
              {report.cruxHistory.competitors > 0 && (
                <>{`, next to ${plural(report.cruxHistory.competitors, "competitor")}`}</>
              )}
              . Unlock the 40-week history.
            </p>
          )}
          {report.localRankGrid?.points > 0 && (
            <p className="teaser-gain">
              On Google Maps you make the top 3 at <strong>{report.localRankGrid.top3}</strong> of{" "}
              {report.localRankGrid.points} nearby search {forCount(report.localRankGrid.points, "point", "points")}.
              Unlock the grid to see where you drop out, and who takes your spot.
            </p>
          )}
          {report.localDepth?.share !== null && report.localDepth?.share !== undefined && (
            <p className="teaser-gain">
              Your share of the Google Maps top 3 around you is <strong>{report.localDepth.share}%</strong>
              {report.localDepth.askMapsScore !== null && (
                <>
                  {" "}
                  and your profile is <strong>{report.localDepth.askMapsScore}%</strong> ready for Ask Maps
                </>
              )}
              . Unlock to see who takes the rest, point by point.
            </p>
          )}
          {report.multiLocation?.problems > 0 && (
            <p className="teaser-gain">
              <strong>{report.multiLocation.problems}</strong> of your {report.multiLocation.total} Google{" "}
              {forCount(report.multiLocation.total, "listing", "listings")} need work. Unlock to see which, and what to
              fix at each one.
            </p>
          )}
          {report.localDepth?.profileProblems > 0 && (
            <p className="teaser-gain">
              Google flags <strong>{report.localDepth.profileProblems}</strong> of your Business Profiles with a status
              problem that can hide them from Maps. Unlock to see which, and how to fix it.
            </p>
          )}
          {report.localDepth?.changes > 0 && (
            <p className="teaser-gain">Your Google profile changed since the last check. Unlock to see what changed.</p>
          )}
          {report.localSeoPack?.missing > 0 && (
            <p className="teaser-gain">
              Your business is missing from <strong>{report.localSeoPack.missing}</strong>{" "}
              {forCount(report.localSeoPack.missing, "directory", "directories")} that local leaders are listed on
              {report.localSeoPack.reviewTarget && (
                <>
                  , and you need about <strong>{report.localSeoPack.reviewTarget}</strong>{" "}
                  {forCount(report.localSeoPack.reviewTarget, "review", "reviews")} to pass them
                </>
              )}
              . Unlock the checklist with your details filled in.
            </p>
          )}
          {report.rankTracking?.aiOverviews?.shown > 0 && (
            <p className="teaser-gain">
              Google shows an AI Overview for <strong>{report.rankTracking.aiOverviews.shown}</strong> of your keywords
              and cites you in <strong>{report.rankTracking.aiOverviews.cited}</strong>. Unlock to see who it cites
              instead.
            </p>
          )}
          {report.paidAds?.problems +
            report.paidAds?.bidGaps +
            (report.paidAds?.account?.problems || 0) +
            (report.paidAds?.microsoftAccount?.problems || 0) +
            (report.paidAds?.openaiAccount?.problems || 0) >
            0 && (
            <p className="teaser-gain">
              Paid ads: <strong>{plural(report.paidAds.problems, "problem")}</strong> and{" "}
              {plural(report.paidAds.bidGaps, "keyword")} to bid on
              {report.paidAds.account?.wastedCost > 0 && (
                <>{`. ${report.paidAds.account.wastedCost} ${report.paidAds.account.currency} of ad spend went to searches that never convert`}</>
              )}
              {report.paidAds.microsoftAccount?.wastedCost > 0 && (
                <>{`. ${report.paidAds.microsoftAccount.wastedCost} ${report.paidAds.microsoftAccount.currency} of Microsoft Advertising spend went to searches that never convert`}</>
              )}
              {report.paidAds.openaiAccount?.problems > 0 && (
                <>{`. Your ChatGPT ads have ${plural(report.paidAds.openaiAccount.problems, "problem")}`}</>
              )}
              . Unlock the fixes.
            </p>
          )}
          {report.keywordIdeas && (
            <p className="teaser-gain">
              We found {plural(report.keywordIdeas.count, "keyword")} you don't target yet, worth about{" "}
              <strong>{formatCount(report.keywordIdeas.monthly)}</strong> Google{" "}
              {forCount(report.keywordIdeas.monthly, "search", "searches")} a month. Unlock to see them.
            </p>
          )}
          {report.competitorPlaybook && (
            <p className="teaser-gain">
              Competitors cover <strong>{formatCount(report.competitorPlaybook.gaps)}</strong>{" "}
              {forCount(report.competitorPlaybook.gaps, "topic", "topics")} you lack. Unlock your content calendar.
            </p>
          )}
          {report.linkProfile && (
            <p className="teaser-gain">
              Authority <strong>{report.linkProfile.authority}/100</strong> from{" "}
              {plural(report.linkProfile.referringDomains, "referring domain")}
              {report.linkProfile.linkGapCount > 0 && (
                <>
                  {forCount(
                    report.linkProfile.linkGapCount,
                    ". 1 site links to your competitors but not to you",
                    `. ${report.linkProfile.linkGapCount} sites link to your competitors but not to you`
                  )}
                </>
              )}
              {report.linkProfile.backlinkCount > 0 && (
                <>{`. ${plural(report.linkProfile.backlinkCount, "backlink")} found with their anchor text`}</>
              )}
              . Unlock to see which.
            </p>
          )}
          {report.linkOpportunities?.found > 0 && (
            <p className="teaser-gain">
              <strong>{formatCount(report.linkOpportunities.found)}</strong>{" "}
              {report.linkOpportunities.found === 1 ? "site is" : "sites are"} worth asking for a link
              {report.linkOpportunities.multiSignal > 0 && (
                <>{`, ${formatCount(report.linkOpportunities.multiSignal)} of them backed by two signals (they link to your competitors, rank for your keywords or get cited by AI)`}</>
              )}
              . Unlock to see who, why, and the page to pitch.
            </p>
          )}
          {report.postStacks?.keywords > 0 && (
            <p className="teaser-gain">
              <strong>{formatCount(report.postStacks.keywords)}</strong> tracked{" "}
              {report.postStacks.keywords === 1 ? "keyword isn’t" : "keywords aren’t"} in Google’s top 3 yet
              {report.postStacks.nearPageOne > 0 && (
                <>{`, ${formatCount(report.postStacks.nearPageOne)} of them close`}</>
              )}
              . Unlock a ready-to-post stack for each: original LinkedIn, Facebook, Google Doc, Gist, YouTube, Reddit
              and Instagram posts pointing at your page, with live and Google tracking.
            </p>
          )}
        </section>
      )}

      {locked.total > 0 && !servedError && (
        <aside className="paid-panel teaser-unlock" aria-labelledby="teaser-unlock-title">
          <div>
            <p className="beta-eyebrow">Unlock the fixes</p>
            <h3 id="teaser-unlock-title">
              {stakes.lead.kind === "critical" ? (
                <>{`Fix the ${plural(stakes.lead.count, "critical problem")} on ${host}`}</>
              ) : (
                <>{`Fix the ${plural(stakes.lead.count, "problem")} on ${host}`}</>
              )}
            </h3>
            <ul className="teaser-stakes" aria-label="What is at stake">
              {stakes.score && (
                <li>
                  Your score goes from {stakes.score.from} to <strong>{stakes.score.to}</strong> once the top{" "}
                  {plural(stakes.score.fixes, "fix", "fixes")} are in.
                </li>
              )}
              {stakes.clicks > 0 && (
                <li>
                  The affected pages get <strong>{formatCount(stakes.clicks)}</strong> Google{" "}
                  {forCount(stakes.clicks, "click", "clicks")} a month.
                </li>
              )}
              {stakes.topArea && (
                <li>
                  Most of the damage is in <strong>{stakes.topArea.area}</strong>:{" "}
                  {plural(stakes.topArea.count, "problem")}.
                </li>
              )}
              {stakes.pages > 0 && <li>{`${plural(stakes.pages, "page")} need a change.`}</li>}
            </ul>
            <p>
              You get each problem&rsquo;s page, the proof and a fix ready to paste, then a rerun that confirms it
              worked.
            </p>
            <p className="teaser-price">
              {pricing.status === "available" ? (
                <>
                  Fix Pack: <strong>{pricing.displayPrice}</strong> once, for this report.
                </>
              ) : (
                <>Fix Pack: one payment, for this report.</>
              )}{" "}
              Or choose a plan that unlocks every report and checks your site every week.
            </p>
            <EarlyBird offer={report.earlyBird} />
            <p className="quiet-note">We don&rsquo;t guarantee rankings or traffic.</p>
          </div>
          <span className="checkout-action">
            <BusyButton
              className="action-link paid-action"
              disabled={status === "submitting" || !["available", "error"].includes(pricing.status)}
              onClick={unlock}
              type="button"
            >
              {status === "submitting"
                ? "Opening checkout…"
                : stakes.total === 1
                  ? "Unlock the fix"
                  : `Unlock all ${formatCount(stakes.total)} fixes`}
            </BusyButton>
            <Link className="app-button-secondary" to="/beta/billing">
              See plans
            </Link>
            {leftOpen && !message && <small className="checkout-message">{CHECKOUT_LEFT_OPEN}</small>}
            {message && <small className={`checkout-message ${status}`}>{message}</small>}
            {pricing.status === "error" && <small className="checkout-message error">{pricing.message}</small>}
          </span>
        </aside>
      )}
    </div>
  );
}

/** @type {Record<string, string>} the full report's views a link can open by their hash, which a locked report hasn't got */
const FULL_REPORT_VIEWS = { repair: "The Repair board", insights: "Insights", share: "Share and white-label" };

const SEVERITY_WORDS = {
  critical: ["critical", "critical"],
  warning: ["warning", "warnings"],
  notice: ["notice", "notices"]
};

function NewTeaser({
  report,
  locked,
  host,
  stakes,
  pricing,
  status,
  message,
  unlock,
  servedError,
  checkoutParam,
  leftOpen
}) {
  const cardRef = useRememberedHeight(reportHeightsKey(report.id), "locked");
  const score = Number.isFinite(Number(report.score)) ? Number(report.score) : null;
  const gain = stakes.score ? stakes.score.to - stakes.score.from : 0;
  const target = score !== null && gain > 0 ? Math.min(100, score + gain) : null;
  const pages = report.summary?.pagesScanned || 0;
  const problems = locked.problems || locked.locked;
  const counts = { critical: 0, warning: 0, notice: 0 };
  for (const item of problems) counts[item.severity] = (counts[item.severity] || 0) + 1;
  const breakdown = ["critical", "warning", "notice"]
    .filter((key) => counts[key] > 0)
    .map((key) => `${formatCount(counts[key])} ${SEVERITY_WORDS[key][counts[key] === 1 ? 0 : 1]}`)
    .join(" · ");
  const shown = problems.slice(0, 8);
  const askedView = FULL_REPORT_VIEWS[useLocationSelector((location) => location.hash.slice(1))];
  const buttonText =
    status === "submitting"
      ? "Opening checkout…"
      : problems.length === 1
        ? "Unlock the fix"
        : `Unlock all ${formatCount(problems.length)} fixes`;
  return (
    <div className="report-layout teaser-report rnl-teaser">
      <header className="report-header">
        <div className="report-header-main">
          <h1>
            <HostName host={host} />
            {pages > 0 && <span className="rnl-h1-pages"> {plural(pages, "page")}</span>}
          </h1>
          <p className="report-header-meta">
            <span>Checked {report.scannedAt ? longDate(report.scannedAt) : "just now"}</span>
          </p>
        </div>
      </header>
      <ServedErrorNotice report={report} />
      {askedView && !servedError && (
        <StatusMessage tone="info">{`${askedView} needs the full report. It opens once the fixes are unlocked.`}</StatusMessage>
      )}
      {checkoutParam === "cancelled" && (
        <StatusMessage tone="info">{checkoutReturnNotice("cancelled").text}</StatusMessage>
      )}
      {(checkoutParam === "return" || report.fixRequest) && !leftOpen && (
        <FixRequestStatusPanel fixRequest={report.fixRequest} checkoutReturned={checkoutParam === "return"} />
      )}
      {!servedError && (
        <Columns
          main={
            <Panel className="rnl-focal" label="Score and the locked fixes">
              <Card
                className="rnl-hero"
                ref={cardRef}
                title={target ? `Score after the first ${plural(stakes.score.fixes, "fix", "fixes")}` : "Score"}
              >
                <p
                  aria-label={
                    target
                      ? `Score ${score} now, about ${target} after these fixes`
                      : `Score ${score ?? "unknown"} out of 100`
                  }
                  className="rnl-path-figure"
                >
                  <span>{score ?? "—"}</span>
                  {target ? (
                    <>
                      <span aria-hidden="true" className="rnl-arrow">
                        →
                      </span>
                      <strong>{target}</strong>
                    </>
                  ) : (
                    <span className="rnl-out-of">/100</span>
                  )}
                </p>
                <p className="rnl-hero-facts">
                  <span>
                    {locked.total ? (
                      <>
                        <strong>{formatCount(problems.length)}</strong> {problems.length === 1 ? "problem" : "problems"}
                        {breakdown ? `: ${breakdown}` : ""}
                      </>
                    ) : (
                      <>No problems on the pages checked.</>
                    )}
                  </span>
                </p>
                {shown.length > 0 && (
                  <table className="nl-table rnl-issue-table rnl-teaser-table">
                    <caption className="sr-only">Problems found, locked until you unlock the fixes</caption>
                    <thead>
                      <tr>
                        <th scope="col">Problem</th>
                        <th className="rnl-teaser-col" scope="col">
                          Severity
                        </th>
                        <th className="rnl-teaser-col" scope="col">
                          Area
                        </th>
                        <th className="nl-num rnl-teaser-col" scope="col">
                          Pages
                        </th>
                        <th className="nl-num" scope="col">
                          Gain
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {shown.map((item) => (
                        <tr className={item.severity} key={item.id}>
                          <td>
                            {item.title || <span className="rnl-teaser-lock">Locked</span>}
                            <span className="rnl-row-meta">{teaserRowMeta(item)}</span>
                          </td>
                          <td className="rnl-row-sev rnl-teaser-col">
                            <i aria-hidden="true" />
                            {SEVERITY_LABELS[item.severity] || item.severity}
                          </td>
                          <td className="rnl-teaser-col">{item.area || "—"}</td>
                          <td className="nl-num rnl-teaser-col">{"pages" in item ? formatCount(item.pages) : "—"}</td>
                          <td className="nl-num">{item.scoreGain > 0 ? `+${item.scoreGain}` : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {problems.length > shown.length && (
                  <p className="nl-caption">{`and ${plural(problems.length - shown.length, "more problem")}.`}</p>
                )}
              </Card>
            </Panel>
          }
          side={
            locked.total > 0 && (
              <Card fill title="Unlock the fixes">
                <ul className="rnl-teaser-stakes">
                  {target && (
                    <Sentence
                      as="li"
                      text="Your score goes from {0} to {1} once the top {2} are in."
                      values={[score, <strong key="s">{target}</strong>, plural(stakes.score.fixes, "fix", "fixes")]}
                    />
                  )}
                  {stakes.clicks > 0 && (
                    <Sentence
                      as="li"
                      text="The affected pages get {0} Google clicks a month."
                      values={[<strong key="s">{formatCount(stakes.clicks)}</strong>]}
                    />
                  )}
                  {stakes.pages > 0 && <li>{`${plural(stakes.pages, "page")} need a change.`}</li>}
                  <li>Each problem&rsquo;s page, the proof and a fix ready to paste, then a check that it worked.</li>
                </ul>
                <p className="rnl-teaser-price">
                  {pricing.status === "available" ? (
                    <Sentence
                      text="{0} once, for this report."
                      values={[<strong key="s">{wholePrice(pricing.displayPrice)}</strong>]}
                    />
                  ) : (
                    <>One payment, for this report.</>
                  )}
                </p>
                <EarlyBird offer={report.earlyBird} />
                <BusyButton
                  className="app-button rnl-teaser-buy"
                  disabled={status === "submitting" || !["available", "error"].includes(pricing.status)}
                  onClick={unlock}
                  type="button"
                >
                  {buttonText}
                </BusyButton>
                <Link className="rnl-link" to="/beta/billing">
                  Or see plans that unlock every report
                </Link>
                {leftOpen && !message && <small className="checkout-message">{CHECKOUT_LEFT_OPEN}</small>}
                {message && <small className={`checkout-message ${status}`}>{message}</small>}
                {pricing.status === "error" && <small className="checkout-message error">{pricing.message}</small>}
                <p className="nl-caption">We don&rsquo;t guarantee rankings or traffic.</p>
              </Card>
            )
          }
          sideLabel="Unlock the fixes"
        />
      )}
    </div>
  );
}
