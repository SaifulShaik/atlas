import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button, Empty } from '../ui/index.ts';

/** Keeps the rest of the app working when one view breaks. A new `resetKey` tries again. */
export class ErrorBoundary extends Component<{ children: ReactNode; resetKey: string }, { error: Error | null }> {
  override state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(error, info.componentStack);
  }

  override componentDidUpdate(before: { resetKey: string }): void {
    if (before.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }

  override render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <div style={{ padding: 'var(--s6)' }}>
        <Empty
          title="This view stopped working"
          actions={
            <>
              <Button variant="primary" onClick={() => this.setState({ error: null })}>
                Try again
              </Button>
              <Button onClick={() => location.reload()}>Reload the page</Button>
            </>
          }
        >
          Your notes are safe on disk. The reason was: {this.state.error.message}
        </Empty>
      </div>
    );
  }
}
