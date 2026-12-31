import { lazy, Suspense, useState } from "react";
import { SidePanel } from "../../components/SidePanel.jsx";
import { Link } from "../../lib/router.jsx";
import { SkeletonRows } from "../../components/AppStates.jsx";
import { useConnectionStates, useSourceStates } from "../../lib/connection-states.js";
import { useNewLook } from "../../lib/new-look.js";
import { Icon } from "../../components/Icon.jsx";
import { StatusLabel } from "../../components/look/Look.jsx";
import { GhostView } from "../../components/GhostView.jsx";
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
          icon: "search",
          gives: "Your real searches, clicks and conversions, so the most valuable fixes come first",
          blurb: (
            <>
              Pulls your real queries, clicks and conversions into every audit, so the fixes behind your best pages come
              first. Read-only.{" "}
              <a href="/docs/search-console-numbers" target="_blank" rel="noopener">
                Why numbers can differ from Google
              </a>
            </>
          ),
          title: "Google data",
          detail: "Search Console and GA4",
          state: sources.google,
          panel: () => <GoogleDataCard sites={siteList} />
        },
        owned && {
          key: "analytics",
          icon: "pulse",
          gives: "Real search visits from Plausible, Fathom, Matomo, PostHog or Umami, instead of GA4",
          blurb:
            "Use Plausible, Fathom, Matomo, PostHog or Umami instead of GA4. Audits then rank fixes by real search visits.",
          title: "Traffic without GA4",
          detail: "Plausible, Fathom, Matomo, PostHog or Umami",
          state: sources.analytics,
          panel: () => <AnalyticsSourceCard sites={siteList} />
        },
        reportId && {
          key: "speed",
          icon: "browser",
          gives: "Core Web Vitals and visits from AI answers, measured in your visitors’ browsers",
          blurb:
            "One script tag measures Core Web Vitals in your visitors’ browsers. It also counts visits from ChatGPT, Perplexity and other AI answers, with no cookies.",
          title: "Your visitors’ speed",
          detail: "Core Web Vitals from real visits",
          state: states.visitors,
          panel: () => <RealVisitorPanel reportId={reportId} />
        },
        reportId && {
          key: "clarity",
          icon: "people",
          gives: "The pages that frustrate your visitors, imported every day",
          blurb: "Imports your Clarity numbers once a day. You see which pages frustrate visitors, without recordings.",
          title: "Microsoft Clarity",
          detail: "Pages that frustrate visitors",
          state: states.clarity,
          panel: () => <ClarityPanel reportId={reportId} />
        },
        reportId && {
          key: "logs",
          icon: "file",
          gives: "What Googlebot and AI crawlers really request from your server",
          blurb: "Upload an access log to see what Googlebot and AI crawlers really request. The log is not stored.",
          title: "Server logs",
          detail: "What Googlebot and AI crawlers request",
          state: { label: "Not connected" },
          panel: () => <LogAnalysisPanel reportId={reportId} />
        },
        {
          key: "callrail",
          icon: "message",
          gives: "Phone calls counted as leads for each landing page",
          blurb:
            "Imports how many calls each landing page brought in each day. Only counts, never phone numbers or names.",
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
          icon: "sparkle",
          gives: "Every visit from ChatGPT, Claude, Perplexity and Google, plus Bing AI citations",
          blurb:
            "A few lines at your edge or in WordPress log every AI crawler visit, with the page and status. You can also upload a Bing AI Performance export.",
          title: "AI crawlers",
          detail: "Every visit from ChatGPT, Claude, Perplexity and Google, plus Bing AI citations",
          state: states.crawlers,
          panel: () => <AiCrawlerPanel reportId={reportId} />
        },
        owned && {
          key: "ai-history",
          icon: "queue",
          gives: "Search Console and Bing AI days, kept after Google drops them at 16 months",
          blurb: "Import Search Console and Bing AI exports. Each day is kept after Google drops it at 16 months.",
          title: "AI search history",
          detail: "Search Console and Bing AI exports",
          state: sources.history,
          panel: () => <AiSearchHistoryCard sites={siteList} />
        },
        reportId && {
          key: "agent-desk",
          icon: "help",
          gives: "AI agents get answers only from your own pages, and you see each question",
          blurb:
            "An MCP server and /ask endpoint answer AI agents only from your own pages. Every question they ask shows up here.",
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
          icon: "check",
          gives: "Critical problems and fixes in GitHub, Linear, Jira and more, or a Sheets feed",
          blurb:
            "Send each critical problem and warning to your issue tracker with the fix and a link back. Or get a private feed for Google Sheets and Looker Studio.",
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
          icon: "code",
          gives: "Audits, rankings and AI answers in your own tables",
          blurb:
            "Adds new audits, rankings and AI answers to tables in your own Google Cloud project every day. Query them or chart them in Looker Studio.",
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
          icon: "card",
          gives: "Read-only checks on the YouTube channel and shops you own",
          blurb: "Read-only checks on the YouTube channel and shops you own. Disconnect any time.",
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
          icon: "arrowRight",
          gives: "A fresh audit after each Vercel or Netlify production deploy",
          blurb:
            "When Vercel or Netlify finishes a production deploy, we rerun this site’s audit. The score change and new problems go to your alert channels.",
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

const RECOMMENDED = ["google", "speed", "crawlers"];
const NEEDS_ACTION = ["Pick a property", "Reconnect"];
const NEW_GROUP_TITLES = {
  "Send problems to": "Alerts and exports",
  Exports: "Alerts and exports",
  "Shops and channels": "Traffic and speed",
  "After a deploy": "Alerts and exports"
};

/** @param {{ on?: boolean, label: string } | null | undefined} state */
function stateTone(state) {
  if (state?.on) return "good";
  return state && NEEDS_ACTION.includes(state.label) ? "warning" : "";
}

/** @description The new look's order: the one or two connections worth setting up first, then the rest in three groups. */
function rankedGroups(groups) {
  const rows = groups.flatMap((group) => group.rows);
  const recommended = RECOMMENDED.map((key) => rows.find((row) => row.key === key))
    .filter((row) => row?.state && !row.state.on && row.state.label !== "Paid plans")
    .slice(0, 2);
  const byTitle = new Map();
  for (const group of groups) {
    const title = NEW_GROUP_TITLES[group.title] || group.title;
    const rest = group.rows.filter((row) => !recommended.includes(row));
    if (rest.length) byTitle.set(title, [...(byTitle.get(title) || []), ...rest]);
  }
  const ranked = [...byTitle].map(([title, list]) => ({ title, recommended: false, rows: list }));
  return recommended.length ? [{ title: "Recommended", recommended: true, rows: recommended }, ...ranked] : ranked;
}

/** @param {{ row: any, recommended?: boolean }} props */
function ConnectionMark({ row, recommended }) {
  const tone = stateTone(row.state);
  return (
    <span
      aria-hidden="true"
      className="integrations-mark site-connection-mark"
      data-recommended={recommended || undefined}
      data-tone={tone || undefined}
    >
      <Icon name={row.icon} size={18} />
    </span>
  );
}

/** @param {{ row: any, recommended?: boolean }} props */
function RankedRow({ row, recommended }) {
  const tone = stateTone(row.state);
  const paid = row.state?.label === "Paid plans";
  return (
    <>
      <ConnectionMark recommended={recommended} row={row} />
      <span className="site-connection-text">
        <strong>{row.title}</strong>
        <span className="site-source-detail">{row.gives}</span>
      </span>
      {row.state &&
        (tone || paid ? (
          <StatusLabel className="site-source-state" tone={tone || "neutral"}>
            {row.state.label}
          </StatusLabel>
        ) : (
          <span className="site-source-state visually-hidden">{row.state.label}</span>
        ))}
      {recommended && <span className="app-button site-connection-action">Set up</span>}
    </>
  );
}

const notYetConnected = (group) => ({
  ...group,
  rows: group.rows.map((row) => ({ ...row, state: { label: "Not connected" } }))
});

/** @param {{ groups: any[], newLook: boolean, open?: string, onOpen?: (key: string) => void }} props */
function ConnectionGroups({ groups, newLook, open = "", onOpen }) {
  return groups.map((group) => (
    <section
      aria-label={group.title}
      className="site-connection-group"
      data-recommended={group.recommended || undefined}
      key={group.title}
    >
      <h2>{group.title}</h2>
      <ul>
        {group.rows.map((row) => (
          <li key={row.key}>
            <button
              aria-current={open === row.key ? "true" : undefined}
              className="site-connection-row"
              onClick={() => onOpen?.(row.key)}
              type="button"
            >
              {newLook ? (
                <RankedRow recommended={group.recommended} row={row} />
              ) : (
                <>
                  <strong>{row.title}</strong>
                  <span className="site-source-detail">{row.detail}</span>
                  {row.state && (
                    <span className={`site-source-state${row.state.on ? " on" : ""}`}>{row.state.label}</span>
                  )}
                </>
              )}
              <span aria-hidden="true" className="site-connection-chevron" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  ));
}

export function SiteConnections({ entry, reportId }) {
  const newLook = useNewLook();
  const site = entry.site;
  const verified = Boolean(site && site.status === "verified");
  const host = hostKey(entry.host);
  const siteList = verified ? [site] : [];
  const sources = useSourceStates(host, verified);
  const states = useConnectionStates(reportId, true);
  const [open, setOpen] = useState("");
  const loading = sources.pending || states.pending;
  const listed = connectionGroups({ host, reportId, siteList, sources, states });
  const groups = newLook ? rankedGroups(listed) : listed.map((group) => ({ ...group, recommended: false }));
  const current = groups.flatMap((group) => group.rows).find((row) => row.key === open);
  const shape = () => {
    const unanswered = connectionGroups({ host, reportId, siteList, sources: {}, states: {} });
    return rankedGroups(unanswered.map(notYetConnected));
  };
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
      {!loading ? (
        <ConnectionGroups groups={groups} newLook={newLook} onOpen={setOpen} open={open} />
      ) : newLook ? (
        <GhostView label="Loading connections">
          <div className="site-connections">
            <ConnectionGroups groups={shape()} newLook />
          </div>
        </GhostView>
      ) : (
        <SkeletonRows rows={6} label="Loading connections" />
      )}
      {current && (
        <SidePanel className="site-connection-panel" onClose={() => setOpen("")} title={current.title}>
          <p className="site-connection-blurb">{current.blurb}</p>
          <Suspense fallback={<SkeletonRows rows={3} label={`Loading ${current.title}`} />}>{current.panel()}</Suspense>
        </SidePanel>
      )}
    </div>
  );
}
