import { Component, Suspense, lazy } from "react";

const ProblemPage = lazy(() => import("./ProblemPage.jsx").then((module) => ({ default: module.ProblemPage })));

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
      <Suspense fallback={null}>
        <ProblemPage kind="error" onRetry={() => this.setState({ failed: false })} />
      </Suspense>
    );
  }
}
