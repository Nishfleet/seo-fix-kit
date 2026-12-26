import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { apiFetch } from "../../../api.js";
import StatusMessage from "../../../StatusMessage.jsx";
import { CopyButton } from "../../../components/CopyButton.jsx";
import { formatDate } from "../../../lib/format.js";
import { pollAuditJob } from "../../../lib/requests.js";
import { useNavigate } from "../../../lib/router-hooks.js";
import { enc, send, KEYS, ACCESS_STATUS } from "./helpers.js";
import { Dialog } from "./Dialog.jsx";
import { ConfirmButton } from "../../../components/ConfirmButton.jsx";
import { Link } from "../../../lib/router.jsx";
import { BusyButton } from "../../../components/BusyButton.jsx";
import { busyControl } from "../../../lib/busy-control.js";
import { focusIfLost, handOnFocus } from "../../../lib/focus-revealed.js";

export function AddClient({ data, onClose }) {
  return (
    <Dialog className="agency-add" label="Add a client" onClose={onClose}>
      <h2>Add a client</h2>
      <p className="agency-muted">A client shows up here after the first audit of their site.</p>
      <div className="agency-add-options">
        <div>
          <strong>Audit their site now</strong>
          <span className="agency-muted">Run an audit from Home. The report becomes their first one.</span>
          <Link className="app-button" to="/beta#new-audit">
            Start an audit
          </Link>
        </div>
        <div>
          <strong>Send them the new client form</strong>
          <span className="agency-muted">
            Their goals, competitors, keywords and location land here, ready to start the first audit.
          </span>
          <IntakeLink url={data.intakeUrl} />
        </div>
      </div>
      {data.newIntake.map((submission) => (
        <IntakeAnswers key={submission.id} submission={submission} />
      ))}
    </Dialog>
  );
}

export function AccessChecklist({ host, items }) {
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: (/** @type {{ item: string, status: string }} */ body) =>
      send("PUT", `/api/agency/clients/${enc(host)}/access`, body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEYS.clients })
  });
  return (
    <div className="agency-log">
      <ul className="agency-list agency-access" aria-label="Access checklist">
        {items.map((row) => (
          <li key={row.item}>
            <span>
              <strong>{row.label}</strong>
              {row.updatedAt && <span className="app-card-subtle">{`Updated ${formatDate(row.updatedAt)}`}</span>}
            </span>
            <select
              aria-label={`${row.label} access`}
              {...busyControl(save.isPending)}
              onChange={(event) => save.mutate({ item: row.item, status: event.target.value })}
              value={row.status}
            >
              {ACCESS_STATUS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </li>
        ))}
      </ul>
      {save.error && <StatusMessage tone="error">{save.error.message}</StatusMessage>}
    </div>
  );
}

