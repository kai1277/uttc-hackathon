import { useParams } from 'react-router'
import { EditListingView } from '@/features/listings'

// 商品の編集・取り下げ。productId の検証は listings feature 側で行う。
export function ProductEditRoute() {
  const { productId } = useParams<'productId'>()
  return (
    <section>
      <div className="page-header">
        <h1>商品の編集</h1>
        {/* 【暫定】正式な商品 API に接続するまではモックで動作しているため明示する（API 接続時に削除） */}
        <p className="sub" role="note">
          現在は画面確認用のモックで動作しています。変更内容はこのブラウザ内にのみ保持されます。
        </p>
      </div>
      <EditListingView itemId={productId} />
    </section>
  )
}
