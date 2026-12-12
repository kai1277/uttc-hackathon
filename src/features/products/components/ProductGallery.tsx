import { useState } from 'react'
import { ProductImage } from './ProductImage'

type ProductGalleryProps = {
  title: string
  imageUrls: readonly string[]
}

/** 商品画像の表示。複数ある場合はサムネイルで切り替える。親で商品ごとに key を付けて選択状態をリセットする。 */
export function ProductGallery({ title, imageUrls }: ProductGalleryProps) {
  const [selectedIndex, setSelectedIndex] = useState(0)
  const total = imageUrls.length
  const index = selectedIndex < total ? selectedIndex : 0

  if (total === 0) {
    return (
      <div className="product-gallery">
        <ProductImage src={null} alt={title} className="product-gallery-main" />
      </div>
    )
  }

  return (
    <div className="product-gallery">
      <ProductImage
        src={imageUrls[index]}
        alt={total > 1 ? `${title}の画像（${index + 1}/${total}枚目）` : `${title}の画像`}
        className="product-gallery-main"
      />
      {total > 1 && (
        <ul className="product-gallery-thumbs" aria-label="商品画像の切り替え">
          {imageUrls.map((url, i) => (
            <li key={`${i}-${url}`}>
              <button
                type="button"
                className="product-gallery-thumb"
                aria-label={`${i + 1}枚目の画像を表示`}
                aria-pressed={i === index}
                onClick={() => setSelectedIndex(i)}
              >
                <ProductImage src={url} alt="" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
