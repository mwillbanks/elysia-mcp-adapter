import { Component, type ReactNode } from 'react'

/**
 * Catches render errors from views/widgets so one bad surface cannot blank
 * (or, for widgets, permanently unmount) its host chrome. Retries when the
 * parent supplies new children or a changed `resetKey` (e.g. fresh data).
 */
export class ViewErrorBoundary extends Component<
  { fallback: (error: Error) => ReactNode; children: ReactNode; resetKey?: unknown },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null }
  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error }
  }
  componentDidUpdate(prevProps: ViewErrorBoundary['props']): void {
    if (
      this.state.error &&
      (prevProps.children !== this.props.children || prevProps.resetKey !== this.props.resetKey)
    ) {
      this.setState({ error: null })
    }
  }
  render(): ReactNode {
    return this.state.error ? this.props.fallback(this.state.error) : this.props.children
  }
}
