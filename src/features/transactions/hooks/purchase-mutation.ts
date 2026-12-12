// 購入 Mutation の設定（usePurchaseFlow と検証スクリプトで共通に使う）。
// FE-02 の Mutation 規約: 開始時のセッションを variables で受け取り、通信の直前・副作用の直前に照合する。
import type { QueryClient } from '@tanstack/react-query'
import type { AuthSessionRef } from '@/features/auth'
import { ApiAbortError } from '@/lib/api-client'
import { prepareMockPurchase } from '../mocks/marketplace-mock'
import { purchaseItem } from '../api/purchase-item'
import type { Transaction } from '../types'
import { transactionKeys } from './query-keys'

export type PurchaseVariables = {
  /** 購入ボタンを押した時点で captureSession() で捕捉したセッション。 */
  session: AuthSessionRef
  itemId: string
  name?: string
  /** 購入確認画面に表示した価格。必ず送信する。 */
  expectedPrice: number
}

type SessionCheck = { isCurrentSession: (ref: AuthSessionRef) => boolean }

export function buildPurchaseMutationOptions({ queryClient, auth }: { queryClient: QueryClient; auth: SessionCheck }) {
  return {
    // 購入は自動で再送しない（結果不明時は §6.1 の確認フローで扱う）
    retry: false as const,
    mutationFn: ({ session, itemId, expectedPrice, name }: PurchaseVariables): Promise<Transaction> => {
      // 通信の直前に照合する（この後の呼び出しまでに await を挟まない）
      if (!auth.isCurrentSession(session)) return Promise.reject(new ApiAbortError())
      // isSessionActive: モックが状態を変更する直前（往路の遅延の後）にも照合する（暫定・モック専用）
      if (name) prepareMockPurchase(itemId, name, expectedPrice)
      return purchaseItem({
        itemId,
        expectedPrice,
        actorUid: session.uid,
        isSessionActive: () => auth.isCurrentSession(session),
      })
    },
    onSuccess: (transaction: Transaction, { session }: PurchaseVariables) => {
      if (!auth.isCurrentSession(session)) return
      queryClient.setQueryData(transactionKeys.detail(session.uid, transaction.id), transaction)
      void queryClient.invalidateQueries({ queryKey: transactionKeys.lists(session.uid) })
    },
  }
}
