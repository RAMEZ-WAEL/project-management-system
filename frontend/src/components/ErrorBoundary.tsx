import { Component, type ReactNode } from 'react';

/** Last resort for a bug in a screen: a readable page with a way out instead of a blank one. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main role="alert" className="mx-auto max-w-md px-6 py-24 text-center">
        <h1 className="text-xl font-semibold text-slate-900">This page could not be shown</h1>
        <p className="mt-2 text-sm text-slate-600">
          Your data is safe. Reload the page, or go back to the dashboard.
        </p>
        <a href="/" className="mt-4 inline-block text-sm font-medium text-indigo-700 hover:underline">
          Go to the dashboard
        </a>
      </main>
    );
  }
}
