import { forCount } from "../../../shared/for-count.js";

export function ScoreGain({ fix }) {
  const pages = fix.sameIssueCount > 1 ? ` on all ${fix.sameIssueCount} pages` : "";
  return (
    <small
      className="score-gain"
      title={`About +${fix.scoreGain} ${fix.scoreGain === 1 ? "point" : "points"} once fixed${pages}`}
    >
      +{fix.scoreGain} {forCount(fix.scoreGain, "pt", "pts")}
      {pages ? <> · {fix.sameIssueCount} pages</> : ""}
    </small>
  );
}

export function SearchValue({ fix }) {
  const value = fix?.searchValue;
  if (!value || !(value.clicks || value.keyEvents)) return null;
  const parts = [
    value.keyEvents
      ? `${value.keyEvents.toLocaleString("en-US")} ${forCount(value.keyEvents, "conversion", "conversions")}`
      : "",
    value.clicks ? `${value.clicks.toLocaleString("en-US")} ${value.clicks === 1 ? "click" : "clicks"}` : ""
  ].filter(Boolean);
  const where =
    value.scope === "site" ? "across the site" : value.scope === "pages" ? "on these pages" : "on this page";
  return (
    <small className="search-value" title={`In the last 28 days, ${parts.join(" and ")} ${where}`}>
      {parts.join(" · ")}
      {value.scope === "site" ? " · site-wide" : ""}
    </small>
  );
}
