import { useSearchParams } from 'react-router'
import type { ProductListFilters } from '../types'
import { parseProductListParams, toProductListParams } from '../utils/list-search-params'

/**
 * 一覧画面の絞り込み条件を URL Search Params で管理する。
 * 再読み込みや詳細画面から戻った場合も条件が復元される。
 */
export function useProductListFilters() {
  const [searchParams, setSearchParams] = useSearchParams()
  const filters = parseProductListParams(searchParams)

  /** 条件を部分的に更新する。replace: true なら履歴を積まない（選択の切り替え用）。 */
  const updateFilters = (changes: Partial<ProductListFilters>, options?: { replace?: boolean }) => {
    setSearchParams(toProductListParams({ ...filters, offset: 0, ...changes }), { replace: options?.replace ?? false })
  }

  const resetFilters = () => {
    setSearchParams(new URLSearchParams())
  }

  return { filters, updateFilters, resetFilters }
}
