import { Registration } from './Registration'
import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import { Loading } from '@/components/ui/Loading'
import { useAuth } from '../hooks/use-auth'
import { getPostLoginPath } from '../utils/redirect'
import { SignOutStatusNotice } from './SignOutStatusNotice'

type GuestOnlyProps = {
  children: ReactNode
}

/** 未ログイン時のみ表示する画面（ログイン・登録）を包む。ログイン済みなら安全な戻り先（なければホーム）へ移動する。 */
export function GuestOnly({ children }: GuestOnlyProps) {
  const auth = useAuth()
  const location = useLocation()

  if (auth.status === 'initializing') return <Loading label="ログイン状態を確認しています…" />
  // ログアウトが完了していない間はログイン・登録フォームを出さない
  if (auth.status === 'signing-out' || auth.status === 'sign-out-failed') return <SignOutStatusNotice />
  if (auth.status === 'signed-in')
    return (
      <Registration key={auth.sessionId}>
        <Navigate to={getPostLoginPath(location.state)} replace />
      </Registration>
    )
  return children
}
