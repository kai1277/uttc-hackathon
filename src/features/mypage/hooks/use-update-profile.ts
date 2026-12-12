import { type QueryClient, useMutation, useQueryClient } from '@tanstack/react-query'
import { type AuthSessionRef, useAuth } from '@/features/auth'
import { transactionKeys } from '@/features/transactions'
import { ApiAbortError } from '@/lib/api-client'
import { updateMe } from '../api/update-me'
import type { UserMe } from '../types'
import { mypageKeys } from './query-keys'

export type UpdateProfileVariables = {
  /** 保存ボタンを押した時点で captureSession() で捕捉したセッション（onMutate 等で捕捉し直さない）。 */
  session: AuthSessionRef
  /** 検証済み（前後の空白除去後 1〜50 文字）の表示名。 */
  displayName: string
}

type SessionCheck = { isCurrentSession: (ref: AuthSessionRef) => boolean }

/**
 * 表示名の更新（U3）の Mutation 設定（検証スクリプトでも使う）。
 * FE-02 の Mutation 規約に従い、開始時のセッションで照合する。失効後はキャッシュ更新を行わない。
 */
export function buildUpdateProfileOptions({ queryClient, auth }: { queryClient: QueryClient; auth: SessionCheck }) {
  return {
    retry: false as const,
    mutationFn: ({ session, displayName }: UpdateProfileVariables): Promise<UserMe> => {
      // 通信の直前に照合する（この後の呼び出しまでに await を挟まない）
      if (!auth.isCurrentSession(session)) return Promise.reject(new ApiAbortError())
      // isSessionActive: モックが状態を変更する直前（往路の遅延の後）にも照合する（暫定・モック専用）
      return updateMe(
        { display_name: displayName },
        { actorUid: session.uid, isSessionActive: () => auth.isCurrentSession(session) },
      )
    },
    onSuccess: (me: UserMe, { session }: UpdateProfileVariables) => {
      if (!auth.isCurrentSession(session)) return
      queryClient.setQueryData(mypageKeys.me(session.uid), me)
      // 取引に表示される購入者・出品者の表示名を更新するため
      void queryClient.invalidateQueries({ queryKey: transactionKeys.all(session.uid) })
    },
  }
}

export function useUpdateProfile() {
  const { isCurrentSession } = useAuth()
  const queryClient = useQueryClient()
  return useMutation(buildUpdateProfileOptions({ queryClient, auth: { isCurrentSession } }))
}
