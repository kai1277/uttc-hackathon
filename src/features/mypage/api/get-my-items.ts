// U5 GET /api/users/{user_id}/items — 自分の出品一覧。
// status を省略すると withdrawn（取り下げ済み）を除く。取り下げ済みは status=withdrawn で取得する（本人のみ）。
import { marketplaceRequest } from '@/features/transactions'
import type { MyItemPage, MyItemsFilter } from '../types'
import { parseMyItemPage } from './parse'

export async function getMyItems(
  userId: string,
  params: { filter: MyItemsFilter; limit: number; offset: number },
  options: { actorUid: string; signal?: AbortSignal },
): Promise<MyItemPage> {
  const path = `/api/users/${encodeURIComponent(userId)}/items`
  const body = await marketplaceRequest(path, {
    query: { status: params.filter === 'withdrawn' ? 'withdrawn' : undefined, limit: params.limit, offset: params.offset },
    signal: options.signal,
    actorUid: options.actorUid,
  })
  return parseMyItemPage(body, path)
}
