import { mockGetCategories } from '../mocks/mock-backend'
import type { Category } from '../types'
import { parseCategoryList } from './parsers'

/**
 * I6. GET /api/categories（認証不要）。
 * 【暫定モック】正式 API 接続時: `apiClient.get('/api/categories', { signal })` に置き換える。
 */
export async function getCategories({ signal }: { signal?: AbortSignal } = {}): Promise<Category[]> {
  return parseCategoryList(await mockGetCategories(signal))
}
