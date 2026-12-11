import { getPublicErrorMessage } from '@/lib/error-message'

type ErrorMessageProps = {
  title?: string
  /** 渡されたエラーは getPublicErrorMessage で安全な固定文言に変換して表示する（生のメッセージは表示しない）。 */
  error?: unknown
  onRetry?: () => void
}

export function ErrorMessage({ title = 'エラーが発生しました', error, onRetry }: ErrorMessageProps) {
  return (
    <div className="error-message" role="alert">
      <p className="error-title">{title}</p>
      {error !== undefined && <p className="error-detail">{getPublicErrorMessage(error)}</p>}
      {onRetry && (
        <button type="button" onClick={onRetry}>
          再試行
        </button>
      )}
    </div>
  )
}
