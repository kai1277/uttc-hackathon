import { useQuery } from '@tanstack/react-query'
import { getCategories } from '../api/get-categories'
import { listingKeys } from './query-keys'

/** カテゴリ一覧（マスターデータ）。 */
export function useCategories() {
  return useQuery({
    queryKey: listingKeys.categories(),
    queryFn: ({ signal }) => getCategories({ signal }),
    staleTime: 10 * 60 * 1000,
  })
}
