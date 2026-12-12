import { type QueryClient, useMutation, useQueryClient } from '@tanstack/react-query'
import { type AuthSessionRef, useAuth } from '@/features/auth'
import { ApiAbortError } from '@/lib/api-client'
import { transitionTransaction } from '../api/transition-transaction'
import type { Transaction, TransactionAction } from '../types'
import { transactionKeys } from './query-keys'

export type TransactionActionVariables = {
  /** 操作の時点で captureSession() で捕捉したセッション（onMutate 等で捕捉し直さない）。 */
  session: AuthSessionRef
  transactionId: string
  action: TransactionAction
}

type SessionCheck = { isCurrentSession: (ref: AuthSessionRef) => boolean }

/**
 * 発送（T4）・受取確認（T5）・キャンセル（T6）の Mutation 設定（検証スクリプトでも使う）。
 * FE-02 の Mutation 規約に従い、開始時のセッションで照合する。失効後はキャッシュ更新・再取得を行わない。
 */
export function buildTransactionActionOptions({ queryClient, auth }: { queryClient: QueryClient; auth: SessionCheck }) {
  return {
    retry: false as const,
    mutationFn: ({ session, transactionId, action }: TransactionActionVariables): Promise<Transaction> => {
      // 通信の直前に照合する（この後の呼び出しまでに await を挟まない）
      if (!auth.isCurrentSession(session)) return Promise.reject(new ApiAbortError())
      // isSessionActive: モックが状態を変更する直前（往路の遅延の後）にも照合する（暫定・モック専用）
      return transitionTransaction(transactionId, action, {
        actorUid: session.uid,
        isSessionActive: () => auth.isCurrentSession(session),
      })
    },
    onSuccess: (transaction: Transaction, { session }: TransactionActionVariables) => {
      if (!auth.isCurrentSession(session)) return
      queryClient.setQueryData(transactionKeys.detail(session.uid, transaction.id), transaction)
      void queryClient.invalidateQueries({ queryKey: transactionKeys.lists(session.uid) })
    },
    onError: (error: unknown, { session, transactionId }: TransactionActionVariables) => {
      if (error instanceof ApiAbortError || !auth.isCurrentSession(session)) return
      // 他の操作で状態が変わっていた（409・403 等）可能性があるため、最新の取引を取得し直す
      void queryClient.invalidateQueries({ queryKey: transactionKeys.detail(session.uid, transactionId) })
    },
  }
}

export function useTransactionAction() {
  const { isCurrentSession } = useAuth()
  const queryClient = useQueryClient()
  return useMutation(buildTransactionActionOptions({ queryClient, auth: { isCurrentSession } }))
}
