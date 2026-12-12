import type { ItemStatus, TransactionStatus } from '../types'
import { ITEM_STATUS_LABELS, TRANSACTION_STATUS_LABELS } from '../utils/format'
import './transactions.css'

type StatusBadgeProps = { kind: 'item'; status: ItemStatus } | { kind: 'transaction'; status: TransactionStatus }

/** 商品・取引の状態の表示（ラベルは api-contract.md §2.2）。 */
export function StatusBadge(props: StatusBadgeProps) {
  const label = props.kind === 'item' ? ITEM_STATUS_LABELS[props.status] : TRANSACTION_STATUS_LABELS[props.status]
  const prefix = props.kind === 'item' ? '商品' : '取引'
  return (
    <span className={`tx-status tx-status--${props.status}`} aria-label={`${prefix}の状態: ${label}`}>
      {label}
    </span>
  )
}
