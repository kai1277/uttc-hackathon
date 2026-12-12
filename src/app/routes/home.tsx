import { ProductListView } from '@/features/products'

// ホーム・商品一覧（検索・絞り込み・並び替えを含む）。
export function HomeRoute() {
  return (
    <>
      <div className="page-header">
        <h1>商品一覧</h1>
      </div>
      <ProductListView />
    </>
  )
}
