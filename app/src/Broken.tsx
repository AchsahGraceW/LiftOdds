import { Component, type ReactNode } from 'react'
import { Icon } from './Icons'

/** If a screen crashes, a rider still gets told what to do. A blank page would strand them. */
export class Broken extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <section className="verdict none" role="alert">
        <Icon name="warn" size="xl" />
        <h1 className="verdict-word">This page broke</h1>
        <p className="verdict-body">That is our fault, and it says nothing about your lift. Ask station staff, or follow the signs at the station.</p>
        <p className="row">
          <button onClick={() => location.reload()}>Try again</button>
          <a href="/">Go to the home page</a>
        </p>
      </section>
    )
  }
}
