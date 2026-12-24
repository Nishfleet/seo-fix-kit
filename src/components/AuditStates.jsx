import { useNewLook } from "../lib/new-look.js";
import { SkeletonRows } from "./AppStates.jsx";

const bar = (className, key) => <span aria-hidden="true" className={`nl-loading-bar ${className}`} key={key} />;
const bars = (count, className) => Array.from({ length: count }, (_, index) => bar(className, index));

/** @param {{ label: string }} props */
function ReportSkeleton({ label }) {
  return (
    <div aria-busy="true" aria-label={label} className="nl-skel-report" role="status">
      {bar("nl-skel-title")}
      {bar("nl-skel-meta")}
      <div className="nl-cols nl-skel-cols">
        <div className="nl-card nl-skel-card">
          {bar("nl-skel-head")}
          {bar("nl-skel-big")}
          {bar("nl-skel-meter")}
          {bars(3, "nl-skel-line")}
        </div>
        <div className="nl-card nl-skel-card">
          {bar("nl-skel-head")}
          {bars(5, "nl-skel-line")}
        </div>
      </div>
      <div className="nl-skel-tabs">{bars(4, "nl-skel-tab")}</div>
      <div className="nl-skel-rows">{bars(6, "nl-skel-row")}</div>
    </div>
  );
}

/** @param {{ message?: import("react").ReactNode, page?: boolean, shape?: "report" }} props */
export function LoadingAuditState({ message, page = false, shape }) {
  const newLook = useNewLook();
  if (page && newLook && shape === "report")
    return <ReportSkeleton label={String(message || "Loading").replace(/…$/, "")} />;
  if (page && newLook)
    return (
      <div className="app-page" aria-busy="true">
        <SkeletonRows label={String(message || "Loading").replace(/…$/, "")} rows={4} />
      </div>
    );
  return (
    <div className="loading-state">
      <div className="scan-orbit" aria-hidden="true" />
      <div>
        {!page && <p className="beta-eyebrow">Running audit</p>}
        <h2>{message || "Loading your pages in a browser…"}</h2>
        {!page && <p>Small sites finish quickly. Large or JavaScript-heavy sites take longer.</p>}
      </div>
    </div>
  );
}

/** @param {{
 *   message: import("react").ReactNode,
 *   title?: import("react").ReactNode,
 *   hint?: import("react").ReactNode,
 *   children?: import("react").ReactNode
 * }} props
 */
export function ErrorAuditState({
  message,
  title = "Audit didn’t finish",
  hint = "Check the URL and run it again. Some sites block automated browsers.",
  children
}) {
  return (
    <div className="empty-state error-state">
      <p className="beta-eyebrow">{title}</p>
      <h2>{message}</h2>
      <p>{hint}</p>
      {children}
    </div>
  );
}
