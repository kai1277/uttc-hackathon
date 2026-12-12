import { useParams } from 'react-router'
import { ProductDetailView } from '@/features/products'

// 商品詳細。productId の検証は products feature 側で行う。
export function ProductDetailRoute() {
  const { productId } = useParams<'productId'>()
  return (
    <>
      <ProductDetailView productId={productId} />
    </>
  )
}
