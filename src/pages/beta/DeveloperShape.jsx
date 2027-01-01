import { SkeletonRows } from "../../components/AppStates.jsx";
import { TabStrip } from "../../components/AuditStates.jsx";
import { GhostView } from "../../components/GhostView.jsx";
import { HelpLink } from "../../components/HelpLink.jsx";
import { DEVELOPER_TABS, developerTabFromPath } from "../../lib/developer-tabs.js";

export function ApiKeysHead() {
  return (
    <div className="app-card-head">
      <div>
        <h2 id="api-keys-title">
          API keys <HelpLink article="api-keys" label="API keys" />
        </h2>
        <p className="app-card-subtle">
          Run audits and read results from your own code or an AI agent. Each API or MCP call uses one unit; cap a key
          to keep a script within budget.
        </p>
      </div>
    </div>
  );
}

const bar = (width) => <span className="nl-loading-bar" style={{ width }} />;

/** @param {{ pathname: string, label: string }} props the Developers page before its code arrives: the tab row, then the
 *   open tab's settings section, title on the left and contents on the right */
export function DeveloperShape({ pathname, label }) {
  const tab = developerTabFromPath(pathname);
  return (
    <>
      <TabStrip
        className="settings-tabs"
        current={DEVELOPER_TABS.find(([key]) => key === tab)[1]}
        labels={DEVELOPER_TABS.map(([, name]) => name)}
      />
      <GhostView label={label}>
        <div className="settings-panel">
          {tab === "keys" ? (
            <section className="app-card">
              <ApiKeysHead />
              <div className="developer-key-bar">
                <span className="app-progress-label" />
                <button className="app-button" tabIndex={-1} type="button">
                  Create API key
                </button>
              </div>
              <SkeletonRows rows={2} />
            </section>
          ) : (
            <section className="app-card nl-skel-section">
              <div className="app-card-head">
                <span className="nl-loading-bar nl-skel-head" />
              </div>
              <div className="nl-loading">
                {bar("72%")}
                {bar("54%")}
              </div>
            </section>
          )}
        </div>
      </GhostView>
    </>
  );
}
