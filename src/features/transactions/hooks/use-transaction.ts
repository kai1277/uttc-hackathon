import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import { getTransaction } from '../api/get-transaction'
import { transactionKeys } from './query-keys'

/** 取引詳細。transactionId は検証済み（UUID）の値。data が null なら存在しない（または当事者ではない）。 */
export function useTransaction(transactionId: string | null) {
  const { status, user } = useAuth()
  const uid = user?.uid ?? ''
  return useQuery({
    queryKey: transactionKeys.detail(uid, transactionId ?? ''),
    queryFn: ({ signal }) => (transactionId === null ? null : getTransaction(transactionId, { actorUid: uid, signal })),
    enabled: status === 'signed-in' && transactionId !== null,
    // 取引相手の操作でも状態が変わるため、画面を開くたびに最新を取得する
    staleTime: 0,
  })
}
