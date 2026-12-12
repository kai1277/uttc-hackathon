import { useQuery } from '@tanstack/react-query'
import { imageQueryOptions } from '@/hooks/use-signed-images'
import { getProducts } from '../api/get-products'
import type { ProductListFilters } from '../types'
import { productKeys } from './query-keys'
export function useProducts(filters: ProductListFilters, enabled: boolean) {
  return useQuery({
    ...imageQueryOptions,
    queryKey: [...productKeys.list(), filters],
    enabled,
    queryFn: ({ signal }) => getProducts(filters, signal),
  })
}
