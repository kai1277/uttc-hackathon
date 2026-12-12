import { imageQueryOptions } from '@/hooks/use-signed-images'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import { getItem } from '../api/get-item'
import { listingKeys } from './query-keys'

/** 商品詳細（編集画面の初期値）。itemId は検証済みの UUID（null なら取得しない）。 */
export function useItem(itemId: string | null) {
  const { status, user } = useAuth()
  const uid = user?.uid ?? ''
  return useQuery({
    ...imageQueryOptions,
    queryKey: listingKeys.item(uid, itemId ?? ''),
    queryFn: ({ signal }) => getItem(itemId ?? '', { signal }),
    enabled: status === 'signed-in' && uid !== '' && itemId !== null,
  })
}
