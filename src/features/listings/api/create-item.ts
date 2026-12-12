import { apiClient } from '@/lib/api-client'
import type { ItemCreate, ItemDetail } from '../types'
import { parseItemDetail } from './parsers'

export async function createItem(input: ItemCreate): Promise<ItemDetail> {
  return parseItemDetail(await apiClient.post('/api/items', input, { auth: true }))
}
