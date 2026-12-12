import { Link, useLocation } from 'react-router'
import { paths } from '@/config/paths'
import type { ProductSummary } from '../types'
import { formatPrice } from '../utils/format-price'
import { createListLinkState } from '../utils/list-search-params'
import { ProductImage } from './ProductImage'

type ProductCardProps = {
  product: ProductSummary
}

/** 商品カード。カード全体を 1 つのリンクにし、内部に操作要素を入れない。 */
export function ProductCard({ product }: ProductCardProps) {
  const location = useLocation()
  return (
    <Link
      className="product-card"
      to={paths.productDetail.getHref(product.id)}
      // 詳細画面の「一覧に戻る」で現在の検索条件を復元するため、一覧の search を渡す
      state={createListLinkState(location.search)}
    >
      {/* 商品名はリンクのテキストとして読み上げられるため、画像は装飾扱い（alt=""）にする */}
      <ProductImage src={product.thumbnailUrl} alt="" className="product-card-image" loading="lazy" />
      <span className="product-card-body">
        <span className="product-card-title">{product.title}</span>
        <span className="product-card-price">{formatPrice(product.price)}</span>
        <span className="product-card-category">{product.categoryLabel}</span>
      </span>
    </Link>
  )
}
