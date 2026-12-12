import type { ItemStatus, TransactionRole, TransactionStatus } from '../types'

const yen = new Intl.NumberFormat('ja-JP', { style: 'currency', currency: 'JPY', maximumFractionDigits: 0 })
/** 日本円の整数を表示用にする（例: 1800 → "￥1,800"）。 */
export const formatPrice = (price: number) => yen.format(price)

const dateTime = new Intl.DateTimeFormat('ja-JP', {
  timeZone: 'Asia/Tokyo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})
/** UTC の ISO 8601 文字列を日本時間で表示する。解釈できない値は「—」。 */
export function formatDateTime(value: string | null): string {
  if (value === null) return '—'
  const time = Date.parse(value)
  return Number.isNaN(time) ? '—' : dateTime.format(time)
}

/** 表示ラベル（api-contract.md §2.2）。 */
export const ITEM_STATUS_LABELS: Record<ItemStatus, string> = {
  listed: '販売中',
  reserved: '取引中',
  sold: '売り切れ',
  withdrawn: '出品取り消し',
}

export const TRANSACTION_STATUS_LABELS: Record<TransactionStatus, string> = {
  purchased: '発送待ち',
  shipped: '受取待ち',
  completed: '取引完了',
  cancelled: 'キャンセル',
}

export const ROLE_LABELS: Record<TransactionRole, string> = {
  buyer: '購入者',
  seller: '出品者',
}
