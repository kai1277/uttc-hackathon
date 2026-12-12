// 商品詳細の取得。
// 【暫定】正式な商品 API（ARCH-01）が未確定のため、モックデータを非同期に返している。
// 契約確定後はこの関数の中身だけを置き換える:
//   1. apiClient.get('/api/...', { signal }) で取得する（戻り値は unknown）
//   2. snake_case の DTO を実行時に検証し、ProductDetail（UI モデル）に変換する
//   3. 「商品が存在しない」応答（404 等、形式は契約で確定する）は null に変換し、それ以外の失敗は throw する
import { ApiAbortError } from '@/lib/api-client'
import { mockProducts } from '../mocks/products'
import type { ProductDetail } from '../types'
import { parseProductId } from '../utils/product-id'

/** 商品詳細を返す。商品が存在しない（または ID が UUID でない）場合は null。 */
export async function getProduct(productId: string, signal?: AbortSignal): Promise<ProductDetail | null> {
  await Promise.resolve()
  if (signal?.aborted) throw new ApiAbortError()
  const id = parseProductId(productId)
  if (id === null) return null
  const product = mockProducts.find((p) => p.id === id)
  return product ? { ...product, imageUrls: [...product.imageUrls] } : null
}
