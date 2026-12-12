import { apiClient } from '@/lib/api-client'
import { normalizeKeyword } from '../utils/list-search-params'
import { parsePage } from '@/features/listings'
import type { ProductListFilters } from '../types'
export async function getProducts(filters: ProductListFilters, signal?: AbortSignal) {
  return parsePage(
    await apiClient.get('/api/items', {
      signal,
      query: {
        q: normalizeKeyword(filters.keyword) || undefined,
        category_id: filters.category,
        sort: filters.sort === 'default' ? 'newest' : filters.sort.replace('-', '_'),
        limit: 20,
        offset: filters.offset ?? 0,
      },
    }),
  )
}
