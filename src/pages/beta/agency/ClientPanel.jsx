import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import StatusMessage from "../../../StatusMessage.jsx";
import { Badge, LoadError, SkeletonRows } from "../../../components/AppStates.jsx";
import { SidePanel } from "../../../components/SidePanel.jsx";
import { TimeZoneSelect } from "../../../components/TimeZoneSelect.jsx";
import { formatDate, formatDay, formatShortDate } from "../../../lib/format.js";
import { UI_LANGUAGES } from "../../../../shared/ui-language.js";
import { scoreClass } from "../../../lib/score-tone.js";
import { shortDate } from "../../../lib/look-date.js";
import { ScoreChart } from "../../../components/look/ScoreChart.jsx";
import { ConfirmButton } from "../../../components/ConfirmButton.jsx";
import { isFieldError, useFieldErrors } from "../../../lib/use-field-errors.jsx";
import { toast } from "../../../lib/toast.js";
import { useRemovalFocus } from "../../../lib/use-removal-focus.js";
import { TREND_CHECKS, enc, get, send, KEYS, plural, signed } from "./helpers.js";
import { Dialog } from "./Dialog.jsx";
import { AccessChecklist, IntakeLink, IntakeAnswers } from "./Intake.jsx";
import { Link } from "../../../lib/router.jsx";
import { BusyButton } from "../../../components/BusyButton.jsx";
import { busyControl } from "../../../lib/busy-control.js";
import { forCount } from "../../../../shared/for-count.js";
import { settleField, settleText } from "../../../lib/settle-field.js";

export function ClientPanel({ client, look, workspace, onClose, onNext = null, onPrevious = null, position = "" }) {
  const name = client.name || client.host;
  const body = <ClientDetails client={client} key={client.host} look={look} workspace={workspace} />;
  if (!look)
    return (
      <Dialog className="agency-panel" label={name} onClose={onClose}>
        <h2>{name}</h2>
        {body}
      </Dialog>
    );
  const stepping = Boolean(onNext || onPrevious);
  return (
    <SidePanel
      bodyClassName="agency-dialog-body"
      className="agency-nl-panel"
      onClose={onClose}
      step={stepping ? { noun: "client", position, onPrevious: onPrevious || null, onNext: onNext || null } : null}
      title={name}
    >
      {body}
    </SidePanel>
  );
}

