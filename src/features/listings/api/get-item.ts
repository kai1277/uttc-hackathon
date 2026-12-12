import { apiClient, ApiResponseFormatError } from '@/lib/api-client'
import type { ItemDetail } from '../types'
import { parseItemDetail } from './parsers'

export async function getItem(itemId: string, { signal }: { signal?: AbortSignal } = {}): Promise<ItemDetail> {
  const data = parseItemDetail(await apiClient.get('/api/items/' + encodeURIComponent(itemId), { auth: true, signal }))
  if (data.id !== itemId) throw new ApiResponseFormatError({ status: 200, url: '/api/items', problem: 'invalid-json' })
  return data
}
