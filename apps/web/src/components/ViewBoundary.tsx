import React from 'react';
import { EmptyState } from './EmptyState';

interface ViewBoundaryProps {
  children: React.ReactNode;
}

/**
 * Per-view error boundary. A failed lazy-chunk fetch (e.g. the daemon updated
 * while this tab stayed open and the old chunk hash is gone) degrades to a
 * reload card instead of a blank page.
 */
export class ViewBoundary extends React.Component<ViewBoundaryProps, { failed: boolean }> {
  state: { failed: boolean } = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <EmptyState
          title="This view failed to load"
          description="The daemon may have restarted with a newer build while this tab was open. Reload to fetch the current version."
          actionText="Reload page"
          onAction={() => window.location.reload()}
        />
      );
    }
    return this.props.children;
  }
}
