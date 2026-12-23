import { Component, type ReactNode } from 'react'

type Props = { children: ReactNode; label?: string }
type State = { error: string | null }

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error) {
    return { error: error?.message || 'Unknown error' }
  }

  componentDidCatch(error: Error) {
    console.error('[ErrorBoundary]', this.props.label ?? 'app', error)
  }

  render() {
    if (this.state.error) {
      return (
        <div
          style={{
            padding: 16,
            margin: 8,
            borderRadius: 12,
            border: '1px solid rgba(255,107,107,0.5)',
            background: 'rgba(8,16,28,0.95)',
            color: '#e7f1fa',
            fontFamily: 'IBM Plex Sans, Segoe UI, sans-serif',
          }}
        >
          <div style={{ fontWeight: 700, marginBottom: 8 }}>
            {this.props.label ?? 'View'} crashed
          </div>
          <div style={{ opacity: 0.8, fontSize: 13, marginBottom: 12 }}>{this.state.error}</div>
          <button
            type="button"
            style={{
              border: '1px solid rgba(90,208,255,0.45)',
              background: 'rgba(0,8,16,0.75)',
              color: '#5ad0ff',
              borderRadius: 8,
              padding: '6px 12px',
              cursor: 'pointer',
            }}
            onClick={() => this.setState({ error: null })}
          >
            Retry
          </button>
        </div>
      )
    }
    return this.props.children
  }
}
