import { useId, type FormEvent } from 'react'
import type { ProductListFilters, ProductSort } from '../types'
import { KEYWORD_MAX_LENGTH } from '../utils/list-search-params'

const sortOptions: { value: ProductSort; label: string }[] = [
  { value: 'default', label: '標準' },
  { value: 'price-asc', label: '価格の安い順' },
  { value: 'price-desc', label: '価格の高い順' },
]

const isProductSort = (value: string): value is ProductSort => sortOptions.some((o) => o.value === value)

type ProductSearchFormProps = {
  filters: ProductListFilters
  categoryLabels: readonly { id: string; name: string }[]
  canReset: boolean
  onSearch: (keyword: string) => void
  onCategoryChange: (category: string | null) => void
  onSortChange: (sort: ProductSort) => void
  onReset: () => void
}

/** キーワード検索・カテゴリ絞り込み・並び替えのフォーム。状態は持たず、親（URL）の条件を表示する。 */
export function ProductSearchForm({
  filters,
  categoryLabels,
  canReset,
  onSearch,
  onCategoryChange,
  onSortChange,
  onReset,
}: ProductSearchFormProps) {
  const id = useId()

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const value = new FormData(event.currentTarget).get('q')
    onSearch(typeof value === 'string' ? value : '')
  }

  return (
    <form className="product-search card" role="search" aria-label="商品の検索" onSubmit={handleSubmit}>
      <div className="product-search-field product-search-keyword">
        <label htmlFor={`${id}-q`}>キーワード</label>
        <div className="product-search-keyword-row">
          <input
            // URL の条件が変わった場合（リセット・戻る等）に入力欄を作り直して同期する
            key={filters.keyword}
            id={`${id}-q`}
            name="q"
            type="search"
            defaultValue={filters.keyword}
            maxLength={KEYWORD_MAX_LENGTH}
            placeholder="商品名で検索（5語まで）"
            autoComplete="off"
          />
          <button type="submit">検索</button>
        </div>
      </div>
      <div className="product-search-field">
        <label htmlFor={`${id}-category`}>カテゴリ</label>
        <select
          id={`${id}-category`}
          value={filters.category ?? ''}
          onChange={(e) => onCategoryChange(e.target.value === '' ? null : e.target.value)}
        >
          <option value="">すべてのカテゴリ</option>
          {categoryLabels.map((label) => (
            <option key={label.id} value={label.id}>
              {label.name}
            </option>
          ))}
        </select>
      </div>
      <div className="product-search-field">
        <label htmlFor={`${id}-sort`}>並び替え</label>
        <select
          id={`${id}-sort`}
          value={filters.sort}
          onChange={(e) => {
            if (isProductSort(e.target.value)) onSortChange(e.target.value)
          }}
        >
          {sortOptions.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </div>
      {canReset && (
        <div className="product-search-actions">
          <button type="button" className="product-button-secondary" onClick={onReset}>
            条件をリセット
          </button>
        </div>
      )}
    </form>
  )
}
