import { ProductListView } from '@/features/products'

// ホーム・商品一覧（検索・絞り込み・並び替えを含む）。
export function HomeRoute() {
  return (
    <>
      <div className="page-header">
        <h1>商品一覧</h1>
        {/* 【暫定】正式な商品 API に接続するまではモックデータを表示しているため明示する（API 接続時に削除） */}
        <p className="sub" role="note">
          表示している商品は画面確認用のサンプルデータです。実際には出品されていません。
        </p>
      </div>
      <ProductListView />
    </>
  )
}
