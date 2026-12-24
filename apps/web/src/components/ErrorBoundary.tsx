import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
  info: ErrorInfo | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { error: null, info: null };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    this.setState({ error, info });
  }

  private reset(): void {
    this.setState({ error: null, info: null });
  }

  render(): ReactNode {
    if (this.state.error) {
      const stack = this.state.info?.componentStack;
      return (
        <div className="error-boundary card" role="alert">
          <span className="error-boundary-icon" aria-hidden="true">⚠️</span>
          <h1>Something went wrong</h1>
          <p className="muted">The interface hit an unexpected error. Your data on the server is unaffected.</p>
          <pre className="error-boundary-msg">{this.state.error.message}</pre>
          {stack && (
            <details className="error-boundary-stack">
              <summary>Component stack</summary>
              <pre>{stack}</pre>
            </details>
          )}
          <button type="button" className="btn btn-primary" onClick={() => this.reset()}>
            Try again
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
