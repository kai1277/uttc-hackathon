import { useContext, useSyncExternalStore } from 'react'
import { AuthContext } from '../lib/auth-context'

/**
 * 認証状態と操作。AuthProvider の内側で使う。
 * - status が 'signed-in' のときだけ user（Firebase UID・メールアドレス）と sessionId がある
 * - ユーザー固有のクエリは queryKey に user.uid を含め、enabled を status === 'signed-in' に限定すること
 * - captureSession / isCurrentSession は Mutation のセッション照合用（使い方は features/auth/index.ts の規約を参照）。
 *   どちらも描画に依存しない安定した関数で、コールバック内から呼んでよい
 */
export function useAuth() {
  const manager = useContext(AuthContext)
  if (!manager) throw new Error('useAuth は AuthProvider の内側で使用してください')
  const state = useSyncExternalStore(manager.subscribe, manager.getState, manager.getState)
  return {
    ...state,
    signIn: manager.signIn,
    signUp: manager.signUp,
    signOut: manager.signOut,
    captureSession: manager.captureSession,
    isCurrentSession: manager.isCurrentSession,
  }
}
