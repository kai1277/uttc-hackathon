import { ApiError, errorCode } from '@/lib/api-client'
import { useMe } from '../hooks/use-me'
import { useState } from 'react'
import { NavLink, useNavigate } from 'react-router'
import { paths } from '@/config/paths'
import { useAuth } from '../hooks/use-auth'
import { AuthBusyError, getAuthErrorMessage } from '../utils/auth-error'
import './auth.css'

/**
 * ヘッダー右側の認証ナビ。初期化中は何も表示しない（未ログインと誤表示しない）。
 * ログアウト失敗は認証状態（sign-out-failed）から表示するため、画面の再描画で消えない。
 */
export function AuthNav() {
  const auth = useAuth()
  const me = useMe()
  const navigate = useNavigate()
  const [operationError, setOperationError] = useState<string | null>(null)

  if (auth.status === 'initializing') return null

  const handleSignOut = async () => {
    setOperationError(null)
    try {
      await auth.signOut()
      navigate(paths.login.getHref())
    } catch (error) {
      // ログアウトの失敗は認証状態（sign-out-failed）として表示される。ここでは実行中の別操作のみ表示する
      if (error instanceof AuthBusyError) setOperationError(getAuthErrorMessage(error, 'sign-out'))
    }
  }

  if (auth.status === 'signing-out') {
    return (
      <div className="auth-nav" data-auth-status="signing-out">
        <span className="auth-nav-user">ログアウトしています…</span>
      </div>
    )
  }

  if (auth.status === 'signed-in' || auth.status === 'sign-out-failed') {
    const failed = auth.status === 'sign-out-failed'
    return (
      <div className="auth-nav" data-auth-status={auth.status}>
        {auth.status === 'signed-in' && <span className="auth-nav-user">{auth.user.email ?? 'ログイン中'}</span>}
        {me.error instanceof ApiError && me.error.status === 403 && errorCode(me.error) === 'user_not_registered' && (
          <NavLink to={paths.register.getHref()}>登録を完了する</NavLink>
        )}
        {failed && (
          <span className="auth-form-error" role="alert">
            ログアウトに失敗しました
          </span>
        )}
        <button type="button" onClick={() => void handleSignOut()}>
          {failed ? 'もう一度ログアウトする' : 'ログアウト'}
        </button>
        {operationError && (
          <span className="auth-form-error" role="alert">
            {operationError}
          </span>
        )}
      </div>
    )
  }

  return (
    <ul className="nav-list auth-nav" data-auth-status={auth.status}>
      {auth.status === 'signed-out' && auth.expired && <li role="status">再度ログインしてください</li>}
      <li>
        <NavLink to={paths.login.getHref()}>ログイン</NavLink>
      </li>
      <li>
        <NavLink to={paths.register.getHref()}>新規登録</NavLink>
      </li>
    </ul>
  )
}
