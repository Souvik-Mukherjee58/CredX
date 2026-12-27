// Catches a page that breaks, or whose code does not load.
import { Component } from 'react';
import { PageLoadError } from '../lib/lazy-page.js';
import { Button } from './ui.jsx';

/** @typedef {{ children?: import('react').ReactNode, resetKey?: string }} BoundaryProps */
/** @typedef {{ failure: unknown }} BoundaryState */

/** @type {BoundaryState} */
const WORKING = { failure: null };

/** A new `resetKey` (the next navigation) tries again. @extends {Component<BoundaryProps, BoundaryState>} */
export class ErrorBoundary extends Component {
  /** @param {BoundaryProps} props */
  constructor(props) {
    super(props);
    this.state = WORKING;
  }

  /** @param {unknown} error @returns {BoundaryState} */
  static getDerivedStateFromError(error) {
    return { failure: error ?? new Error('unknown') };
  }

  /** @param {BoundaryProps} previous */
  componentDidUpdate(previous) {
    if (this.state.failure && previous.resetKey !== this.props.resetKey) this.setState(WORKING);
  }

  render() {
    const { failure } = this.state;
    if (!failure) return this.props.children;
    const notLoaded = failure instanceof PageLoadError;
    return (
      <section role="alert" className="flex flex-col items-start gap-3 p-8">
        <h1 className="text-xl font-semibold">
          {notLoaded ? 'This page could not be loaded' : 'Something went wrong'}
        </h1>
        <p>
          {notLoaded
            ? 'Check your connection, then reload. CredX may also have been updated since you opened it.'
            : 'Reload the page to try again.'}
        </p>
        <Button onClick={() => window.location.reload()}>Reload</Button>
      </section>
    );
  }
}
