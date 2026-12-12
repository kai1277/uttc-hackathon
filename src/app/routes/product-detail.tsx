import { useParams } from 'react-router'
import { ProductDetailView } from '@/features/products'

// 商品詳細。productId の検証は products feature 側で行う。
export function ProductDetailRoute() {
  const { productId } = useParams<'productId'>()
  return (
    <>
      {/* 【暫定】正式な商品 API に接続するまではモックデータを表示しているため明示する（API 接続時に削除） */}
      <p className="sub" role="note">
        表示している商品は画面確認用のサンプルデータです。実際には出品されていません。
      </p>
      <ProductDetailView productId={productId} />
    </>
  )
}
