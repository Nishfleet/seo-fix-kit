import { Suspense, lazy, useEffect, useState } from "react";
import { useNewLook } from "../../lib/new-look.js";
import { passkeysSupported } from "../../lib/passkeys-support.js";
import { CHECK_URL_KEY } from "../../lib/constants.js";
import { storageGet } from "../../storage.js";
import { betaReturnPath, handoffPageUrl } from "../../../shared/public-check/check-handoff.js";
import "./sign-in.css";
import { BusyButton } from "../../components/BusyButton.jsx";
import { focusIfLost } from "../../lib/focus-revealed.js";

const loadSent = () => import("./SignInSent.jsx");
const SignInSent = lazy(() => loadSent().then((module) => ({ default: module.SignInSent })));
const SsoButtons = lazy(() => import("./SsoButtons.jsx").then((module) => ({ default: module.SsoButtons })));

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
  signingUp = false,
  status,
  verifying = false
}) {
  const newLook = useNewLook();
  const [leftCode, setLeftCode] = useState(false);
  const [useCode, setUseCode] = useState(() => Boolean(inviteCode));
  const [linkSent, setLinkSent] = useState(
    () =>
      typeof window !== "undefined" && new URLSearchParams(window.location.search).get("code") === "1" && Boolean(email)
  );
  const [codeOnly, setCodeOnly] = useState(linkSent);
  const [passkey, setPasskey] = useState({ status: "idle", message: "" });
  const [codeChoices, setCodeChoices] = useState(false);
  const [emailError, setEmailError] = useState("");
  const [inviteError, setInviteError] = useState("");
  const [refused, setRefused] = useState({ count: 0, field: "" });
  const [focusSent, setFocusSent] = useState(false);
  const busy = status === "submitting" || passkey.status === "working";
  const canUsePasskey = passkeysSupported();
  const touch = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;

  useEffect(() => {
    loadSent();
  }, []);

  useEffect(() => {
    if (refused.field) document.getElementById(refused.field)?.focus();
  }, [refused]);

  function showSent() {
    setFocusSent(true);
    setLinkSent(true);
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
    if (await onLinkRequest()) showSent();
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
          <Suspense fallback={null}>
            <SignInSent
              codeOnly={codeOnly}
              email={email}
              focusOnOpen={focusSent}
              message={message}
              onBack={() => {
                setLinkSent(false);
                setCodeOnly(false);
              }}
              onLinkRequest={onLinkRequest}
              onSignedIn={(signedInEmail) => onPasskeySignIn?.(signedInEmail)}
              returningToReport={returningToReport}
              status={status}
              waitFirst={!codeOnly}
            />
          </Suspense>
        ) : (
          <>
            <h1
              id="beta-title"
              ref={touch ? focusIfLost : undefined}
              style={connectingApp === undefined ? { visibility: "hidden" } : undefined}
              tabIndex={-1}
            >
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
              ) : signingUp ? (
                "Create your free account"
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
                    : signingUp
                      ? "Enter your email and we’ll send a link that opens your account. No password or card. Already have an account? The same link signs you in."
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
                ref={touch ? undefined : focusIfLost}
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
              <BusyButton className="signin-submit" disabled={busy} type="submit">
                {busy
                  ? useCode
                    ? "Signing in…"
                    : "Sending link…"
                  : useCode
                    ? "Sign in"
                    : signingUp
                      ? "Create my account"
                      : "Email me a sign-in link"}
              </BusyButton>
              <p className={`form-message ${passkey.message ? "error" : status}`} aria-live="polite">
                {passkey.message ||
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
                <BusyButton className="signin-secondary" disabled={busy} onClick={passkeySignIn} type="button">
                  {passkey.status === "working" ? "Waiting for your passkey…" : "Sign in with a passkey"}
                </BusyButton>
              )}
              {useCode ? (
                <button
                  className="text-button"
                  onClick={() => {
                    setLeftCode(true);
                    setUseCode(false);
                  }}
                  type="button"
                >
                  Email me a link instead
                </button>
              ) : (
                <>
                  <button
                    aria-controls="signin-code-choices"
                    aria-expanded={codeChoices}
                    className="text-button"
                    onClick={() => setCodeChoices((value) => !value)}
                    ref={leftCode ? focusIfLost : undefined}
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
