import { useRef } from "react";
import { Icon } from "../../../components/Icon.jsx";
import EmptyArt from "../../../components/look/EmptyArt.jsx";
import { CopyButton } from "../../../components/CopyButton.jsx";
import { SENDER_DOMAINS_ENABLED } from "../../../../shared/feature-switches.js";
import { enc, failedEmailKinds, plural } from "./helpers.js";
import { IntakeLink } from "./Intake.jsx";
import { Link } from "../../../lib/router.jsx";

export const LockedCard = () => (
  <section className="app-card agency-locked" aria-labelledby="agency-locked">
    <span aria-hidden="true" className="agency-locked-visual">
      <EmptyArt kind="client" />
    </span>
    <div className="app-card-head">
      <h2 id="agency-locked">Run your agency from one place</h2>
    </div>
    <p className="app-card-text">
      Check a list of prospects at once and see who needs you most, turn an audit into a proposal with a price and a
      booking link, give clients their own portal on your domain, and keep a dated log of every fix. Included with
      Agency Workspace.
    </p>
    <Link className="app-button" to="/beta/billing">
      See Agency Workspace
    </Link>
  </section>
);

export function PageMenu({ data, archivedCount, onArchived, onSettings }) {
  const ref = useRef(/** @type {HTMLDetailsElement | null} */ (null));
  const close = () => ref.current?.removeAttribute("open");
  return (
    <details className="agency-menu" ref={ref}>
      <summary aria-label="More client options" className="app-button-secondary">
        <Icon name="more" size={16} />
      </summary>
      <div className="agency-menu-list">
        <CopyButton className="agency-menu-item" label="Copy client portal link" value={data.portalUrl} />
        <IntakeLink url={data.intakeUrl} variant="menu" />
        <hr />
        <button
          className="agency-menu-item"
          onClick={() => {
            close();
            onSettings();
          }}
          type="button"
        >
          {SENDER_DOMAINS_ENABLED ? "Client emails and sending domain" : "Client emails and intake form"}
        </button>
        {archivedCount > 0 && (
          <button
            className="agency-menu-item"
            onClick={() => {
              close();
              onArchived();
            }}
            type="button"
          >{`Archived clients (${archivedCount})`}</button>
        )}
        <a className="agency-menu-item" href="/docs/client-reporting" rel="noopener" target="_blank">
          How client reporting works
        </a>
      </div>
    </details>
  );
}

export function Attention({ awaiting, newIntake, emailFailures = null, onOpen, onAdd }) {
  const failed = Number(emailFailures?.count) || 0;
  if (!awaiting.length && !newIntake.length && !failed) return null;
  return (
    <div className="agency-attention">
      {failed > 0 && (
        <p>
          <span aria-hidden="true" className="agency-dot agency-dot-failed" />
          <span>
            <strong>{plural(failed, "client email")} didn’t send</strong> in the last 7 days (
            {failedEmailKinds(emailFailures)}).{" "}
            {failed === 1
              ? "Check the client’s address, then send it again."
              : "Check those clients’ addresses, then send them again."}
          </span>
        </p>
      )}
      {awaiting.length > 0 && (
        <p>
          <span aria-hidden="true" className="agency-dot" />
          <span>
            <strong>{plural(awaiting.length, "client report")}</strong> {awaiting.length === 1 ? "waits" : "wait"} for
            your approval before {awaiting.length === 1 ? "it emails" : "they email"} out.
          </span>
          {awaiting.length === 1 ? (
            <Link to={`/beta/reports/${enc(awaiting[0].awaitingApproval.reportId)}#client-summary`}>Review</Link>
          ) : (
            <button className="text-button" onClick={() => onOpen(awaiting[0].host)} type="button">
              Review
            </button>
          )}
        </p>
      )}
      {newIntake.length > 0 && (
        <p>
          <span aria-hidden="true" className="agency-dot agency-dot-new" />
          <span>
            <strong>{plural(newIntake.length, "new client")}</strong> filled in your form.
          </span>
          <button className="text-button" onClick={onAdd} type="button">
            See answers
          </button>
        </p>
      )}
    </div>
  );
}
