import { Component } from "react";
import { Link } from "../../lib/router.jsx";
import "../../design/problem-page-new.css";

const KINDS = {
  notFound: {
    code: "404",
    title: "This page doesn’t exist",
    text: "The link may be old or mistyped. Your reports, sites and clients are all still here."
  },
  reportMissing: {
    code: "404",
    title: "Report not found",
    text: "It may have expired, or it belongs to another account. Reports you can open are in Reports."
  },
  noAccess: {
    code: "403",
    title: "You don’t have access to this",
    text: "Your workspace owner hasn’t given you this site. Ask them to add it to your access."
  },
  error: {
    code: "",
    title: "Something went wrong",
    text: "This page hit a problem on our side. Your data is safe. Try again, and if it keeps happening, email support@seofixkit.com."
  }
};

export function ProblemPage({ kind = "notFound", detail = "", onRetry = null, back = null }) {
  const copy = KINDS[kind] || KINDS.notFound;
  const target = back || { to: "/beta", label: "Go to Home" };
  const plain = (text) =>
    String(text)
      .replace(/[.\s]+$/, "")
      .toLowerCase();
  const extra = detail && ![copy.title, copy.text].some((line) => plain(line) === plain(detail)) ? detail : "";
  return (
    <div className="app-page nl-page nl-problem" role={kind === "error" ? "alert" : undefined}>
      <div className="nl-problem-body">
        {copy.code && <p className="nl-problem-code">{copy.code}</p>}
        <h1>{copy.title}</h1>
        <p className="nl-problem-text">{copy.text}</p>
        {extra && <p className="nl-problem-detail">{extra}</p>}
        <div className="nl-problem-actions">
          {onRetry ? (
            <>
              <button className="app-button" onClick={onRetry} type="button">
                Try again
              </button>
              <Link className="app-button-secondary" to={target.to}>
                {target.label}
              </Link>
            </>
          ) : (
            <Link className="app-button" to={target.to}>
              {target.label}
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

export class ProblemBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidUpdate(previous) {
    if (this.state.failed && previous.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return <ProblemPage kind="error" onRetry={() => this.setState({ failed: false })} />;
  }
}
