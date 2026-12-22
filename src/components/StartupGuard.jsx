import { Component, useEffect, useState } from "react";

export const SLOW_START_MS = 8000;

const reload = () => window.location.reload();

function StartupProblem({ title, detail }) {
  return (
    <div className="app-loading app-startup-problem" role="alert">
      <div className="app-startup-card">
        <span className="app-brand">SEO Fix Kit</span>
        <h1>{title}</h1>
        <p>{detail}</p>
        <button className="app-button" onClick={reload} type="button">
          Try again
        </button>
      </div>
    </div>
  );
}

/** @param {{ label?: string }} props */
export function StartupFallback({ label = "Loading SEO Fix Kit" }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), SLOW_START_MS);
    return () => window.clearTimeout(timer);
  }, []);
  if (slow)
    return (
      <StartupProblem
        title="This is taking longer than usual"
        detail="Your connection to SEO Fix Kit is slow right now. Try again, or check your connection."
      />
    );
  return (
    <div className="app-loading" aria-busy="true" aria-label={label}>
      <span className="app-brand app-loading-brand">SEO Fix Kit</span>
    </div>
  );
}

export class StartupGuard extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <StartupProblem
        title="SEO Fix Kit didn’t load"
        detail="Part of the app didn’t arrive, often because a new version just went live. Try again to load it."
      />
    );
  }
}
