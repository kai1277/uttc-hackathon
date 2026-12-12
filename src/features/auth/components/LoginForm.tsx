import { useState, type FormEvent } from 'react'
import { Link, useLocation } from 'react-router'
import { paths } from '@/config/paths'
import { useAuth } from '../hooks/use-auth'
import { useSubmitGuard } from '../hooks/use-submit-guard'
import { getAuthErrorMessage, isAuthOperationCancelled } from '../utils/auth-error'
import { getRedirectFromState } from '../utils/redirect'
import { EMAIL_MAX_LENGTH, validateLoginInput } from '../utils/validation'
import { AuthUnavailableNotice } from './AuthUnavailableNotice'
import './auth.css'

/** メールアドレス・パスワードでのログイン。成功後の遷移は GuestOnly が行う。 */
export function LoginForm() {
  const auth = useAuth()
  const location = useLocation()
  const { submitting, run, isMounted } = useSubmitGuard()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)

  if (auth.status === 'unavailable') return <AuthUnavailableNotice />

  // 登録画面へ移動しても、検証済みの戻り先だけを引き継ぐ
  const from = getRedirectFromState(location.state)

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void run(async () => {
      const validationError = validateLoginInput(email, password)
      if (validationError) {
        setError(validationError)
        return
      }
      setError(null)
      try {
        await auth.signIn(email.trim(), password)
      } catch (err) {
        // 画面を離れた後・無効になった操作（競合・Provider の停止）の結果では表示を変えない
        if (!isMounted() || isAuthOperationCancelled(err)) return
        setError(getAuthErrorMessage(err, 'sign-in'))
        setPassword('')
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
        パスワード
        <input
          type="password"
          name="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          disabled={submitting}
          required
        />
      </label>
      <button type="submit" disabled={submitting}>
        {submitting ? 'ログイン中…' : 'ログイン'}
      </button>
      <p className="muted">
        アカウントをお持ちでない方は{' '}
        <Link to={paths.register.getHref()} state={from ? { from } : undefined}>
          新規登録
        </Link>
      </p>
    </form>
  )
}
