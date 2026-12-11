import type { ReactNode } from 'react'

export function LoadingState({ label = '読み込み中…' }: { label?: string }) {
  return (
    <div className="state-box" role="status">
      <div className="spinner" aria-hidden />
      <p>{label}</p>
    </div>
  )
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string
  onRetry?: () => void
}) {
  return (
    <div className="state-box state-box--error" role="alert">
      <p>{message}</p>
      {onRetry ? (
        <button type="button" className="btn btn-secondary" onClick={onRetry}>
          再試行
        </button>
      ) : null}
    </div>
  )
}

export function MissingOrder() {
  return (
    <div className="state-box state-box--error" role="alert">
      <p>製番（order）が指定されていません。</p>
      <p className="muted">QRコードから再度アクセスしてください。</p>
    </div>
  )
}

export function PageShell({ children }: { children: ReactNode }) {
  return <div className="app-shell">{children}</div>
}
