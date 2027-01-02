import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import StatusMessage from "../../StatusMessage.jsx";
import { LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { ConfirmButton } from "../../components/ConfirmButton.jsx";
import { shortDate } from "../../lib/look-date.js";
import { useFocusResult } from "../../lib/use-focus-result.js";
import { queryKeys } from "../../lib/queries.js";
import { removeRecoveryContact, saveRecoveryContact } from "../../lib/requests.js";
import { accountRecoveryQuery } from "../../lib/settings-tab-queries.js";
import { SettingsHint } from "./SettingsHint.jsx";
import { isFieldError, useFieldErrors } from "../../lib/use-field-errors.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { ghostCard } from "../../lib/ghost-card.js";
import { handOnFocus } from "../../lib/focus-revealed.js";
import { forCount } from "../../../shared/for-count.js";

const ROW_STYLE = {
  alignItems: "center",
  display: "flex",
  flexWrap: "wrap",
  gap: "0.75rem",
  justifyContent: "space-between"
};

/** @description Settings, Security: someone the owner trusts to take the account over if they lose their email. */
/** @param {{ ghost?: boolean }} props `ghost` draws the card as its own loading shape, with no contact yet. */
export default function RecoveryContactCard({ ghost = false }) {
  const queryClient = useQueryClient();
  const live = useQuery(accountRecoveryQuery);
  const recovery = ghost ? { ...live, data: {}, isPending: false, isError: false } : live;
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [codeFor, setCodeFor] = useState("");
  const [notice, setNotice] = useState({ tone: "", text: "" });
  const checks = useFieldErrors();
  const settle = (data, text) => {
    queryClient.setQueryData(queryKeys.accountRecovery, data);
    setNotice({ tone: "success", text });
  };
  const failed = (error) => setNotice({ tone: "error", text: error.message });
  const invite = useMutation({
    mutationFn: saveRecoveryContact,
    onSuccess: (data, request) => {
      if (data.step === "code") {
        setCodeFor(String(data.contactEmail || ""));
        setNotice({ tone: "success", text: data.message });
        return;
      }
      setEmail((current) => (current.trim() === request.email ? "" : current));
      setCode((current) => (current.trim() === (request.code || "") ? "" : current));
      setCodeFor("");
      settle(data, data.message);
    },
    onError: (error, request) => {
      if (!isFieldError(error)) return failed(error);
      setNotice({ tone: "", text: "" });
      checks.setError(request.code ? "recovery-contact-code" : "recovery-contact-email", error.message);
    }
  });
  const remove = useMutation({
    mutationFn: removeRecoveryContact,
    onSuccess: (data) => settle(data, "Recovery contact removed."),
    onError: failed
  });
  const busy = invite.isPending || remove.isPending;
  const contact = recovery.data?.contact;
  const request = recovery.data?.request;
  const waitDays = recovery.data?.waitDays || 7;
  const typed = email.trim();
  const askingCode = Boolean(codeFor) && codeFor === typed.toLowerCase();
  const continueButton = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const codeField = useFocusResult(askingCode, continueButton);

  return (
    <section {...ghostCard(ghost, "recovery-contact-title")}>
      <div className="app-card-head">
        <div>
          <div className="settings-title-row">
            <h2 id="recovery-contact-title">Recovery contact</h2>
            <SettingsHint label="How recovery works">
              If you lose access to your email, your contact can ask to take the account over. We email you first, and
              nothing changes for {waitDays} {forCount(waitDays, "day", "days")}, so you can cancel. If it goes ahead,
              the account moves to their address, every device is signed out and its passkeys are removed.
            </SettingsHint>
          </div>
          <p className="app-card-subtle">Someone you trust who can recover the account if you lose your email.</p>
        </div>
      </div>
      {request && (
        <p className="app-card-subtle">
          A recovery by {request.contactEmail} is in progress. Cancel it from the notice at the top of the page.
        </p>
      )}
      {recovery.isPending ? (
        <SkeletonRows rows={1} />
      ) : recovery.isError ? (
        <LoadError message={recovery.error.message} onRetry={() => recovery.refetch()} />
      ) : (
        <>
          {contact && (
            <div ref={handOnFocus} aria-label="Your recovery contact" role="group" style={ROW_STYLE}>
              <span>
                <strong>{contact.email}</strong>
                <span className="app-card-subtle">
                  {" "}
                  {contact.status === "active"
                    ? `Accepted ${shortDate(contact.acceptedAt)}`
                    : `Invited ${shortDate(contact.invitedAt)}, waiting for them to accept`}
                </span>
              </span>
              <ConfirmButton
                confirmLabel="Remove contact"
                disabled={busy}
                label="Remove"
                onConfirm={() => remove.mutate()}
              />
            </div>
          )}
          {!request && (
            <form
              {...checks.formProps}
              className="developer-webhook-form settings-email-form"
              onSubmit={checks.guard((event) => {
                event.preventDefault();
                if (!typed) return;
                if (askingCode && code.trim()) invite.mutate({ email: typed, code: code.trim() });
                else invite.mutate({ email: typed });
              })}
            >
              <label htmlFor="recovery-contact-email">{contact ? "Replace with" : "Their email"}</label>
              <div className="audit-row">
                <div className="audit-field">
                  <input
                    {...checks.fieldProps("recovery-contact-email", "Email")}
                    autoCapitalize="none"
                    autoComplete="off"
                    inputMode="email"
                    onChange={(event) => {
                      setEmail(event.target.value);
                      setCode("");
                    }}
                    placeholder="Like a personal email"
                    required
                    spellCheck={false}
                    type="email"
                    value={email}
                  />
                  {checks.errorFor("recovery-contact-email")}
                </div>
                {!askingCode && (
                  <BusyButton className="app-button-secondary" disabled={busy} ref={continueButton} type="submit">
                    {invite.isPending ? "Sending…" : "Continue"}
                  </BusyButton>
                )}
              </div>
              {askingCode && (
                <>
                  <label htmlFor="recovery-contact-code">Code sent to your email</label>
                  <div className="audit-row">
                    <div className="audit-field">
                      <input
                        {...checks.fieldProps("recovery-contact-code", "Code")}
                        autoComplete="one-time-code"
                        inputMode="numeric"
                        maxLength={7}
                        onChange={(event) => setCode(event.target.value)}
                        ref={codeField}
                        required
                        value={code}
                      />
                      {checks.errorFor("recovery-contact-code")}
                    </div>
                    <BusyButton className="app-button-secondary" disabled={busy} type="submit">
                      {invite.isPending ? "Checking…" : "Send invite"}
                    </BusyButton>
                    <BusyButton
                      className="text-button"
                      disabled={busy}
                      onClick={() => invite.mutate({ email: typed })}
                      type="button"
                    >
                      Send a new code
                    </BusyButton>
                  </div>
                </>
              )}
            </form>
          )}
        </>
      )}
      {notice.text && <StatusMessage tone={notice.tone}>{notice.text}</StatusMessage>}
    </section>
  );
}
