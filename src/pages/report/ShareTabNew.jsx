import { useQuery } from "@tanstack/react-query";
import { lazy, Suspense, useState } from "react";
import { useLocationSelector } from "../../lib/router-hooks.js";
import { useUrlState } from "../../lib/use-url-state.js";
import { ShareViewShape } from "../../components/AuditStates.jsx";
import { Icon } from "../../components/Icon.jsx";
import { StatusLabel } from "../../components/look/Look.jsx";
import { SidePanel } from "../../components/SidePanel.jsx";
import { awaitingFirstAnswer } from "../../lib/queries.js";
import { ClientReportPanel } from "./ClientReportPanel.jsx";
import { agencyProposalsQuery, clientSummaryQuery, clientToolsQuery, scoreBadgeQuery } from "./report-view-queries.js";
import { ScoreBadgePanel } from "./ScoreBadgePanel.jsx";
import { SHARE_PANELS } from "../../lib/share-panels.js";
import "./share-tab-new.css";

const SummaryCard = lazy(() => import("./AgencyKitPanel.jsx").then((m) => ({ default: m.SummaryCard })));
const ProposalCard = lazy(() => import("./AgencyKitPanel.jsx").then((m) => ({ default: m.ProposalCard })));
const PeerCard = lazy(() => import("./AgencyKitPanel.jsx").then((m) => ({ default: m.PeerCard })));

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

function useRowStates(report) {
  const tools = useQuery(clientToolsQuery(report.id));
  const summary = useQuery(clientSummaryQuery(report.id));
  const proposals = useQuery({ ...agencyProposalsQuery(), enabled: tools.data?.agencyActive === true });
  const badge = useQuery(scoreBadgeQuery(report.id));
  const unlocked = tools.data?.unlocked !== false;
  const branding = tools.data?.branding || {};
  const domains = tools.data?.domains || [];
  const verified = domains.find((domain) => domain.status === "verified");
  const mine = (proposals.data?.proposals || []).filter((proposal) => proposal.reportId === report.id);
  const opened = mine.filter((proposal) => proposal.firstViewedAt).length;
  return {
    loading:
      [tools, summary, badge].some(awaitingFirstAnswer) ||
      (tools.data?.agencyActive === true && awaitingFirstAnswer(proposals)),
    summary: !summary.data
      ? ""
      : summary.data.summary
        ? summary.data.published
          ? "Published"
          : "Draft"
        : "Not written yet",
    proposal: !tools.data
      ? ""
      : !tools.data.agencyActive
        ? "Comes with Agency Workspace"
        : !proposals.data
          ? ""
          : mine.length
            ? `${plural(mine.length, "proposal")}${opened ? `, ${opened} opened` : ""}`
            : "None yet",
    branding: !tools.data
      ? ""
      : !unlocked
        ? "Comes with Agency Workspace"
        : branding.agencyName && branding.agencyName !== "SEO Fix Kit"
          ? branding.agencyName
          : "Not set up",
    domain: !tools.data
      ? ""
      : verified
        ? verified.domain
        : domains.length
          ? `${domains[0].domain}, not verified`
          : "None",
    badge: !badge.data ? "" : badge.data.badge ? "On" : "Off",
    domainOff: tools.data?.domainsEnabled === false,
    tones: {
      summary: summary.data?.summary ? (summary.data.published ? "good" : "warning") : "neutral",
      proposal: tools.data?.agencyActive && mine.length ? "good" : "neutral",
      branding: unlocked && branding.agencyName && branding.agencyName !== "SEO Fix Kit" ? "good" : "neutral",
      domain: verified ? "good" : domains.length ? "warning" : "neutral",
      badge: badge.data?.badge ? "good" : "neutral"
    }
  };
}

const ROWS = [
  { key: "summary", title: SHARE_PANELS.summary, text: "Wins and next steps in your client’s language", wide: false },
  { key: "proposal", title: SHARE_PANELS.proposal, text: "A priced plan your client can open and book", wide: true },
  { key: "branding", title: SHARE_PANELS.branding, text: "Your name, logo and colours on links and PDFs", wide: false },
  { key: "domain", title: SHARE_PANELS.domain, text: "Send links from your own address", wide: false },
  { key: "badge", title: SHARE_PANELS.badge, text: "A live score badge and public score page", wide: false }
];

const ROW_KEYS = ROWS.map((row) => row.key);

function panelBody(key, report) {
  if (key === "summary")
    return (
      <>
        <SummaryCard nl reportId={report.id} />
        <PeerCard nl reportId={report.id} />
      </>
    );
  if (key === "proposal") return <ProposalCard nl report={report} />;
  if (key === "branding") return <ClientReportPanel report={report} view="branding" />;
  if (key === "domain") return <ClientReportPanel report={report} view="domain" />;
  return <ScoreBadgePanel report={report} />;
}

export default function ShareTabNew({ report, focusCreateLink = 0 }) {
  const askedForSummary = useLocationSelector((location) => location.hash === "#client-summary");
  const [picked, setPicked] = useUrlState("panel", "", { values: ROW_KEYS });
  const [fromHash, setFromHash] = useState(askedForSummary);
  const [summaryAsked, setSummaryAsked] = useState(askedForSummary);
  if (askedForSummary !== summaryAsked) {
    setSummaryAsked(askedForSummary);
    if (askedForSummary) setFromHash(true);
  }
  const open = picked || (fromHash ? "summary" : "");
  const close = () => {
    setFromHash(false);
    setPicked("");
  };
  const states = useRowStates(report);
  const row = ROWS.find((item) => item.key === open);
  if (states.loading) return <ShareViewShape label="Loading sharing options" />;
  return (
    <div className="share-nl">
      <section aria-labelledby="share-nl-send-title" className="share-nl-send">
        <h2 id="share-nl-send-title">Send this report to a client</h2>
        <p className="share-nl-lede">A link and PDF your client can open without an account.</p>
        <ClientReportPanel focusCreateLink={focusCreateLink} report={report} view="send" />
      </section>
      <section aria-labelledby="share-nl-more-title" className="share-nl-more">
        <h2 id="share-nl-more-title">More ways to share</h2>
        <ul className="share-nl-rows">
          {ROWS.filter((item) => !(item.key === "domain" && states.domainOff)).map((item) => (
            <li key={item.key}>
              <button className="share-nl-row" onClick={() => setPicked(item.key)} type="button">
                <span className="share-nl-row-main">
                  <span className="share-nl-row-title">{item.title}</span>
                  <span className="share-nl-row-text">{item.text}</span>
                </span>
                <StatusLabel className="share-nl-row-state" tone={states.tones[item.key]}>
                  {states[item.key]}
                </StatusLabel>
                <Icon name="chevron" size={16} />
              </button>
            </li>
          ))}
        </ul>
      </section>
      {row && (
        <SidePanel
          className={`akit-nl share-nl-panel${row.wide ? " share-nl-panel-wide" : ""}`}
          onClose={close}
          title={row.title}
        >
          <Suspense fallback={null}>{panelBody(row.key, report)}</Suspense>
        </SidePanel>
      )}
    </div>
  );
}
