type LoadingProps = {
  label?: string
}

export function Loading({ label = '読み込み中…' }: LoadingProps) {
  return (
    <div className="loading" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  )
}
