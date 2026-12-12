import { Loading } from '@/components/ui/Loading'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { useProductListFilters } from '../hooks/use-product-list-filters'
import { useProducts } from '../hooks/use-products'
import { useCategories } from '@/features/listings'
import { useSignedImages } from '@/hooks/use-signed-images'
import { defaultProductListFilters } from '../utils/list-search-params'
import { ProductCard } from './ProductCard'
import { ProductSearchForm } from './ProductSearchForm'
import './products.css'

/** 商品一覧（検索・絞り込み・並び替えを含む）。見出しはルート側で表示する。 */
export function ProductListView() {
  const { filters: urlFilters, updateFilters, resetFilters } = useProductListFilters()
  const cats = useCategories()
  const categoryLabels = cats.data ?? []
  const category =
    categoryLabels.find((c) => c.id === urlFilters.category || c.name === urlFilters.category)?.id ?? null
  const filters = { ...urlFilters, category }
  const productsQuery = useProducts(filters, cats.isSuccess)
  const images = useSignedImages(JSON.stringify(filters), productsQuery)
  if (cats.isError)
    return (
      <ErrorMessage title="カテゴリを取得できませんでした" error={cats.error} onRetry={() => void cats.refetch()} />
    )

  if (productsQuery.isError && (!productsQuery.data || images.expired)) {
    return (
      <ErrorMessage
        title="商品一覧を取得できませんでした"
        error={productsQuery.error}
        onRetry={() => void productsQuery.refetch()}
      />
    )
  }
  if (productsQuery.isPending || cats.isPending || images.expired) {
    return productsQuery.fetchStatus === 'paused' ? (
      <p className="product-status" role="status">
        ネットワークの接続を待っています
      </p>
    ) : (
      <Loading label="商品を読み込み中…" />
    )
  }

  const { items: products, total, offset, limit } = productsQuery.data
  const visibleProducts = products.map((i) => ({
    id: i.id,
    title: i.name,
    price: i.price,
    thumbnailUrl: i.thumbnail_url,
    categoryLabel: categoryLabels.find((c) => c.id === i.category_id)?.name ?? '',
  }))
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
        {isFiltered ? `検索結果 ${total} 件` : `${total} 件の商品`}
        {filters.keyword !== '' && <span className="product-result-keyword">（キーワード: {filters.keyword}）</span>}
      </p>

      {!isFiltered && products.length === 0 ? (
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
        <ul onErrorCapture={images.onErrorCapture} className="product-grid">
          {visibleProducts.map((product) => (
            <li key={product.id}>
              <ProductCard product={product} />
            </li>
          ))}
        </ul>
      )}
      {categoryLabels.length === 0 && <p>カテゴリがありません</p>}
      {(offset > 0 || offset + limit < total) && (
        <nav>
          <button disabled={!offset} onClick={() => updateFilters({ offset: Math.max(0, offset - limit) })}>
            前へ
          </button>
          <button
            disabled={offset + limit >= total || offset + limit > 10000}
            onClick={() => updateFilters({ offset: offset + limit })}
          >
            次へ
          </button>
        </nav>
      )}
    </>
  )
}
