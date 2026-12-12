import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import { getMyItems } from '../api/get-my-items'
import type { MyItemsFilter } from '../types'
import { mypageKeys } from './query-keys'

export const MY_ITEMS_PAGE_SIZE = 10

/**
 * 自分の出品一覧（U5）。userId はアプリ内部のユーザー ID（GET /api/me の id）。
 * 購入・取引の操作で商品の状態が変わるため、画面を開くたびに最新を取得する（staleTime: 0）。
 */
export function useMyItems(userId: string | undefined, filter: MyItemsFilter, offset: number) {
  const { status, user } = useAuth()
  const uid = user?.uid ?? ''
  return useQuery({
    queryKey: mypageKeys.items(uid, userId ?? '', filter, offset),
    queryFn: ({ signal }) => getMyItems(userId ?? '', { filter, limit: MY_ITEMS_PAGE_SIZE, offset }, { actorUid: uid, signal }),
    enabled: status === 'signed-in' && userId !== undefined,
    staleTime: 0,
    placeholderData: keepPreviousData,
  })
}
