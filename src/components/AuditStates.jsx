import { useNewLook } from "../lib/new-look.js";
import { SkeletonRows } from "./AppStates.jsx";

export function LoadingAuditState({ message, page = false }) {
  const newLook = useNewLook();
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
