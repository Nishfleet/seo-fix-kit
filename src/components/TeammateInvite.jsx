import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import StatusMessage from "../StatusMessage.jsx";
import { busyControl } from "../lib/busy-control.js";
import { hostsPayload } from "../lib/repair-board.js";
import { createTeamMember } from "../lib/requests.js";
import { toast } from "../lib/toast.js";
import { isFieldError, useFieldErrors } from "../lib/use-field-errors.jsx";
import { BusyButton } from "./BusyButton.jsx";

/** @param {{ member: { overLimit?: boolean, status?: string } }} props */
export const SeatTags = ({ member }) => (
  <>
    {member.overLimit && (
      <>
        {" "}
        <em className="team-seat-tag">No seat</em>
      </>
    )}
    {member.status === "invited" && (
      <>
        {" "}
        <em className="team-seat-tag">Invited, not joined yet</em>
      </>
    )}
  </>
);

export function SitesPicker({ id, sites, value, onChange, busy = false }) {
  const pickedAll = value.all || !sites.length;
  function toggle(host) {
    const hosts = value.hosts.includes(host) ? value.hosts.filter((item) => item !== host) : [...value.hosts, host];
    onChange({ all: false, hosts });
  }
  return (
    <fieldset className="team-sites" aria-describedby={`${id}-hint`}>
      <legend>Sites</legend>
      <div className="team-sites-toggle" role="radiogroup" aria-label="Site access">
        <BusyButton
          aria-checked={pickedAll}
          className={pickedAll ? "active" : ""}
          disabled={busy}
          onClick={() => onChange({ all: true, hosts: [] })}
          role="radio"
          type="button"
        >
          All sites
        </BusyButton>
        <BusyButton
          aria-checked={!pickedAll}
          className={pickedAll ? "" : "active"}
          disabled={busy || !sites.length}
          onClick={() => onChange({ all: false, hosts: value.hosts })}
          role="radio"
          type="button"
        >
          Choose sites
        </BusyButton>
      </div>
      {!pickedAll && (
        <div className="team-sites-list">
          {sites.map((host) => (
            <label className="team-site-option" key={host}>
              <input
                checked={value.hosts.includes(host)}
                onChange={() => toggle(host)}
                type="checkbox"
                {...busyControl(busy)}
              />
              <span>{host}</span>
            </label>
          ))}
        </div>
      )}
      <small className="team-sites-hint" id={`${id}-hint`}>
        {pickedAll ? (
          "Includes sites you add later."
        ) : value.hosts.length ? (
          <>Sees {value.hosts.length === 1 ? "1 site" : <>{value.hosts.length} sites</>} only.</>
        ) : (
          "Pick at least one site."
        )}
      </small>
    </fieldset>
  );
}

const NEW_MEMBER = { email: "", name: "", role: "editor", all: true, hosts: [] };

/** @description The one invite form, opened from a report's Team card and from Team settings.
 * @param {{ className: string, idPrefix: string, sites: string[], onSent: () => unknown, onClose: () => void,
 *   formRef?: import("react").Ref<HTMLFormElement>, fieldRef?: import("react").Ref<HTMLInputElement> }} props */
export function InviteTeammateForm({ className, idPrefix, sites, onSent, onClose, formRef, fieldRef }) {
  const [draft, setDraft] = useState(NEW_MEMBER);
  const change = (patch) => setDraft((current) => ({ ...current, ...patch }));
  const checks = useFieldErrors();
  const send = useMutation({
    mutationFn: () => {
      const { all, hosts, ...member } = draft;
      return createTeamMember({ ...member, hosts: hostsPayload({ all, hosts }) });
    },
    onSuccess: async () => {
      toast("Invite sent.");
      await onSent();
      onClose();
    },
    onError: (error) => {
      if (isFieldError(error)) checks.setError(`${idPrefix}-email`, error.message);
    }
  });
  const held = busyControl(send.isPending);
  return (
    <form
      {...checks.formProps}
      className={className}
      onSubmit={checks.guard((event) => {
        event.preventDefault();
        send.mutate();
      })}
      ref={formRef}
    >
      <label htmlFor={`${idPrefix}-email`}>Email</label>
      <input
        {...checks.fieldProps(`${idPrefix}-email`, "Email")}
        autoCapitalize="none"
        inputMode="email"
        onChange={(event) => change({ email: event.target.value })}
        placeholder="teammate@example.com"
        ref={fieldRef}
        required
        type="email"
        value={draft.email}
        {...held}
      />
      {checks.errorFor(`${idPrefix}-email`)}
      <label htmlFor={`${idPrefix}-name`}>Name (optional)</label>
      <input
        id={`${idPrefix}-name`}
        onChange={(event) => change({ name: event.target.value })}
        value={draft.name}
        {...held}
      />
      <label htmlFor={`${idPrefix}-role`}>Role</label>
      <select
        id={`${idPrefix}-role`}
        onChange={(event) => change({ role: event.target.value })}
        value={draft.role}
        {...held}
      >
        <option value="editor">Editor</option>
        <option value="viewer">Viewer</option>
        <option value="admin">Admin</option>
      </select>
      <SitesPicker busy={send.isPending} id={`${idPrefix}-sites`} onChange={change} sites={sites} value={draft} />
      <div className="team-member-edit-actions">
        <button className="text-button" onClick={onClose} type="button">
          Cancel
        </button>
        <BusyButton
          busy={send.isPending}
          className="app-button"
          disabled={!draft.all && !draft.hosts.length}
          type="submit"
        >
          {send.isPending ? "Sending…" : "Send invite"}
        </BusyButton>
      </div>
      {send.isError && !isFieldError(send.error) && <StatusMessage tone="error">{send.error.message}</StatusMessage>}
    </form>
  );
}
