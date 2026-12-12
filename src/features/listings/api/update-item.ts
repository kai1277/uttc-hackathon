import { apiClient, ApiResponseFormatError } from '@/lib/api-client'
import type { ItemDetail, ItemUpdate } from '../types'
import { parseItemDetail } from './parsers'

export async function updateItem(itemId: string, input: ItemUpdate): Promise<ItemDetail> {
  const data = parseItemDetail(await apiClient.patch('/api/items/' + encodeURIComponent(itemId), input, { auth: true }))
  if (data.id !== itemId) throw new ApiResponseFormatError({ status: 200, url: '/api/items', problem: 'invalid-json' })
  return data
}
