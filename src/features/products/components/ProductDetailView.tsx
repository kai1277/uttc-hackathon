import { ApiError } from '@/lib/api-client'
import { useMe } from '@/features/auth'
import { CONDITION_LABELS, STATUS_LABELS } from '@/features/listings'
import { useSignedImages } from '@/hooks/use-signed-images'
import { Link, useLocation } from 'react-router'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Loading } from '@/components/ui/Loading'
import { paths } from '@/config/paths'
import { useProduct } from '../hooks/use-product'
import { formatPrice } from '../utils/format-price'
import { readListSearchFromState } from '../utils/list-search-params'
import { parseProductId } from '../utils/product-id'
import { ProductGallery } from './ProductGallery'
import './products.css'

type ProductDetailViewProps = {
  /** ルートパラメータの値（未検証）。UUID でない場合は取得せず「見つかりません」を表示する。 */
  productId: string | undefined
}

export function ProductDetailView({ productId: rawProductId }: ProductDetailViewProps) {
  const location = useLocation()
  const productId = parseProductId(rawProductId)
  const productQuery = useProduct(productId)
  // 一覧から遷移した場合は元の検索条件で戻る。直接アクセス時は通常の一覧に戻る
  const me = useMe()
  const images = useSignedImages(productId ?? '', productQuery)
  const backTo = { pathname: paths.home.getHref(), search: readListSearchFromState(location.state) }

  const backLink = (
    <p className="product-back">
      <Link to={backTo}>← 商品一覧に戻る</Link>
    </p>
  )

  const notFound = (
    <>
      {backLink}
      <section className="card product-not-found">
        <h1>商品が見つかりません</h1>
        <p>商品が削除されたか、URL が正しくない可能性があります。</p>
      </section>
    </>
  )

  if (productId === null) return notFound

  if (
    productQuery.isError &&
    (!productQuery.data ||
      images.expired ||
      (productQuery.error instanceof ApiError && productQuery.error.status < 500))
  ) {
    return (
      <>
        {backLink}
        <ErrorMessage
          title="商品情報を取得できませんでした"
          error={productQuery.error}
          onRetry={() => void productQuery.refetch()}
        />
      </>
    )
  }
  if (productQuery.isPending || images.expired) {
    return (
      <>
        {backLink}
        {productQuery.fetchStatus === 'paused' ? (
          <p className="product-status" role="status">
            ネットワークの接続を待っています
          </p>
        ) : (
          <Loading label="商品情報を読み込み中…" />
        )}
      </>
    )
  }

  const product = productQuery.data
  if (product === null) return notFound

  return (
    <>
      {backLink}
      <article onErrorCapture={images.onErrorCapture} className="card product-detail">
        <ProductGallery key={product.id} title={product.name} imageUrls={product.images.map((i) => i.url)} />
        <div className="product-detail-info">
          <p className="product-detail-category">{product.category.name}</p>
          <h1 className="product-detail-title">{product.name}</h1>
          <p className="product-detail-price">{formatPrice(product.price)}</p>
          <p>
            {product.brand} ・ {CONDITION_LABELS[product.condition]} ・ {STATUS_LABELS[product.status]}
          </p>
          <p>出品者 {product.seller.display_name}</p>
          {product.status === 'listed' &&
            (me.data?.id === product.seller.id ? (
              <Link to={paths.productEdit.getHref(product.id)}>商品を編集する</Link>
            ) : (
              <Link to={paths.productPurchase.getHref(product.id)}>購入確認へ進む</Link>
            ))}
          <section className="product-detail-description">
            <h2>商品の説明</h2>
            <p>{product.description}</p>
          </section>
        </div>
      </article>
    </>
  )
}
