import { Loading } from '@/components/ui/Loading'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { useProductListFilters } from '../hooks/use-product-list-filters'
import { useProducts } from '../hooks/use-products'
import { applyProductListFilters, getCategoryLabels } from '../utils/filter-products'
import { defaultProductListFilters, resolveCategory } from '../utils/list-search-params'
import { ProductCard } from './ProductCard'
import { ProductSearchForm } from './ProductSearchForm'
import './products.css'

/** 商品一覧（検索・絞り込み・並び替えを含む）。見出しはルート側で表示する。 */
export function ProductListView() {
  const { filters: urlFilters, updateFilters, resetFilters } = useProductListFilters()
  const productsQuery = useProducts()

  if (productsQuery.isError) {
    return (
      <ErrorMessage
        title="商品一覧を取得できませんでした"
        error={productsQuery.error}
        onRetry={() => void productsQuery.refetch()}
      />
    )
  }
  if (productsQuery.isPending) {
    return productsQuery.fetchStatus === 'paused' ? (
      <p className="product-status" role="status">
        ネットワークの接続を待っています
      </p>
    ) : (
      <Loading label="商品を読み込み中…" />
    )
  }

  const products = productsQuery.data
  const categoryLabels = getCategoryLabels(products)
  // URL のカテゴリが一覧に存在しない場合は全カテゴリとして扱う
  const filters = { ...urlFilters, category: resolveCategory(urlFilters.category, categoryLabels) }
  const visibleProducts = applyProductListFilters(products, filters)
  const isFiltered = filters.keyword !== '' || filters.category !== null
  const canReset = isFiltered || filters.sort !== defaultProductListFilters.sort

  return (
    <>
      <ProductSearchForm
        filters={filters}
        categoryLabels={categoryLabels}
        canReset={canReset}
        onSearch={(keyword) => updateFilters({ keyword })}
        onCategoryChange={(category) => updateFilters({ category }, { replace: true })}
        onSortChange={(sort) => updateFilters({ sort }, { replace: true })}
        onReset={resetFilters}
      />

      <p className="product-result-count" role="status" aria-live="polite">
        {isFiltered ? `検索結果 ${visibleProducts.length} 件` : `${visibleProducts.length} 件の商品`}
        {filters.keyword !== '' && <span className="product-result-keyword">（キーワード: {filters.keyword}）</span>}
      </p>

      {products.length === 0 ? (
        <div className="card product-empty">
          <p>現在表示できる商品はありません。</p>
        </div>
      ) : visibleProducts.length === 0 ? (
        <div className="card product-empty" data-testid="product-no-results">
          <p>条件に一致する商品が見つかりませんでした。</p>
          <p className="muted">キーワードやカテゴリを変更してお試しください。</p>
          <button type="button" className="product-button-secondary" onClick={resetFilters}>
            条件をリセット
          </button>
        </div>
      ) : (
        <ul className="product-grid">
          {visibleProducts.map((product) => (
            <li key={product.id}>
              <ProductCard product={product} />
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
