import { useState } from 'react'
import { Loading } from '@/components/ui/Loading'
import { useAuth } from '../hooks/use-auth'
import { getAuthErrorMessage, isAuthOperationCancelled } from '../utils/auth-error'

/**
 * ログアウト処理中・ログアウト失敗時に、保護画面やログイン画面の代わりに表示する。
 * 失敗時は旧セッションを復活させず、再試行のみを促す（成功すると未ログインになり、各ガードが画面を切り替える）。
 */
export function SignOutStatusNotice() {
  const auth = useAuth()
  const [retryError, setRetryError] = useState<string | null>(null)

  if (auth.status === 'signing-out') return <Loading label="ログアウトしています…" />
  if (auth.status !== 'sign-out-failed') return null

  const retry = async () => {
    setRetryError(null)
    try {
      await auth.signOut()
    } catch (error) {
      if (!isAuthOperationCancelled(error)) setRetryError(getAuthErrorMessage(error, 'sign-out'))
    }
  }

  return (
    <div className="error-message" role="alert" data-auth-notice="sign-out-failed">
      <p className="error-title">ログアウトに失敗しました</p>
      <p className="error-detail">
        安全のため、ログインが必要な機能は停止しています。もう一度ログアウトをお試しください。
        {retryError && ` （${retryError}）`}
      </p>
      <button type="button" onClick={() => void retry()}>
        もう一度ログアウトする
      </button>
    </div>
  )
}
