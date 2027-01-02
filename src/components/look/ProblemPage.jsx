import { useEffect, useState } from "react";
import { Link } from "../../lib/router.jsx";
import { fetchWorkspaces } from "../../lib/requests.js";
import { openJumpMenu } from "../../lib/shortcuts.js";
import "../../design/problem-page-new.css";
import { retryKeepingFocus, takeRetryFocus } from "../../lib/focus-revealed.js";

const KINDS = {
  notFound: {
    code: "404",
    title: "This page doesn’t exist",
    text: "The link may be old or mistyped. Your reports, sites and clients are all still here."
  },
  reportMissing: {
    code: "404",
    title: "Report not found",
    text: "The link may be old, or the report has expired. Reports you can open are in Reports."
  },
  noAccess: {
    code: "403",
    title: "You don’t have access to this",
    text: "Your workspace owner hasn’t given you this site. Ask them to add it to your access."
  },
  refused: {
    code: "",
    title: "This didn’t load",
    text: ""
  },
  error: {
    code: "",
    title: "Something went wrong",
    text: "This page hit a problem on our side. Your data is safe. Try again, and if it keeps happening, email support@seofixkit.com."
  }
};

const SAID = {
  notFound: /not found|doesn.t exist/i,
  reportMissing: /not found|expired|doesn.t exist/i,
  noAccess: /\bhave access\b|\bpermission\b/i
};

/** @param {boolean} asked whether a record was missing @returns {boolean} whether this account can open another
 *   workspace, where the record may well be */
function useOtherWorkspaces(asked) {
  const [several, setSeveral] = useState(false);
  useEffect(() => {
    if (!asked) return undefined;
    let live = true;
    fetchWorkspaces()
      .then((payload) => live && setSeveral(payload.workspaces.length > 1))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [asked]);
  return several;
}

export function ProblemPage({ kind = "notFound", detail = "", onRetry = null, back = null }) {
  const copy = KINDS[kind] || KINDS.notFound;
  const elsewhere = useOtherWorkspaces(kind === "reportMissing");
  const target = back || { to: "/beta", label: "Go to Home" };
  const plain = (text) =>
    String(text)
      .replace(/[.\s]+$/, "")
      .toLowerCase();
  const extra =
    kind !== "error" &&
    detail &&
    !SAID[kind]?.test(detail) &&
    ![copy.title, copy.text].some((line) => plain(line) === plain(detail))
      ? detail
      : "";
  return (
    <div className="app-page nl-page nl-problem" role={kind === "error" || kind === "refused" ? "alert" : undefined}>
      <div className="nl-problem-body">
        {copy.code && <p className="nl-problem-code">{copy.code}</p>}
        <h1>{copy.title}</h1>
        {copy.text && <p className="nl-problem-text">{copy.text}</p>}
        {extra && <p className="nl-problem-detail">{extra}</p>}
        <div className="nl-problem-actions">
          {onRetry ? (
            <>
              <button
                className="app-button"
                onClick={(event) => retryKeepingFocus(event.currentTarget, onRetry)}
                ref={takeRetryFocus}
                type="button"
              >
                Try again
              </button>
              <Link className="app-button-secondary" to={target.to}>
                {target.label}
              </Link>
            </>
          ) : (
            <>
              <Link className="app-button" to={target.to}>
                {target.label}
              </Link>
              <button className="app-button-secondary" onClick={openJumpMenu} type="button">
                Search sites and reports
              </button>
            </>
          )}
        </div>
        {elsewhere && (
          <p className="nl-problem-detail" role="status">
            It may be in another of your workspaces. Switch workspace to open it.
          </p>
        )}
      </div>
    </div>
  );
}
