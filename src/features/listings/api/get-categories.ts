import { apiClient } from '@/lib/api-client'
import type { Category } from '../types'
import { parseCategoryList } from './parsers'

export async function getCategories({ signal }: { signal?: AbortSignal } = {}): Promise<Category[]> {
  return parseCategoryList(await apiClient.get('/api/categories', { signal }))
}
