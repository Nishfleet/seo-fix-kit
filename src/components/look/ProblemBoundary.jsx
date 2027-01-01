import { Component, Suspense } from "react";
import { SkeletonRows } from "../AppStates.jsx";
import { lazyRetry } from "../../lib/lazy-retry.js";

const ProblemPage = lazyRetry(() =>
  import("./ProblemPage.jsx")
    .then((module) => ({ default: module.ProblemPage }))
    .catch(() => ({ default: PlainProblem }))
);

function PlainProblem({ onRetry }) {
  return (
    <div className="app-page nl-page" role="alert">
      <h1>This part didn’t load</h1>
      <p>Check your connection, then try again.</p>
      <button className="app-button" onClick={onRetry} type="button">
        Try again
      </button>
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
    return (
      <Suspense fallback={<SkeletonRows rows={3} label="Loading" />}>
        <ProblemPage kind="error" onRetry={() => this.setState({ failed: false })} />
      </Suspense>
    );
  }
}