function ClientDetails({ client, look, workspace }) {
  const queryClient = useQueryClient();
  const accessDone = client.access.filter((row) => row.status === "granted" || row.status === "not-needed").length;
  const [portalEmail, setPortalEmail] = useState("");
  const portalChecks = useFieldErrors();
  const [hadLogins] = useState(client.portalUsers.length > 0);
  const [regional, setRegional] = useState({ language: client.language || "", timeZone: client.timeZone || "" });
  const refresh = () => queryClient.invalidateQueries({ queryKey: KEYS.clients });
  const update = useMutation({
    mutationFn: (/** @type {Record<string, unknown>} */ body) =>
      send("PATCH", `/api/agency/clients/${enc(client.host)}`, body),
    onSuccess: (_data, body) => {
      if (look && "archived" in body) toast(body.archived ? `${client.host} archived.` : `${client.host} restored.`);
      return refresh();
    }
  });
  const setRegionalField = (field, value) => {
    setRegional((current) => ({ ...current, [field]: value }));
    update.mutate({ [field]: value });
  };
  const addUser = useMutation({
    mutationFn: (/** @type {string} */ email) =>
      send("POST", `/api/agency/clients/${enc(client.host)}/portal-users`, { email }),
    onSuccess: (_data, sent) => {
      settleField(setPortalEmail, sent, "");
      refresh();
    },
    onError: (error) => {
      if (isFieldError(error)) portalChecks.setError(`portal-${client.host}`, error.message);
    }
  });
  const removeUser = useMutation({
    mutationFn: (/** @type {string} */ id) => send("DELETE", `/api/agency/portal-users/${enc(id)}`),
    onSuccess: () => {
      toast("Portal login removed.");
      refresh();
    }
  });
  const portalField = useRef(null);
  const portalRemoval = useRemovalFocus(
    client.portalUsers.map((user) => user.id),
    portalField
  );
  const addError = addUser.error && !isFieldError(addUser.error) ? addUser.error : null;
  const updateFailure = (archiving) =>
    update.error && "archived" in update.variables === archiving ? (
      <StatusMessage tone="error">{update.error.message}</StatusMessage>
    ) : null;
  const implementation = client.implementation;
  const languageName = UI_LANGUAGES[regional.language] || `Default (${UI_LANGUAGES[workspace?.language] || "English"})`;
  const latest = `/beta/reports/${enc(client.lastReportId)}`;
  return (
    <>
      {look && client.archived && (
        <p>
          <Badge>Archived</Badge>
        </p>
      )}
      <p className="agency-muted">
        {client.name ? <>{client.host} · </> : ""}
        {plural(client.reports, "audit")} · last {look ? shortDate(client.lastAuditAt) : formatDay(client.lastAuditAt)}
      </p>
      {look ? (
        <PanelScore client={client} />
      ) : (
        <div className="agency-panel-score">
          {client.lastNotScored ? (
            <Badge tone="warn">Not scored: error page</Badge>
          ) : (
            <strong className={scoreClass(client.lastScore, "agency-score")}>{client.lastScore ?? "–"}</strong>
          )}
          {typeof client.scoreChange === "number" && client.scoreChange !== 0 && (
            <span className={client.scoreChange > 0 ? "agency-rise" : "agency-drop"}>
              {client.scoreChange > 0 ? "+" : "−"}
              {Math.abs(client.scoreChange)} since the last check
            </span>
          )}
        </div>
      )}
      {look ? (
        <>
          {client.awaitingApproval && (
            <p className="agency-panel-line">{`The report from ${shortDate(client.awaitingApproval.since || client.lastAuditAt)} waits for your approval before it emails out.`}</p>
          )}
          {typeof client.toFix === "number" && (
            <p className="agency-panel-line">
              {`${plural(client.toFix, "problem")} to fix${typeof client.fixedSinceLast === "number" ? ` · ${client.fixedSinceLast} fixed since the last check` : ""}.`}
            </p>
          )}
        </>
      ) : (
        (client.awaitingApproval || typeof implementation?.rate === "number") && (
          <p className="agency-panel-line">
            {client.awaitingApproval &&
              `The report from ${formatDay(client.awaitingApproval.since || client.lastAuditAt)} waits for your approval before it emails out. `}
            {typeof implementation?.rate === "number" &&
              `${implementation.shipped} of ${implementation.recommended} recommended ${forCount(implementation.recommended, "fix", "fixes")} shipped since ${formatDay(implementation.from)}.`}
          </p>
        )
      )}
      <div className="agency-panel-actions">
        {client.awaitingApproval ? (
          <>
            <Link className="app-button" to={`/beta/reports/${enc(client.awaitingApproval.reportId)}#client-summary`}>
              Review and send report
            </Link>
            <Link className="app-button-secondary" to={latest}>
              Latest report
            </Link>
          </>
        ) : (
          <Link className="app-button" to={latest}>
            Latest report
          </Link>
        )}
      </div>
      {addUser.data?.invited === false && (
        <StatusMessage tone="info">
          Login added, but the invite email didn’t send. Copy the portal link and send it to them yourself.
        </StatusMessage>
      )}
      <div className="agency-sections">
        {(!client.archived || hadLogins) && (
          <Section label="Portal logins" value={client.portalUsers.length || "None"}>
            {client.portalUsers.length > 0 && (
              <ul className="agency-list" aria-label="Portal logins">
                {client.portalUsers.map((user) => (
                  <li key={user.id}>
                    <span>{user.email}</span>
                    <span className="app-card-subtle">
                      {user.lastLoginAt ? <>{`Signed in ${formatShortDate(user.lastLoginAt)}`}</> : "Not signed in yet"}
                    </span>
                    <ConfirmButton
                      confirmDescription={`Removes the portal login for ${user.email}`}
                      confirmLabel="Confirm remove"
                      label="Remove"
                      onConfirm={() => {
                        portalRemoval.removing(user.id);
                        removeUser.mutate(user.id);
                      }}
                      ref={portalRemoval.actionRef(user.id)}
                    />
                  </li>
                ))}
              </ul>
            )}
            {removeUser.error && <StatusMessage tone="error">{removeUser.error.message}</StatusMessage>}
            {client.archived ? (
              <p className="app-card-subtle" ref={portalField} tabIndex={-1}>
                {client.portalUsers.length
                  ? "These logins can’t open this client while it is archived. Restore the client to let them in again."
                  : "No portal logins. Restore the client to add one."}
              </p>
            ) : (
              <form
                {...portalChecks.formProps}
                className="agency-inline-form"
                onSubmit={portalChecks.guard((event) => {
                  event.preventDefault();
                  addUser.mutate(portalEmail);
                })}
              >
                <label htmlFor={`portal-${client.host}`}>Give a client portal login</label>
                <div className="agency-row">
                  <input
                    {...portalChecks.fieldProps(`portal-${client.host}`, "Email")}
                    autoComplete="off"
                    onChange={(event) => setPortalEmail(event.target.value)}
                    placeholder="name@client.com"
                    ref={portalField}
                    required
                    type="email"
                    value={portalEmail}
                  />
                  <BusyButton className="app-button-secondary" disabled={addUser.isPending} type="submit">
                    {addUser.isPending ? "Adding…" : "Add login"}
                  </BusyButton>
                </div>
                {portalChecks.errorFor(`portal-${client.host}`)}
                {addError && <StatusMessage tone="error">{addError.message}</StatusMessage>}
              </form>
            )}
          </Section>
        )}
        <Section label="Work log">
          <WorkLog host={client.host} look={look} />
        </Section>
        <Section label="Access" value={`${accessDone} of ${client.access.length}`}>
          <AccessChecklist host={client.host} items={client.access} />
        </Section>
        {client.intake.length > 0 && (
          <Section label="Intake answers" value={formatDay(client.intake[0].createdAt)}>
            {client.intake.map((submission) => (
              <IntakeAnswers key={submission.id} submission={submission} />
            ))}
          </Section>
        )}
        {!client.archived && (
          <Section label="Language and time zone" value={languageName}>
            <div className="client-regional">
              <div className="regional-field">
                <label htmlFor={`client-language-${client.host}`}>Report and email language</label>
                <select
                  id={`client-language-${client.host}`}
                  onChange={(event) => setRegionalField("language", event.target.value)}
                  value={regional.language}
                  {...busyControl(update.isPending)}
                >
                  <option value="">Workspace default ({UI_LANGUAGES[workspace?.language] || "English"})</option>
                  {Object.entries(UI_LANGUAGES).map(([code, name]) => (
                    <option key={code} lang={code} value={code}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="regional-field">
                <label htmlFor={`client-zone-${client.host}`}>Time zone for report emails</label>
                <TimeZoneSelect
                  defaultLabel={`Workspace default (${workspace?.timeZone || "UTC"})`}
                  busy={update.isPending}
                  id={`client-zone-${client.host}`}
                  onChange={(timeZone) => setRegionalField("timeZone", timeZone)}
                  value={regional.timeZone}
                />
              </div>
            </div>
            {updateFailure(false)}
          </Section>
        )}
        <Section label="More" value={client.archived ? (look ? "" : "Restore client") : "Intake link, archive"}>
          <div className="agency-actions">
            {!client.archived && <IntakeLink host={client.host} manage url={client.intakeUrl} />}
            <BusyButton
              className="text-button"
              disabled={update.isPending}
              onClick={() => update.mutate({ archived: !client.archived })}
              type="button"
            >
              {client.archived ? "Restore client" : "Archive client"}
            </BusyButton>
          </div>
          {updateFailure(true)}
        </Section>
      </div>
    </>
  );
}

function PanelScore({ client }) {
  const history = client.scoreHistory || [];
  const change = typeof client.scoreChange === "number" ? client.scoreChange : null;
  return (
    <div className="agency-nl-score-block">
      <div className="agency-nl-figure">
        <span className="agency-nl-caption">Score</span>
        <span className="agency-nl-value">
          {client.lastNotScored ? "Not scored" : (client.lastScore ?? "–")}
          {change !== null && change !== 0 && (
            <span
              className={`agency-nl-delta${change < 0 ? " nl-bad" : ""}`}
            >{`${signed(change)} since the last check`}</span>
          )}
        </span>
        {client.lastNotScored && <span className="agency-nl-caption">The last audit reached an error page.</span>}
      </div>
      {history.length >= TREND_CHECKS && (
        <div className="agency-nl-history">
          <ScoreChart
            height={140}
            label="Score over the last 12 weeks"
            points={history.map((point) => ({ label: shortDate(point.at), value: point.score }))}
            scale
          />
        </div>
      )}
    </div>
  );
}

function Section({ label, value = "", children }) {
  return (
    <details className="agency-section">
      <summary>
        <span>{label}</span>
        {value !== "" && <span className="agency-muted">{value}</span>}
      </summary>
      <div className="agency-section-body">{children}</div>
    </details>
  );
}

function WorkLog({ host, look }) {
  const key = ["agency", "log", host];
  const queryClient = useQueryClient();
  const log = useQuery({ queryKey: key, queryFn: () => get(`/api/agency/clients/${enc(host)}/log`) });
  const [note, setNote] = useState("");
  const checks = useFieldErrors();
  const add = useMutation({
    mutationFn: (/** @type {string} */ text) => send("POST", `/api/agency/clients/${enc(host)}/log`, { note: text }),
    onSuccess: (data, sent) => {
      settleText(setNote, sent);
      queryClient.setQueryData(key, data);
    },
    onError: (error) => {
      if (isFieldError(error)) checks.setError(`log-note-${host}`, error.message);
    }
  });
  return (
    <div className="agency-log">
      <form
        {...checks.formProps}
        className="agency-row"
        onSubmit={checks.guard((event) => {
          event.preventDefault();
          add.mutate(note);
        })}
      >
        <input
          {...checks.fieldProps(`log-note-${host}`, "Note")}
          aria-label="Add a note"
          maxLength={500}
          onChange={(event) => setNote(event.target.value)}
          placeholder="e.g. Sent the monthly report"
          required
          value={note}
        />
        <BusyButton className="app-button-secondary" disabled={add.isPending} type="submit">
          Add note
        </BusyButton>
      </form>
      {checks.errorFor(`log-note-${host}`)}
      {look && add.error && !isFieldError(add.error) && <StatusMessage tone="error">{add.error.message}</StatusMessage>}
      {log.isPending && <SkeletonRows rows={2} label="Loading the work log" />}
      {log.isError && <LoadError error={log.error} onRetry={() => log.refetch()} what="the work log" />}
      {log.data && (
        <ol className="agency-timeline" aria-label="Work log">
          {log.data.entries.map((entry, index) => (
            <li key={`${entry.at}-${index}`}>
              <time dateTime={entry.at}>{formatDate(entry.at)}</time>
              <span>
                {entry.reportId ? <Link to={`/beta/reports/${enc(entry.reportId)}`}>{entry.text}</Link> : entry.text}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
