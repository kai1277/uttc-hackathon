import { useState, type FormEvent } from 'react'
import { Link, useLocation } from 'react-router'
import { paths } from '@/config/paths'
import { useAuth } from '../hooks/use-auth'
import { useSubmitGuard } from '../hooks/use-submit-guard'
import { getAuthErrorMessage, isAuthOperationCancelled } from '../utils/auth-error'
import { getRedirectFromState } from '../utils/redirect'
import { EMAIL_MAX_LENGTH, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, validateRegisterInput } from '../utils/validation'
import { AuthUnavailableNotice } from './AuthUnavailableNotice'
import './auth.css'

/**
 * メールアドレス・パスワードでの Firebase アカウント作成。成功するとログイン状態になり、GuestOnly が遷移させる。
 * アプリ側ユーザーの登録（POST /api/users）は ARCH-01 確定後に追加する（ここでは行わない）。
 */
export function RegisterForm() {
  const auth = useAuth()
  const location = useLocation()
  const { submitting, run, isMounted } = useSubmitGuard()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [passwordConfirm, setPasswordConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)

  if (auth.status === 'unavailable') return <AuthUnavailableNotice />

  const from = getRedirectFromState(location.state)

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void run(async () => {
      const validationError = validateRegisterInput(email, password, passwordConfirm)
      if (validationError) {
        setError(validationError)
        return
      }
      setError(null)
      try {
        await auth.signUp(email.trim(), password)
      } catch (err) {
        // 画面を離れた後・無効になった操作（競合・Provider の停止）の結果では表示を変えない
        if (!isMounted() || isAuthOperationCancelled(err)) return
        setError(getAuthErrorMessage(err, 'sign-up'))
      }
    })
  }

  return (
    <form className="card auth-form" onSubmit={handleSubmit} noValidate aria-busy={submitting}>
      {error && (
        <p className="auth-form-error" role="alert">
          {error}
        </p>
      )}
      <label>
        メールアドレス
        <input
          type="email"
          name="email"
          autoComplete="email"
          maxLength={EMAIL_MAX_LENGTH}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={submitting}
          required
        />
      </label>
      <label>
        パスワード（{PASSWORD_MIN_LENGTH} 文字以上）
        <input
          type="password"
          name="password"
          autoComplete="new-password"
          minLength={PASSWORD_MIN_LENGTH}
          maxLength={PASSWORD_MAX_LENGTH}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          disabled={submitting}
          required
        />
      </label>
      <label>
        パスワード（確認）
        <input
          type="password"
          name="passwordConfirm"
          autoComplete="new-password"
          maxLength={PASSWORD_MAX_LENGTH}
          value={passwordConfirm}
          onChange={(e) => setPasswordConfirm(e.target.value)}
          disabled={submitting}
          required
        />
      </label>
      <button type="submit" disabled={submitting}>
        {submitting ? '登録中…' : '登録する'}
      </button>
      <p className="muted">
        既にアカウントをお持ちの方は{' '}
        <Link to={paths.login.getHref()} state={from ? { from } : undefined}>
          ログイン
        </Link>
      </p>
    </form>
  )
}
