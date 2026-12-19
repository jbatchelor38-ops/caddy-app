import { Component } from 'react'
import type { ReactNode } from 'react'

/**
 * If a screen can't be drawn from odd saved data, show a short note instead
 * of a blank page. Nothing saved is touched.
 */
export class SafeBoundary extends Component<{ message: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (!this.state.failed) return this.props.children
    return <p className="footnote">{this.props.message}</p>
  }
}
