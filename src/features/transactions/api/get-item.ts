// I2 GET /api/items/{item_id} — 商品詳細（購入確認・購入状況の確認に必要な項目のみ）。
import { apiClient, ApiError, ApiResponseFormatError } from '@/lib/api-client'
import type { PurchaseItem } from '../types'
import { parsePurchaseItem } from './parse'

/** 商品を返す。存在しない・取り下げ済み（404）の場合は null。 */
export async function getPurchaseItem(itemId: string, options: { signal?: AbortSignal }): Promise<PurchaseItem | null> {
  const path = `/api/items/${encodeURIComponent(itemId)}`
  try {
    const body = await apiClient.get(path, { signal: options.signal })
    const item = parsePurchaseItem(body, path)
    if (item.id !== itemId) throw new ApiResponseFormatError({ status: 200, url: path, problem: 'invalid-json' })
    return item.status === 'withdrawn' ? null : item
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null
    throw error
  }
}
