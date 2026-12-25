import { useQuery } from "@tanstack/react-query";
import { lazy, Suspense, useId } from "react";
import { queryKeys } from "../../lib/queries.js";
import { fixKitDownloadUrl, loadFixKit } from "../../lib/requests.js";
import { DownloadLink } from "../../components/DownloadLink.jsx";

const GitLabMergeRequest = lazy(() => import("./GitLabMergeRequest.jsx"));
const GitHubPullRequest = lazy(() =>
  import("./GitHubPullRequest.jsx").then((module) => ({ default: module.GitHubPullRequest }))
);

const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

function fixKitItems(manifest = {}) {
  const files = manifest.files || [];
  const items = [`Every fix in one checklist: ${plural(manifest.problems || 0, "fix", "fixes")}, most important first`];
  if (manifest.codeFiles) items.push(`Ready-to-paste code for ${plural(manifest.codeFiles, "page", "pages")}`);
  const rootFiles = ["robots.txt", "robots-additions.txt", "sitemap.xml", "llms.txt"].filter((file) =>
    files.includes(file)
  );
  if (rootFiles.length) items.push(`Site files made for you: ${rootFiles.join(", ")}`);
  if (manifest.brokenLinks)
    items.push(`${plural(manifest.brokenLinks, "broken link", "broken links")} listed with the page each one is on`);
  if (files.includes("AI-PROMPT.txt"))
    items.push("An AI prompt that works through every fix in ChatGPT, Claude or Cursor");
  items.push("A spreadsheet of the fixes for Jira, Trello, Asana or Linear");
  return items;
}

const useFixKit = (reportId) =>
  useQuery({ queryKey: queryKeys.fixKit(reportId), queryFn: () => loadFixKit(reportId), enabled: Boolean(reportId) });

export function FixKitIncludes({ reportId }) {
  const { data } = useFixKit(reportId);
  if (!data?.manifest || data.unlocked) return null;
  return (
    <div className="fix-kit-includes">
      <p className="fix-kit-label">Download with the Fix Pack</p>
      <ul>
        {fixKitItems(data.manifest).map((item) => (
          <li key={item}>{item}</li>
        ))}
        <li>One-click apply into WordPress, Ghost, Contentful and other CMSs, with preview and undo</li>
      </ul>
    </div>
  );
}

export function FixKitDownload({ reportId }) {
  const { data } = useFixKit(reportId);
  if (!data?.unlocked || !data.manifest) return null;
  return (
    <section className="fix-kit-download" aria-label="Fix files">
      <div>
        <p className="beta-eyebrow">Your fix files</p>
        <h2>Everything you need to ship the fixes</h2>
        <ul>
          {fixKitItems(data.manifest).map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
      <DownloadLink className="app-button" href={fixKitDownloadUrl(reportId)}>
        Download fix files (.zip)
      </DownloadLink>
      <Suspense fallback={null}>
        <GitHubPullRequest reportId={reportId} />
        <GitLabMergeRequest reportId={reportId} />
      </Suspense>
    </section>
  );
}

/** @param {{ reportId: string }} props */
export function FixKitCodeHosts({ reportId }) {
  const { data } = useFixKit(reportId);
  const headingId = useId();
  if (!data?.unlocked || !data.manifest) return null;
  return (
    <section className="fix-kit-code-hosts" aria-labelledby={headingId}>
      <div className="section-heading">
        <div>
          <h2 id={headingId}>Get the fixes as a pull request</h2>
          <p>
            Connect GitHub or GitLab, pick the repository, and every code fix arrives as one pull request. Nothing
            changes on your site until you review and merge it.
          </p>
        </div>
      </div>
      <div className="fix-kit-code-host-list">
        <Suspense fallback={null}>
          <GitHubPullRequest reportId={reportId} />
          <GitLabMergeRequest offerConnect reportId={reportId} />
        </Suspense>
      </div>
    </section>
  );
}
