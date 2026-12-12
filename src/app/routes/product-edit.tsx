import { useParams } from 'react-router'
import { EditListingView } from '@/features/listings'

// 商品の編集・取り下げ。productId の検証は listings feature 側で行う。
export function ProductEditRoute() {
  const { productId } = useParams<'productId'>()
  return (
    <section>
      <div className="page-header">
        <h1>商品の編集</h1>
      </div>
      <EditListingView itemId={productId} />
    </section>
  )
}
