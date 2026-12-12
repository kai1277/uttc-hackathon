const yenFormatter = new Intl.NumberFormat('ja-JP', {
  style: 'currency',
  currency: 'JPY',
  maximumFractionDigits: 0,
})

/** 日本円の整数を表示用の文字列にする（例: 1800 → "￥1,800"）。 */
export function formatPrice(price: number): string {
  return yenFormatter.format(price)
}
