import { useState } from 'react'

type ProductImageProps = {
  src: string | null
  /** 画像の代替テキスト。空文字なら装飾扱い（リンク内で商品名が読み上げられる場合など）。 */
  alt: string
  className?: string
  loading?: 'lazy' | 'eager'
}

/** 商品画像。画像がない・読み込めない場合は「画像なし」のプレースホルダーを表示する。 */
export function ProductImage({ src, alt, className, loading }: ProductImageProps) {
  // 読み込みに失敗した URL。src が変わればプレースホルダーから画像表示に戻る
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const classes = ['product-image', className].filter(Boolean).join(' ')

  if (src === null || src === failedSrc) {
    const a11y = alt === '' ? { 'aria-hidden': true } : { role: 'img', 'aria-label': `${alt}（画像なし）` }
    return (
      <div className={`${classes} product-image--empty`} data-testid="product-image-placeholder" {...a11y}>
        <span>画像なし</span>
      </div>
    )
  }

  return (
    <img
      className={classes}
      src={src}
      alt={alt}
      width={480}
      height={480}
      loading={loading}
      onError={() => setFailedSrc(src)}
    />
  )
}
