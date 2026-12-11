import { useParams } from 'react-router'
import { PagePlaceholder } from '@/components/ui/PagePlaceholder'

// 商品詳細。products feature 実装時に置き換える。
export function ProductDetailRoute() {
  const { productId } = useParams<'productId'>()
  return (
    <PagePlaceholder title="商品詳細">
      <p className="muted">productId: {productId}</p>
    </PagePlaceholder>
  )
}
