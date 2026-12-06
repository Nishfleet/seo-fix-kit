import { useMemo } from "react";
import { guidedSteps } from "../../../shared/fix-apply/site-tools.js";
import { CopyButton } from "../../components/CopyButton.jsx";
import "./WordPressSiteTools.css";

const NAMES = { squarespace: "Squarespace", wix: "the Wix editor", framer: "Framer" };
const WHY = {
  squarespace:
    "Squarespace has no way for apps to change SEO settings, so here is exactly what to click for each page.",
  wix: "Wix only lets apps change blog posts and store products. For other pages, here is exactly what to click.",
  framer: "Framer has no API for page SEO settings, so here is exactly what to click for each page."
};

export default function GuidedSteps({ platform, candidates }) {
  const pages = useMemo(() => guidedSteps(platform, candidates || []), [candidates, platform]);
  if (!pages.length) return null;
  return (
    <details className="cms-edge">
      <summary>
        Step by step in {NAMES[platform]} ({pages.length} page{pages.length === 1 ? "" : "s"})
      </summary>
      <p>{WHY[platform]}</p>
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
