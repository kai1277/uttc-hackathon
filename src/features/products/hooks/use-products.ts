import { useQuery } from '@tanstack/react-query'
import { getProducts } from '../api/get-products'
import { productKeys } from './query-keys'

/** 商品一覧の取得状態（リトライ等は共通 QueryClient の既定に従う）。 */
export function useProducts() {
  return useQuery({
    queryKey: productKeys.list(),
    queryFn: ({ signal }) => getProducts(signal),
  })
}
