import { lazy, Suspense } from "react";
import { Link } from "../../lib/router.jsx";
import { useConnectionStates } from "../../lib/connection-states.js";
import { sitePath } from "../../lib/site-paths.js";

const RealVisitorPanel = lazy(() => import("./RealVisitorPanel.jsx"));
const ClarityPanel = lazy(() => import("./ClarityPanel.jsx"));
const AiCrawlerPanel = lazy(() => import("./AiCrawlerPanel.jsx"));
const AgentDeskPanel = lazy(() => import("./AgentDeskPanel.jsx"));
const IntegrationsPanel = lazy(() => import("./IntegrationsPanel.jsx"));
const ChannelsPanel = lazy(() => import("./ChannelsPanel.jsx"));
const DeployHooksPanel = lazy(() => import("./DeployHooksPanel.jsx"));

function returnedFromConnect() {
  if (typeof window === "undefined") return false;
  return new URL(window.location.href).searchParams.has("channel");
}

export default function ReportConnections({ reportId, host }) {
  const states = useConnectionStates(reportId, true);
  const arrived = returnedFromConnect();
  const on = (state) => Boolean(state?.on);
  return (
    <>
      <Suspense fallback={null}>
        {on(states.visitors) && <RealVisitorPanel reportId={reportId} />}
        {on(states.clarity) && <ClarityPanel reportId={reportId} />}
        {on(states.crawlers) && <AiCrawlerPanel reportId={reportId} />}
        {on(states.desk) && <AgentDeskPanel reportId={reportId} />}
        {(on(states.trackers) || arrived) && <IntegrationsPanel reportId={reportId} />}
        {(on(states.channels) || arrived) && <ChannelsPanel reportId={reportId} />}
        {on(states.deploy) && <DeployHooksPanel reportId={reportId} />}
      </Suspense>
      {host && (
        <p className="report-connections-link">
          Server logs, Clarity, AI crawlers, issue trackers and other connections are set up once per site.{" "}
          <Link to={`${sitePath(host)}#connections`}>Open this site’s connections →</Link>
        </p>
      )}
    </>
  );
}
