import { PROVIDER_LABELS } from "../../../shared/ai-visibility.js";
import "./ai-app-searches.css";

const engineList = (keys) => keys.map((key) => PROVIDER_LABELS[key] || key).join(", ");

function PageRow({ page }) {
  return (
    <li>
      <a href={page.url} rel="noopener noreferrer" target="_blank">
        {page.title || page.url}
      </a>
      <span className="app-card-subtle">
        {" "}
        {page.name ? `${page.name} · ` : ""}read for “{page.prompts[0]}”
        {page.prompts.length > 1 ? ` and ${page.prompts.length - 1} more` : ""} · {engineList(page.engines)}
      </span>
    </li>
  );
}

export default function AiAppSearches({ searches = [], retrieved = null, brands = null }) {
  const own = retrieved?.own || [];
  const rivals = retrieved?.rivals || [];
  const untracked = (brands || []).filter((row) => !row.tracked).slice(0, 8);
  if (!searches.length && !own.length && !rivals.length && !untracked.length) return null;
  return (
    <section className="aiv-depth-block aiv-app-searches">
      <h3>What the ChatGPT app did behind its answers</h3>
      {own.length > 0 && (
        <>
          <h4>Your pages it read but didn't cite</h4>
          <p className="app-card-subtle">
            The app found these pages and picked other sources. Make the answer easy to quote near the top of each one.
          </p>
          <ul>
            {own.map((page) => (
              <PageRow key={page.url} page={page} />
            ))}
          </ul>
        </>
      )}
      {rivals.length > 0 && (
        <>
          <h4>Competitor pages it read but didn't cite</h4>
          <ul>
            {rivals.map((page) => (
              <PageRow key={page.url} page={page} />
            ))}
          </ul>
        </>
      )}
      {searches.length > 0 && (
        <>
          <h4>Searches it ran</h4>
          <ul className="aiv-app-search-list">
            {searches.map((row) => (
              <li key={row.prompt}>
                <strong>“{row.prompt}”</strong>
                <p>{row.searches.join(" · ")}</p>
              </li>
            ))}
          </ul>
        </>
      )}
      {untracked.length > 0 && (
        <p>
          Brands it named that you don't track: {untracked.map((row) => `${row.name} (${row.answers})`).join(", ")}. Add
          the ones you compete with as competitors.
        </p>
      )}
    </section>
  );
}
