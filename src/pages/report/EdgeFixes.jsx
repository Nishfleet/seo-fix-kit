import { useMemo, useState } from "react";
import { agentLinks, edgeFixMap, edgeSnippetScript, edgeWorkerScript } from "../../../shared/fix-apply/edge.js";
import { CodeBlock } from "../../components/CodeBlock.jsx";
import { CopyButton } from "../../components/CopyButton.jsx";

function download(filename, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/javascript" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function EdgeFixes({ candidates, siteHost, agentFiles }) {
  const [mode, setMode] = useState("worker");
  const code = useMemo(() => {
    const options = {
      siteHost,
      generatedAt: new Date().toISOString().slice(0, 10),
      links: agentLinks(agentFiles || {})
    };
    return mode === "worker" ? edgeWorkerScript(candidates, options) : edgeSnippetScript(candidates, options);
  }, [agentFiles, candidates, mode, siteHost]);
  const shipped = useMemo(() => edgeFixMap(candidates || [], siteHost).count, [candidates, siteHost]);
  if (!shipped) return null;
  return (
    <details className="cms-edge">
      <summary>
        {`No CMS access? Ship the ${shipped} ${shipped === 1 ? "fix that lives" : "fixes that live"} in your pages’ HTML at the edge instead`}
      </summary>
      <div className="severity-filter" role="group" aria-label="How to ship the fixes">
        <button aria-pressed={mode === "worker"} onClick={() => setMode("worker")} type="button">
          Cloudflare Worker
        </button>
        <button aria-pressed={mode === "snippet"} onClick={() => setMode("snippet")} type="button">
          Script tag
        </button>
      </div>
      {mode === "worker" ? (
        <p>
          If your site runs through Cloudflare, create a Worker, paste this in, and add the route {siteHost}/*. Search
          engines and AI crawlers get the fixed titles, descriptions, canonicals and structured data in the HTML, with
          no change to your site. AI agents that ask for Markdown get each page as Markdown, and the homepage tells them
          where your sitemap is. Download a fresh copy after each audit.
        </p>
      ) : (
        <p>
          Paste this before &lt;/head&gt; on every page, for example in your tag manager or theme header. Google reads
          the fixes once it renders the page, but AI crawlers don’t run JavaScript, so use the Worker where you can.
        </p>
      )}
      <CodeBlock code={code} />
      <p className="cms-edge-actions">
        <CopyButton label="Copy" value={code} />
        {mode === "worker" && (
          <button className="action-link" onClick={() => download("seo-fix-kit-edge-worker.js", code)} type="button">
            Download worker.js
          </button>
        )}
      </p>
    </details>
  );
}
