import { useEffect, useRef, useState } from "react";
import { inboxFor } from "../../lib/inbox.js";
import { verifyAccessCode } from "../../lib/requests.js";
import { useFieldErrors } from "../../lib/use-field-errors.jsx";
import { useNewLook } from "../../lib/new-look.js";
import { BusyButton } from "../../components/BusyButton.jsx";

const RESEND_WAIT_SECONDS = 30;

/** @description The sign-in screen after the email went out: the code form, resend with its wait, and the way back. It is its own chunk, fetched while the visitor is still on the email form, so the first screen stays small. */
export function SignInSent({
  codeOnly,
  email,
  focusOnOpen,
  message,
  onBack,
  onLinkRequest,
  onSignedIn,
  returningToReport,
  status,
  waitFirst
}) {
  const [resendAt, setResendAt] = useState(() => (waitFirst ? Date.now() + RESEND_WAIT_SECONDS * 1000 : 0));
  const [now, setNow] = useState(() => Date.now());
  const [resent, setResent] = useState(false);
  const [code, setCode] = useState("");
  const checks = useFieldErrors();
  const newLook = useNewLook();
  const [codeState, setCodeState] = useState({ status: "idle", message: "" });
  const heading = useRef(/** @type {HTMLHeadingElement | null} */ (null));
  const busy = status === "submitting";
  const inbox = inboxFor(email);
  const resendIn = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const waiting = resendIn > 0;

  useEffect(() => {
    if (focusOnOpen) heading.current?.focus();
  }, [focusOnOpen]);

  useEffect(() => {
    if (!waiting) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [waiting]);

  async function submitCode(event) {
    event.preventDefault();
    setCodeState({ status: "working", message: "" });
    try {
      const payload = await verifyAccessCode(email, code);
      setCodeState({ status: "idle", message: "" });
      onSignedIn(payload.ownerEmail || email);
    } catch (error) {
      if (newLook) {
        setCodeState({ status: "idle", message: "" });
        checks.setError("signin-code", error.message);
      } else setCodeState({ status: "error", message: error.message });
    }
  }

  async function resend() {
    if (!(await onLinkRequest())) return;
    setResent(true);
    setNow(Date.now());
    setResendAt(Date.now() + RESEND_WAIT_SECONDS * 1000);
  }

  return (
    <div className="signin-sent">
      <h1 id="beta-title" ref={heading} tabIndex={-1}>
        {codeOnly ? "Enter your code" : "Check your inbox"}
      </h1>
      <p>
        {codeOnly ? (
          <>
            Enter the 6-digit code from the sign-in email we sent to <strong>{email}</strong>. Any code from the last 15
            minutes works once.
          </>
        ) : (
          <>
            We sent a sign-in link and a 6-digit code to <strong>{email}</strong>.
            {returningToReport ? " The link opens this report." : ""} Each works once.
          </>
        )}
      </p>
      <form
        {...checks.formProps}
        className="signin-form signin-code-form"
        onSubmit={(event) => checks.guard(submitCode)(event)}
      >
        <label htmlFor="signin-code">{codeOnly ? "Code" : "Or enter the code"}</label>
        <input
          {...checks.fieldProps("signin-code", "Code")}
          autoComplete="one-time-code"
          inputMode="numeric"
          maxLength={7}
          onChange={(event) => setCode(event.target.value.replace(/[^\d]/g, "").slice(0, 6))}
          pattern="[0-9]{6}"
          placeholder="123456"
          required
          title="Enter the 6 digits from the email."
          value={code}
        />
        {checks.errorFor("signin-code")}
        <BusyButton className="signin-submit" disabled={codeState.status === "working"} type="submit">
          {codeState.status === "working" ? "Signing in…" : "Sign in with code"}
        </BusyButton>
        {codeState.status === "error" && (
          <p className="form-message error" role="alert">
            {codeState.message}
          </p>
        )}
      </form>
      {message && (
        <p className={`form-message ${status}`} role="status">
          {message}
        </p>
      )}
      {inbox && (
        <a className="signin-secondary signin-inbox" href={inbox.href} rel="noopener noreferrer" target="_blank">
          {inbox.label}
        </a>
      )}
      <p className="signin-hint" role="status">
        {resent
          ? "We sent a new link and code."
          : codeOnly
            ? "No email? Check spam, or send a new one."
            : "Not there? Check spam, or send it again."}
      </p>
      <div className="signin-sent-actions">
        <BusyButton className="text-button accent-text" disabled={busy || waiting} onClick={resend} type="button">
          {busy ? (
            "Sending…"
          ) : waiting ? (
            <>{`Resend link in ${resendIn}s`}</>
          ) : codeOnly ? (
            "Send a new code"
          ) : (
            "Resend link"
          )}
        </BusyButton>
        <button className="text-button" onClick={onBack} type="button">
          Use a different email
        </button>
      </div>
    </div>
  );
}
