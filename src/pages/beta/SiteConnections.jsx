import { lazy, Suspense, useState } from "react";
import { SidePanel } from "../../components/SidePanel.jsx";
import { Link } from "../../lib/router.jsx";
import { SkeletonRows } from "../../components/AppStates.jsx";
import { useConnectionStates, useSourceStates } from "../../lib/connection-states.js";
import { hostKey } from "../../lib/format.js";

const GoogleDataCard = lazy(() =>
  import("./GoogleDataCard.jsx").then((module) => ({ default: module.GoogleDataCard }))
);
const AnalyticsSourceCard = lazy(() =>
  import("./AnalyticsSourceCard.jsx").then((module) => ({ default: module.AnalyticsSourceCard }))
);
const AiSearchHistoryCard = lazy(() =>
  import("./AiSearchHistoryCard.jsx").then((module) => ({ default: module.AiSearchHistoryCard }))
);
const LogAnalysisPanel = lazy(() =>
  import("../report/LogAnalysisPanel.jsx").then((module) => ({ default: module.LogAnalysisPanel }))
);
const RealVisitorPanel = lazy(() => import("../report/RealVisitorPanel.jsx"));
const ClarityPanel = lazy(() => import("../report/ClarityPanel.jsx"));
const AiCrawlerPanel = lazy(() => import("../report/AiCrawlerPanel.jsx"));
const AgentDeskPanel = lazy(() => import("../report/AgentDeskPanel.jsx"));
const IntegrationsPanel = lazy(() => import("../report/IntegrationsPanel.jsx"));
const CallRailPanel = lazy(() => import("../report/CallRailPanel.jsx"));
const BigQueryPanel = lazy(() => import("../report/BigQueryPanel.jsx"));
const ChannelsPanel = lazy(() => import("../report/ChannelsPanel.jsx"));
const DeployHooksPanel = lazy(() => import("../report/DeployHooksPanel.jsx"));

function connectionGroups({ host, reportId, siteList, sources, states }) {
  const owned = siteList.length > 0;
  return [
    {
      title: "Traffic and speed",
      rows: [
        owned && {
          key: "google",
          title: "Google data",
          detail: "Search Console and GA4",
          state: sources.google,
          panel: () => <GoogleDataCard sites={siteList} />
        },
        owned && {
          key: "analytics",
          title: "Traffic without GA4",
          detail: "Plausible, Fathom, Matomo, PostHog or Umami",
          state: sources.analytics,
          panel: () => <AnalyticsSourceCard sites={siteList} />
        },
        reportId && {
          key: "speed",
          title: "Your visitors’ speed",
          detail: "Core Web Vitals from real visits",
          state: states.visitors,
          panel: () => <RealVisitorPanel reportId={reportId} />
        },
        reportId && {
          key: "clarity",
          title: "Microsoft Clarity",
          detail: "Pages that frustrate visitors",
          state: states.clarity,
          panel: () => <ClarityPanel reportId={reportId} />
        },
        reportId && {
          key: "logs",
          title: "Server logs",
          detail: "What Googlebot and AI crawlers request",
          state: { label: "Upload a log" },
          panel: () => <LogAnalysisPanel reportId={reportId} />
        },
        {
          key: "callrail",
          title: "CallRail",
          detail: "Phone calls as leads",
          state: states.callrail,
          panel: () => <CallRailPanel />
        }
      ]
    },
    {
      title: "AI visits",
      rows: [
        reportId && {
          key: "crawlers",
          title: "AI crawlers",
          detail: "Every visit from ChatGPT, Claude, Perplexity and Google, plus Bing AI citations",
          state: states.crawlers,
          panel: () => <AiCrawlerPanel reportId={reportId} />
        },
        owned && {
          key: "ai-history",
          title: "AI search history",
          detail: "Search Console and Bing AI exports",
          state: sources.history,
          panel: () => <AiSearchHistoryCard sites={siteList} />
        },
        reportId && {
          key: "agent-desk",
          title: "Agent desk",
          detail: "Let AI agents ask your site directly",
          state: states.desk,
          panel: () => <AgentDeskPanel reportId={reportId} />
        }
      ]
    },
    {
      title: "Send problems to",
      rows: [
        reportId && {
          key: "trackers",
          title: "Issue trackers and Google Sheets",
          detail: "GitHub, GitLab, Linear, Jira and more, or a Sheets and Looker Studio feed",
          state: states.trackers,
          panel: () => <IntegrationsPanel reportId={reportId} />
        }
      ]
    },
    {
      title: "Exports",
      rows: [
        {
          key: "bigquery",
          title: "BigQuery",
          detail: "Audits, rankings and AI answers in your own tables",
          state: states.bigquery,
          panel: () => <BigQueryPanel host={host} />
        }
      ]
    },
    {
      title: "Shops and channels",
      rows: [
        reportId && {
          key: "channels",
          title: "YouTube and marketplaces",
          detail: "Your channel and shop listings, read-only",
          state: states.channels,
          panel: () => <ChannelsPanel reportId={reportId} />
        }
      ]
    },
    {
      title: "After a deploy",
      rows: [
        reportId && {
          key: "deploy",
          title: "Vercel and Netlify",
          detail: "Rerun the audit after each production deploy",
          state: states.deploy,
          panel: () => <DeployHooksPanel reportId={reportId} />
        }
      ]
    }
  ]
    .map((group) => ({ ...group, rows: group.rows.filter((row) => row && !row.state?.hidden) }))
    .filter((group) => group.rows.length);
}

export function SiteConnections({ entry, reportId }) {
  const site = entry.site;
  const verified = Boolean(site && site.status === "verified");
  const host = hostKey(entry.host);
  const siteList = verified ? [site] : [];
  const sources = useSourceStates(host, verified);
  const states = useConnectionStates(reportId, true);
  const [open, setOpen] = useState("");
  const groups = connectionGroups({ host, reportId, siteList, sources, states });
  const current = groups.flatMap((group) => group.rows).find((row) => row.key === open);
  return (
    <div className="site-connections">
      <p className="site-setting-note">
        Connect these once and every audit of {entry.host} uses them. Each one is optional.
      </p>
      {!reportId && <p className="site-setting-note">Run an audit of this site to set up the rest.</p>}
      {!verified && (
        <p className="site-setting-note">
          <Link to="/beta/sites">Add and verify this site</Link> to connect Google data, other analytics and AI search
          history.
        </p>
      )}
      {groups.map((group) => (
        <section className="site-connection-group" aria-label={group.title} key={group.title}>
          <h2>{group.title}</h2>
          <ul>
            {group.rows.map((row) => (
              <li key={row.key}>
                <button className="site-connection-row" onClick={() => setOpen(row.key)} type="button">
                  <strong>{row.title}</strong>
                  <span className="site-source-detail">{row.detail}</span>
                  {row.state && (
                    <span className={`site-source-state${row.state.on ? " on" : ""}`}>{row.state.label}</span>
                  )}
                  <span aria-hidden="true" className="site-connection-chevron" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {current && (
        <SidePanel className="site-connection-panel" onClose={() => setOpen("")} title={current.title}>
          <Suspense fallback={<SkeletonRows rows={3} label={`Loading ${current.title}`} />}>{current.panel()}</Suspense>
        </SidePanel>
      )}
    </div>
  );
}
