import { useQueries, useQuery } from "@tanstack/react-query";
import { SkeletonRows } from "../../components/AppStates.jsx";
import { highLevelStatusQuery, INTEGRATION_STATUS_QUERIES } from "../../lib/integration-status-queries.js";
import { awaitingFirstAnswer } from "../../lib/queries.js";
import { useNewLook } from "../../lib/new-look.js";
import { Link } from "../../lib/router.jsx";
import { HighLevelCard } from "./HighLevelCard.jsx";
import { IntegrationsShape } from "./IntegrationsCard.jsx";
import { IntegrationsList } from "./IntegrationsList.jsx";

/** @description Developers, Integrations. Waits for every status the tab reads, so its list and cards draw once and no
 * row or card is added above another, or taken away, after the first draw. */
export default function IntegrationsTab() {
  const newLook = useNewLook();
  const statuses = useQueries({ queries: newLook ? INTEGRATION_STATUS_QUERIES : [] });
  const highLevel = useQuery(highLevelStatusQuery);
  if (newLook && statuses.some(awaitingFirstAnswer)) return <IntegrationsShape label="Loading integrations" />;
  if (!newLook && awaitingFirstAnswer(highLevel)) return <SkeletonRows rows={2} label="Loading integrations" />;
  return (
    <>
      {newLook && <IntegrationsList />}
      <HighLevelCard />
      {!newLook && (
        <section className="app-card" aria-labelledby="site-connections-title">
          <div className="app-card-head">
            <div>
              <h2 id="site-connections-title">Site connections</h2>
              <p className="app-card-subtle">Data sources and publishing, set up for each site.</p>
            </div>
          </div>
          <p className="app-card-text">
            Search Console, Analytics, Bing Webmaster Tools and your CMS connect from each site on the{" "}
            <Link className="inline-link sentence-link" to="/beta/sites">
              Sites
            </Link>{" "}
            page. GitHub pull requests connect from a report’s fixes.{" "}
            <a className="inline-link sentence-link" href="/integrations">
              See every integration
            </a>
          </p>
        </section>
      )}
    </>
  );
}
