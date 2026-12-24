import { Component, useEffect, useState } from "react";
import { startedSlow } from "../lib/slow-start.js";

export const SLOW_START_MS = 8000;

const reload = () => window.location.reload();

function Brand({ className = "app-brand" }) {
  return (
    <span className={className}>
      <span aria-hidden="true" className="app-startup-mark">
        {Array.from({ length: 9 }, (_, index) => (
          <i key={index} />
        ))}
      </span>
      SEO Fix Kit
    </span>
  );
}

function StartupProblem({ title, detail }) {
  return (
    <div className="app-loading app-startup-problem" role="alert">
      <div className="app-startup-card">
        <Brand />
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
  const [slow, setSlow] = useState(startedSlow);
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
      <Brand className="app-brand app-loading-brand" />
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

  componentDidUpdate() {
    if (this.state.failed && navigator.onLine === false) window.addEventListener("online", reload, { once: true });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    if (navigator.onLine === false)
      return <StartupProblem title="You’re offline" detail="SEO Fix Kit will load again as soon as you reconnect." />;
    return (
      <StartupProblem
        title="SEO Fix Kit didn’t load"
        detail="Part of the app didn’t arrive, often because a new version just went live. Try again to load it."
      />
    );
  }
}
