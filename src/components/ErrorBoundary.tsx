import { Component, type ReactNode } from 'react'
import { FatalError, errorMessage } from './FatalError'

export class ErrorBoundary extends Component<{ children: ReactNode }, { message: string | null }> {
  state: { message: string | null } = { message: null }

  static getDerivedStateFromError(error: unknown) {
    return { message: errorMessage(error) }
  }

  render() {
    return this.state.message === null
      ? this.props.children
      : <FatalError message={this.state.message} />
  }
}
