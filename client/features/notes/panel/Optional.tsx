import { Component, type ReactNode } from 'react';

/** For extras next to the text. When one breaks it goes away, and the writing goes on. */
export class Optional extends Component<{ children: ReactNode }, { broken: boolean }> {
  override state = { broken: false };

  static getDerivedStateFromError() {
    return { broken: true };
  }

  override render(): ReactNode {
    return this.state.broken ? null : this.props.children;
  }
}
