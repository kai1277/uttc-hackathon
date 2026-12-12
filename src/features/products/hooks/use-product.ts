import { useQuery } from '@tanstack/react-query'
import { getProduct } from '../api/get-product'
import { productKeys } from './query-keys'

/**
 * 商品詳細の取得状態。productId は parseProductId で検証済みの値を渡す。
 * null（不正な ID）の場合は取得しない。data が null なら商品が存在しない。
 */
export function useProduct(productId: string | null) {
  return useQuery({
    queryKey: productKeys.detail(productId ?? ''),
    queryFn: ({ signal }) => (productId === null ? null : getProduct(productId, signal)),
    enabled: productId !== null,
  })
}
