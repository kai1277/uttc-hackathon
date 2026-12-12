import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import { getTransactions } from '../api/get-transactions'
import type { TransactionListParams } from '../types'
import { transactionKeys } from './query-keys'

/** 自分の取引一覧（購入履歴は role: 'buyer'、販売履歴は role: 'seller'）。ログイン中のみ取得する。 */
export function useTransactions(params: TransactionListParams) {
  const { status, user } = useAuth()
  const uid = user?.uid ?? ''
  return useQuery({
    queryKey: transactionKeys.list(uid, params),
    queryFn: ({ signal }) => getTransactions(params, { actorUid: uid, signal }),
    enabled: status === 'signed-in',
    placeholderData: keepPreviousData,
    // 取引相手の操作でも状態が変わるため、画面を開くたびに最新を取得する
    staleTime: 0,
  })
}
