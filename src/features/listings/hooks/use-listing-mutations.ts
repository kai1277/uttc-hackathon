// 認証付き Mutation（I3 出品・I4 編集・I5 取り下げ・I7 画像アップロード）。
// CLAUDE.md「認証付き Mutation のセッション照合」に従う:
// - 呼び出し側が mutate / mutateAsync の直前（ユーザー操作の時点）に captureSession() し、variables で渡す
// - mutationFn は通信の直前に照合し、照合と API 関数の呼び出しの間に await を挟まない
// - await の後にも照合し、失効していれば ApiAbortError（旧セッションの完了は成功として扱わない）
// - onSuccess / onError でも同じ開始セッションを照合し、失効していれば何もしない
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useAuth, type AuthSessionRef } from '@/features/auth'
import { ApiAbortError } from '@/lib/api-client'
import { createItem } from '../api/create-item'
import { updateItem } from '../api/update-item'
import { uploadImage } from '../api/upload-image'
import { withdrawItem } from '../api/withdraw-item'
import type { ItemCreate, ItemUpdate } from '../types'
import { getApiErrorCode } from '../utils/error-message'
import { listingKeys } from './query-keys'

export type SessionVariables<T> = { session: AuthSessionRef; input: T }

/** 状態の競合・権限の変化を示すエラーのとき、商品を取得し直して最新の状態を表示する。 */
const STALE_ITEM_CODES = ['item_not_editable', 'forbidden', 'not_found']

function useSessionGuard() {
  const { isCurrentSession } = useAuth()
  /** await の後に照合する。失効していれば ApiAbortError。 */
  const assertCurrent = (session: AuthSessionRef) => {
    if (!isCurrentSession(session)) throw new ApiAbortError()
  }
  return { isCurrentSession, assertCurrent }
}

export function useUploadImage() {
  const { assertCurrent } = useSessionGuard()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async ({ session, input }: SessionVariables<File>) => {
      assertCurrent(session)
      const result = await uploadImage(input)
      assertCurrent(session)
      return result
    },
  })
}

export function useCreateItem() {
  const queryClient = useQueryClient()
  const { isCurrentSession, assertCurrent } = useSessionGuard()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async ({ session, input }: SessionVariables<ItemCreate>) => {
      assertCurrent(session)
      const result = await createItem(input)
      assertCurrent(session)
      return result
    },
    onSuccess: (item, { session }) => {
      if (!isCurrentSession(session)) return
      queryClient.setQueryData(listingKeys.item(session.uid, item.id), item)
      refresh(queryClient, session.uid)
    },
  })
}

export function useUpdateItem() {
  const queryClient = useQueryClient()
  const { isCurrentSession, assertCurrent } = useSessionGuard()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async ({ session, input }: SessionVariables<{ itemId: string; patch: ItemUpdate }>) => {
      assertCurrent(session)
      const result = await updateItem(input.itemId, input.patch)
      assertCurrent(session)
      return result
    },
    onSuccess: (item, { session }) => {
      if (!isCurrentSession(session)) return
      queryClient.setQueryData(listingKeys.item(session.uid, item.id), item)
      refresh(queryClient, session.uid)
    },
    onError: (error, { session, input }) => {
      if (error instanceof ApiAbortError || !isCurrentSession(session)) return
      const code = getApiErrorCode(error)
      if (code && STALE_ITEM_CODES.includes(code)) {
        void queryClient.invalidateQueries({ queryKey: listingKeys.item(session.uid, input.itemId) })
      }
    },
  })
}

export function useWithdrawItem() {
  const queryClient = useQueryClient()
  const { isCurrentSession, assertCurrent } = useSessionGuard()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async ({ session, input }: SessionVariables<{ itemId: string }>) => {
      assertCurrent(session)
      await withdrawItem(input.itemId)
      assertCurrent(session)
    },
    onSettled: (_data, error, { session, input }) => {
      if (error instanceof ApiAbortError || !isCurrentSession(session)) return
      // 204（取り下げ済みを含む）・状態の競合のどちらでも最新の状態を取得し直す
      const code = getApiErrorCode(error)
      if (!error) refresh(queryClient, session.uid)
      if (!error || (code && STALE_ITEM_CODES.includes(code))) {
        void queryClient.invalidateQueries({ queryKey: listingKeys.item(session.uid, input.itemId) })
      }
    },
  })
}

function refresh(client: ReturnType<typeof useQueryClient>, uid: string) {
  client.removeQueries({ queryKey: ['products'], type: 'inactive' })
  client.removeQueries({ queryKey: ['mypage', uid, 'items'], type: 'inactive' })
  void client.invalidateQueries({ queryKey: ['products'] })
  void client.invalidateQueries({ queryKey: ['mypage', uid, 'items'] })
}
