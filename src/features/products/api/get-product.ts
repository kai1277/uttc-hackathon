import { apiClient, ApiError, ApiResponseFormatError } from '@/lib/api-client'
import { parseItemDetail } from '@/features/listings'
export async function getProduct(id: string, signal?: AbortSignal, auth = false) {
  const path = '/api/items/' + encodeURIComponent(id)
  try {
    const item = parseItemDetail(await apiClient.get(path, { auth, signal }))
    if (item.id !== id) throw new ApiResponseFormatError({ url: path, status: 200, problem: 'invalid-json' })
    return item.status === 'withdrawn' && !auth ? null : item
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null
    throw error
  }
}
