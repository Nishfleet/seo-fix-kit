import { useMemo } from "react";
import { guidedSteps } from "../../../shared/fix-apply/site-tools.js";
import { CopyButton } from "../../components/CopyButton.jsx";
import "./WordPressSiteTools.css";

const NAMES = { squarespace: "Squarespace", wix: "the Wix editor" };

export default function GuidedSteps({ platform, candidates }) {
  const pages = useMemo(() => guidedSteps(platform, candidates || []), [candidates, platform]);
  if (!pages.length) return null;
  return (
    <details className="cms-edge">
      <summary>
        Step by step in {NAMES[platform]} ({pages.length} page{pages.length === 1 ? "" : "s"})
      </summary>
      <p>
        {platform === "squarespace"
          ? "Squarespace has no way for apps to change SEO settings, so here is exactly what to click for each page."
          : "Wix only lets apps change blog posts and store products. For other pages, here is exactly what to click."}
      </p>
      <ol className="cms-site-list">
        {pages.map((page) => (
          <li key={page.pageUrl}>
            <strong>{page.path}</strong>
            <ol>
              {page.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            {page.code && <CopyButton label="Copy structured data" value={page.code} />}
          </li>
        ))}
      </ol>
    </details>
  );
}
