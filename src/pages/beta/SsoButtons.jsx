import { useEffect, useState } from "react";
import { apiFetch } from "../../api.js";

const OUTCOMES = {
  "not-agency": "Google and Microsoft sign-in is for Agency Workspace teams. Use the email link instead.",
  unverified: "Your work account didn’t share a verified email address. Use the email link instead.",
  "workspace-required": "Your team requires a Google Workspace account on its company domain.",
  expired: "That sign-in took too long or was opened in another browser. Try again.",
  denied: "Sign-in was cancelled.",
  busy: "Too many sign-in attempts from this network. Try again in an hour.",
  unavailable: "That sign-in option isn’t available right now.",
  error: "Sign-in didn’t work. Try again, or use the email link.",
  "slow-google": "Google didn’t answer in time. Try again in a minute, or use the email link.",
  "slow-microsoft": "Microsoft didn’t answer in time. Try again in a minute, or use the email link."
};

export function SsoButtons({ email = "", returnTo = "" }) {
  const [providers, setProviders] = useState([]);
  const outcome = typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("sso") || "";

  useEffect(() => {
    let live = true;
    apiFetch("/api/sso/providers", { fallbackError: "" })
      .then((data) => live && setProviders(data?.providers || []))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  if (!providers.length) return null;
  const query = (id) => {
    const params = new URLSearchParams();
    if (returnTo) params.set("returnTo", returnTo);
    if (email) params.set("email", email);
    const text = params.toString();
    return `/api/sso/${id}/start${text ? `?${text}` : ""}`;
  };
  return (
    <div className="signin-sso">
      <p className="signin-sso-label">Agency team? Sign in with your work account.</p>
      {OUTCOMES[outcome] && (
        <p className="form-message error" role="alert">
          {OUTCOMES[outcome]}
        </p>
      )}
      {providers.map((provider) => (
        <a className="signin-sso-button" href={query(provider.id)} key={provider.id}>
          {provider.id === "google" ? "Continue with Google" : "Continue with Microsoft"}
        </a>
      ))}
    </div>
  );
}