export function IntakeLink({ host = "", url = "", variant = "", manage = false }) {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: KEYS.clients });
  const create = useMutation({
    mutationFn: (/** @type {boolean} */ rotate) =>
      send("POST", "/api/agency/intake-links", { host, ...(rotate ? { rotate } : {}) }),
    onSuccess: refresh
  });
  const revoke = useMutation({
    mutationFn: (/** @type {string} */ id) => send("DELETE", `/api/agency/intake-links/${enc(id)}`),
    onSuccess: () => {
      create.reset();
      return refresh();
    }
  });
  const link = revoke.isSuccess && !create.data ? "" : create.data?.url || url;
  const linkId = link.split("/intake/")[1] || "";
  const className = variant === "menu" ? "agency-menu-item" : host ? "text-button" : "app-button-secondary";
  const noun = host ? "intake form link" : "new client form link";
  const busy = create.isPending || revoke.isPending;
  const sending = useRef(false);
  const start = (rotate = false) => {
    if (sending.current) return;
    sending.current = true;
    revoke.reset();
    create.mutate(rotate, {
      onSettled: () => {
        sending.current = false;
      }
    });
  };
  const error = create.error || revoke.error;
  if (!link) {
    return (
      <>
        <BusyButton
          className={className}
          disabled={busy}
          onClick={() => start(false)}
          ref={revoke.isSuccess ? focusIfLost : undefined}
          type="button"
        >
          {create.isPending ? "Creating…" : `Get ${noun}`}
        </BusyButton>
        {revoke.isSuccess && (
          <StatusMessage>Link turned off. Anyone who has it now sees that it is gone.</StatusMessage>
        )}
        {error && <StatusMessage tone="error">{error.message}</StatusMessage>}
      </>
    );
  }
  const copy = (
    <CopyButton
      className={className}
      label={`Copy ${noun}`}
      ref={create.isSuccess ? focusIfLost : undefined}
      value={link}
    />
  );
  if (!manage) return copy;
  return (
    <>
      {copy}
      <span className="agency-actions" ref={handOnFocus}>
        <ConfirmButton
          confirmLabel="Turn off the old link and make a new one"
          disabled={busy}
          label={create.isPending ? "Making a new link…" : "New link"}
          onConfirm={() => start(true)}
        />
        <ConfirmButton
          confirmLabel="Turn this link off"
          disabled={busy || !linkId}
          label={revoke.isPending ? "Turning off…" : "Turn off link"}
          onConfirm={() => revoke.mutate(linkId)}
        />
      </span>
      {create.data?.rotated && <StatusMessage>New link made. The old one no longer takes answers.</StatusMessage>}
      {error && <StatusMessage tone="error">{error.message}</StatusMessage>}
    </>
  );
}

export function IntakeAnswers({ submission }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [progress, setProgress] = useState("");
  const answers = submission.answers;
  const start = useMutation({
    mutationFn: async () => {
      setProgress("Starting the audit…");
      const payload = await apiFetch("/api/audit", {
        method: "POST",
        body: submission.auditBody,
        requireOkFlag: false,
        fallbackError: "The audit didn’t start. Try again."
      });
      if (payload.mode === "queued" && (payload.jobId || payload.job?.id)) {
        const job = await pollAuditJob(payload.jobId || payload.job.id, setProgress);
        return job.reportPath || `/beta/reports/${enc(job.reportId)}`;
      }
      return payload.reportPath || (payload.id ? `/beta/reports/${enc(payload.id)}` : "");
    },
    onSuccess: (path) => {
      setProgress("");
      queryClient.invalidateQueries({ queryKey: KEYS.clients });
      if (path) navigate(path);
    },
    onError: () => setProgress("")
  });
  const dismiss = useMutation({
    mutationFn: () => send("DELETE", `/api/agency/intake/${enc(submission.id)}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEYS.clients })
  });
  const rows = [
    ["Site", answers.site],
    ["Goals", answers.goals],
    ["Competitors", (answers.competitors || []).join(", ")],
    ["Keywords", (answers.keywords || []).join(", ")],
    ["Location", answers.location],
    ["Platform", answers.cms],
    ["Contact", [answers.contactName, answers.contactEmail].filter(Boolean).join(" · ")]
  ].filter(([, value]) => value);
  const failure = start.error || dismiss.error;
  return (
    <div ref={handOnFocus} className="agency-intake">
      <div className="agency-intake-head">
        <strong>{answers.businessName}</strong>
        <span className="app-card-subtle">{`Intake answers · ${formatDate(submission.createdAt)}`}</span>
      </div>
      <dl className="agency-answers">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="agency-actions">
        <BusyButton className="app-button" disabled={start.isPending} onClick={() => start.mutate()} type="button">
          {start.isPending ? "Auditing…" : "Start first audit with these answers"}
        </BusyButton>
        <BusyButton className="text-button" disabled={dismiss.isPending} onClick={() => dismiss.mutate()} type="button">
          Dismiss
        </BusyButton>
      </div>
      {progress && (
        <p className="app-card-subtle" role="status">
          {progress}
        </p>
      )}
      {failure && <StatusMessage tone="error">{failure.message}</StatusMessage>}
    </div>
  );
}
