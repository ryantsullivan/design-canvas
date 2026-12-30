import { Component, type ReactNode } from 'react';

/** Stands in for the page when drawing it failed. The design itself is safe in the studio. */
export class Mishap extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="dz-mishap" role="alert">
        <p>The canvas could not be drawn. The design is safe.</p>
        <button type="button" className="dc-button" onClick={() => location.reload()}>
          Reload
        </button>
      </main>
    );
  }
}
