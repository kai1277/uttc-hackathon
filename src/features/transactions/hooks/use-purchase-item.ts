import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import { getPurchaseItem } from '../api/get-item'
import { transactionKeys } from './query-keys'

/**
 * 購入確認画面の商品。表示している価格がそのまま expected_price になるため、
 * 画面を開いた後は自動で再取得しない（価格の変更は購入の 409 price_changed と購入状況の確認で明示的に反映する）。
 * 画面を開くたびに最新を取得する（gcTime: 0）。data が null なら存在しない・取り下げ済み。
 */
export function usePurchaseItem(itemId: string | null) {
  const { status, user } = useAuth()
  const uid = user?.uid ?? ''
  return useQuery({
    queryKey: transactionKeys.purchaseItem(uid, itemId ?? ''),
    queryFn: ({ signal }) => (itemId === null ? null : getPurchaseItem(itemId, { actorUid: uid, signal })),
    enabled: status === 'signed-in' && itemId !== null,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnReconnect: false,
  })
}
