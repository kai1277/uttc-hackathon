import { useQuery } from '@tanstack/react-query'
import { useMe, useAuth } from '@/features/auth'
import { imageQueryOptions } from '@/hooks/use-signed-images'
import { getProduct } from '../api/get-product'
import { productKeys } from './query-keys'
export function useProduct(id: string | null) {
  const { user } = useAuth()
  const me = useMe()
  const key = productKeys.detail(id ?? '')
  const publicDetail = useQuery({
    ...imageQueryOptions,
    queryKey: [...key, 'public'],
    enabled: !!id,
    queryFn: ({ signal }) => getProduct(id ?? '', signal),
  })
  const checkOwner = !!id && !!user && me.isSuccess && publicDetail.data === null && !publicDetail.isError
  const owner = useQuery({
    ...imageQueryOptions,
    queryKey: [...key, 'owner', user?.uid],
    enabled: checkOwner,
    queryFn: async ({ signal }) => {
      const item = await getProduct(id ?? '', signal, true)
      return item?.status === 'withdrawn' && item.seller.id !== me.data?.id ? null : item
    },
  })
  return checkOwner ? owner : publicDetail
}
