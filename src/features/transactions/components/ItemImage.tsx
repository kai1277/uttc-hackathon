import { useState } from 'react'
import './transactions.css'

type ItemImageProps = { url: string | null; alt: string; className?: string }

/** 商品画像。URL がない・読み込みに失敗した場合は代替表示（署名付き URL の再取得は正式 API 接続時に検討）。 */
export function ItemImage({ url, alt, className = 'tx-image' }: ItemImageProps) {
  const [failed, setFailed] = useState(false)
  if (url === null || failed) {
    return (
      <div className={`${className} tx-image--empty`} role="img" aria-label={`${alt}（画像なし）`}>
        画像なし
      </div>
    )
  }
  return <img className={className} src={url} alt={alt} onError={() => setFailed(true)} />
}
