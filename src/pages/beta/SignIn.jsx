import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { inboxFor } from "../../lib/inbox.js";
import { useNewLook } from "../../lib/new-look.js";
import { passkeysSupported } from "../../lib/passkeys-support.js";
import { verifyAccessCode } from "../../lib/requests.js";
import { CHECK_URL_KEY } from "../../lib/constants.js";
import { storageGet } from "../../storage.js";
import { betaReturnPath, handoffPageUrl } from "../../../shared/public-check/check-handoff.js";
import "./sign-in.css";

const SsoButtons = lazy(() => import("./SsoButtons.jsx").then((module) => ({ default: module.SsoButtons })));

const RESEND_WAIT_SECONDS = 30;
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** @param {string} email
 * @returns {string} what is wrong with the email, in the page's own words, or "" when it looks like an address */
function emailProblem(email) {
  const value = String(email || "").trim();
  if (!value) return "Enter your email.";
  if (!EMAIL_SHAPE.test(value)) return "Enter a full email address, like you@company.com.";
  return "";
}

export function SignIn({
  checkedSite = "",
  connectingApp,
  email,
  inviteCode,
  message,
  onCodeSubmit,
  onEmailChange,
  onInviteCodeChange,
  onLinkRequest,
  onPasskeySignIn = undefined,
  returningToReport = false,
  status,
  verifying = false
}) {
  const newLook = useNewLook();
  const [useCode, setUseCode] = useState(() => Boolean(inviteCode));
  const [linkSent, setLinkSent] = useState(
    () =>
      typeof window !== "undefined" && new URLSearchParams(window.location.search).get("code") === "1" && Boolean(email)
  );
  const [codeOnly, setCodeOnly] = useState(linkSent);
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [resent, setResent] = useState(false);
  const [passkey, setPasskey] = useState({ status: "idle", message: "" });
  const [code, setCode] = useState("");
  const [codeChoices, setCodeChoices] = useState(false);
  const [codeState, setCodeState] = useState({ status: "idle", message: "" });
  const [emailError, setEmailError] = useState("");
  const [inviteError, setInviteError] = useState("");
  const [refused, setRefused] = useState({ count: 0, field: "" });
  const sentHeading = useRef(/** @type {HTMLHeadingElement | null} */ (null));
  const moveFocusToSent = useRef(false);
  const busy = status === "submitting" || passkey.status === "working";
  const canUsePasskey = passkeysSupported();
  const inbox = inboxFor(email);

  const resendIn = Math.max(0, Math.ceil((resendAt - now) / 1000));

  const waiting = resendIn > 0;

  useEffect(() => {
    if (!waiting) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [waiting]);

  useEffect(() => {
    if (!linkSent || !moveFocusToSent.current) return;
    moveFocusToSent.current = false;
    sentHeading.current?.focus();
  }, [linkSent]);

  useEffect(() => {
    if (refused.field) document.getElementById(refused.field)?.focus();
  }, [refused]);

  function showSent() {
    moveFocusToSent.current = true;
    setLinkSent(true);
  }

  function startResendWait() {
    setNow(Date.now());
    setResendAt(Date.now() + RESEND_WAIT_SECONDS * 1000);
  }

  async function submit(event) {
    const problem = emailProblem(email);
    const missingInvite = useCode && !String(inviteCode || "").trim() ? "Enter your invite code." : "";
    setEmailError(problem);
    setInviteError(missingInvite);
    if (problem || missingInvite) {
      event.preventDefault();
      setRefused((last) => ({ count: last.count + 1, field: problem ? "beta-email" : "beta-password" }));
      return;
    }
    if (useCode) {
      onCodeSubmit(event);
      return;
    }
    event.preventDefault();
    const sent = await onLinkRequest();
    if (sent) {
      showSent();
      startResendWait();
    }
  }

  async function passkeySignIn() {
    setPasskey({ status: "working", message: "" });
    try {
      const { signInWithPasskey } = await import("../../lib/passkeys.js");
      const payload = await signInWithPasskey();
      onPasskeySignIn?.(payload.ownerEmail);
    } catch (error) {
      setPasskey({ status: "error", message: error.message });
    }
  }

  async function submitCode(event) {
    event.preventDefault();
    setCodeState({ status: "working", message: "" });
    try {
      const payload = await verifyAccessCode(email, code);
      setCodeState({ status: "idle", message: "" });
      onPasskeySignIn?.(payload.ownerEmail || email);
    } catch (error) {
      setCodeState({ status: "error", message: error.message });
    }
  }

  async function resend() {
    const sent = await onLinkRequest();
    if (sent) {
      setResent(true);
      startResendWait();
    }
  }

  return (
    <div className="signin-shell signin-plain">
      <header className="signin-brand">
        <a className="app-brand" href="/">
          {connectingApp !== null ? (
            <img alt="" className="signin-tile" height="24" src="/favicon.svg" width="24" />
          ) : (
            <span aria-hidden="true" className="signin-mark">
              {Array.from({ length: 9 }, (_, index) => (
                <i key={index} />
              ))}
            </span>
          )}
          SEO Fix Kit
        </a>
      </header>
      <main className="signin-card" aria-labelledby="beta-title">
        {verifying && !linkSent ? (
          <div className="signin-sent signin-verifying" aria-busy="true">
            <h1 id="beta-title">Signing you in…</h1>
            <p>Checking your sign-in link. This takes a moment.</p>
          </div>
        ) : linkSent ? (
          <div className="signin-sent">
            <h1 id="beta-title" ref={sentHeading} tabIndex={-1}>
              {codeOnly ? "Enter your code" : "Check your inbox"}
            </h1>
            <p>
              {codeOnly ? (
                <>
                  Enter the 6-digit code from the sign-in email we sent to <strong>{email}</strong>. Any code from the
                  last 15 minutes works once.
                </>
              ) : (
                <>
                  We sent a sign-in link and a 6-digit code to <strong>{email}</strong>.
                  {returningToReport ? " The link opens this report." : ""} Each works once.
                </>
              )}
            </p>
            <form className="signin-form signin-code-form" onSubmit={submitCode}>
              <label htmlFor="signin-code">{codeOnly ? "Code" : "Or enter the code"}</label>
              <input
                autoComplete="one-time-code"
                id="signin-code"
                inputMode="numeric"
                maxLength={7}
                onChange={(event) => setCode(event.target.value.replace(/[^\d]/g, "").slice(0, 6))}
                pattern="[0-9]{6}"
                placeholder="123456"
                required
                value={code}
              />
              <button
                className="signin-submit"
                disabled={codeState.status === "working" || code.length !== 6}
                type="submit"
              >
                {codeState.status === "working" ? "Signing in…" : "Sign in with code"}
              </button>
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
              <button className="text-button accent-text" disabled={busy || waiting} onClick={resend} type="button">
                {busy ? (
                  "Sending…"
                ) : waiting ? (
                  <>{`Resend link in ${resendIn}s`}</>
                ) : codeOnly ? (
                  "Send a new code"
                ) : (
                  "Resend link"
                )}
              </button>
              <button
                className="text-button"
                onClick={() => {
                  setLinkSent(false);
                  setCodeOnly(false);
                  setResent(false);
                  setCode("");
                  setCodeState({ status: "idle", message: "" });
                }}
                type="button"
              >
                Use a different email
              </button>
            </div>
          </div>
        ) : (
          <>
            <h1 id="beta-title" style={connectingApp === undefined ? { visibility: "hidden" } : undefined}>
              {connectingApp !== null ? (
                connectingApp ? (
                  `Sign in to connect ${connectingApp}`
                ) : (
                  "Sign in to finish connecting"
                )
              ) : returningToReport ? (
                "Sign in to open this report"
              ) : checkedSite ? (
                <>
                  Get your full report for <span translate="no">{checkedSite}</span>
                </>
              ) : (
                "Sign in to SEO Fix Kit"
              )}
            </h1>
            <p className="signin-lead">
              {connectingApp !== null
                ? "Enter your email. If you’re new, we’ll create a free account. Then you choose whether to allow the connection."
                : returningToReport
                  ? "We’ll email you a link that opens it."
                  : checkedSite
                    ? "Enter your email. If you’re new, we’ll create a free account, with no password or card, and start the audit as soon as you’re in."
                    : "Enter your email. If you’re new, we’ll create a free account."}
            </p>
            <form className="signin-form" noValidate onSubmit={submit}>
              <label htmlFor="beta-email">Email</label>
              <input
                aria-describedby={emailError ? "beta-email-error" : undefined}
                aria-invalid={emailError ? "true" : undefined}
                autoComplete="email"
                id="beta-email"
                inputMode="email"
                onChange={(event) => {
                  onEmailChange(event.target.value);
                  if (emailError) setEmailError(emailProblem(event.target.value));
                }}
                placeholder="you@company.com"
                required
                type="email"
                value={email}
              />
              {emailError && (
                <p className="form-message error signin-field-error" id="beta-email-error" role="alert">
                  {emailError}
                </p>
              )}
              {useCode && (
                <>
                  <label htmlFor="beta-password">Invite code</label>
                  <input
                    aria-describedby={inviteError ? "beta-password-error" : undefined}
                    aria-invalid={inviteError ? "true" : undefined}
                    autoComplete="current-password"
                    id="beta-password"
                    onChange={(event) => {
                      onInviteCodeChange(event.target.value);
                      if (inviteError) setInviteError("");
                    }}
                    required
                    type="password"
                    value={inviteCode}
                  />
                  {inviteError && (
                    <p className="form-message error signin-field-error" id="beta-password-error" role="alert">
                      {inviteError}
                    </p>
                  )}
                </>
              )}
              <button className="signin-submit" disabled={busy} type="submit">
                {busy ? (useCode ? "Signing in…" : "Sending link…") : useCode ? "Sign in" : "Email me a sign-in link"}
              </button>
              <p
                className={`form-message ${passkey.message || codeState.status === "error" ? "error" : status}`}
                aria-live="polite"
              >
                {passkey.message ||
                  (codeState.status === "error" ? codeState.message : "") ||
                  message ||
                  (useCode ? "" : "No password needed. The link in the email signs you in.")}
              </p>
            </form>
            {newLook && canUsePasskey && (
              <p aria-hidden="true" className="signin-or">
                <span>or</span>
              </p>
            )}
            <Suspense fallback={null}>
              <SsoButtons
                email={email}
                returnTo={
                  typeof window !== "undefined" && window.location.pathname.startsWith("/beta")
                    ? betaReturnPath(
                        window.location.pathname,
                        handoffPageUrl(window.location.search, storageGet(CHECK_URL_KEY)),
                        window.location.search
                      )
                    : ""
                }
              />
            </Suspense>
            <div className="signin-alt">
              {canUsePasskey && (
                <button className="signin-secondary" disabled={busy} onClick={passkeySignIn} type="button">
                  {passkey.status === "working" ? "Waiting for your passkey…" : "Sign in with a passkey"}
                </button>
              )}
              {useCode ? (
                <button className="text-button" onClick={() => setUseCode(false)} type="button">
                  Email me a link instead
                </button>
              ) : (
                <>
                  <button
                    aria-controls="signin-code-choices"
                    aria-expanded={codeChoices}
                    className="text-button"
                    onClick={() => setCodeChoices((value) => !value)}
                    type="button"
                  >
                    Have a code?
                  </button>
                  {codeChoices && (
                    <div className="signin-code-choices" id="signin-code-choices">
                      <button
                        className="text-button"
                        onClick={() => {
                          if (emailProblem(email)) {
                            setEmailError("Enter your email first, then the code.");
                            setRefused((last) => ({ count: last.count + 1, field: "beta-email" }));
                            return;
                          }
                          setCodeState({ status: "idle", message: "" });
                          setUseCode(false);
                          setCodeOnly(true);
                          showSent();
                        }}
                        type="button"
                      >
                        Code from my sign-in email
                      </button>
                      <button
                        className="text-button"
                        onClick={() => {
                          setCodeChoices(false);
                          setUseCode(true);
                        }}
                        type="button"
                      >
                        Invite code
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </>
        )}
      </main>
      <footer className="signin-legal">
        By continuing you agree to the <a href="/terms">Terms</a> and <a href="/privacy">Privacy policy</a>.
      </footer>
    </div>
  );
}
