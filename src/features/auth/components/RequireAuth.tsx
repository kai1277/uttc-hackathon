import { Registration } from './Registration'
import { type ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import { Loading } from '@/components/ui/Loading'
import { paths } from '@/config/paths'
import { useAuth } from '../hooks/use-auth'
import { SignOutStatusNotice } from './SignOutStatusNotice'

type RequireAuthProps = {
  children: ReactNode
}

/**
 * ログイン必須の画面を包む。
 * - 認証状態の復元中はリダイレクトせず待つ
 * - ログアウト処理中・ログアウト失敗時は、保護コンテンツを表示せず案内（再試行）を表示する
 * - 未ログイン（Firebase 未設定を含む）はログイン画面へ。戻り先は location.state で渡す（URL には載せない）
 * - セッションごとに子要素を作り直し、旧セッションの画面状態を新しいセッションに持ち越さない
 */
export function RequireAuth({ children }: RequireAuthProps) {
  const auth = useAuth()
  const location = useLocation()

  if (auth.status === 'initializing') return <Loading label="ログイン状態を確認しています…" />
  if (auth.status === 'signing-out' || auth.status === 'sign-out-failed') return <SignOutStatusNotice />
  if (auth.status !== 'signed-in') {
    const from = `${location.pathname}${location.search}${location.hash}`
    return <Navigate to={paths.login.getHref()} replace state={{ from }} />
  }
  return <Registration key={auth.sessionId}>{children}</Registration>
}
