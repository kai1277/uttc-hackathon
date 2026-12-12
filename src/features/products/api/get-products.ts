// 商品一覧の取得。
// 【暫定】正式な商品 API（ARCH-01）が未確定のため、モックデータを非同期に返している。
// 契約確定後はこの関数の中身だけを置き換える（呼び出し側の hooks・コンポーネントは変更しない想定）:
//   1. apiClient.get('/api/...', { signal }) で取得する（戻り値は unknown）
//   2. utils/type-guards の isRecord 等で snake_case の DTO を実行時に検証する
//   3. ProductSummary（UI モデル）に変換して返す
// 検索・絞り込み・ページネーションをサーバー側で行う場合は、引数と Query Key に条件を追加する。
import { ApiAbortError } from '@/lib/api-client'
import { mockProducts } from '../mocks/products'
import type { ProductSummary } from '../types'

export async function getProducts(signal?: AbortSignal): Promise<ProductSummary[]> {
  await Promise.resolve()
  // 実 API と同様に、キャンセル時は ApiAbortError とする
  if (signal?.aborted) throw new ApiAbortError()
  // キャッシュ側での変更がモックに波及しないよう、新しいオブジェクトを返す
  return mockProducts.map(({ id, title, price, thumbnailUrl, categoryLabel }) => ({
    id,
    title,
    price,
    thumbnailUrl,
    categoryLabel,
  }))
}
