import { useState } from 'react'
import { Link } from 'react-router'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Loading } from '@/components/ui/Loading'
import { paths } from '@/config/paths'
import { useTransactions } from '../hooks/use-transactions'
import type { TransactionRole } from '../types'
import { formatDateTime, formatPrice } from '../utils/format'
import { ItemImage } from './ItemImage'
import { StatusBadge } from './StatusBadge'
import './transactions.css'

const PAGE_SIZE = 10

type TransactionHistoryListProps = {
  /** buyer: 購入履歴 / seller: 販売履歴 */
  role: TransactionRole
}

/** 購入履歴・販売履歴（T2）。各取引から取引詳細へ移動できる。 */
export function TransactionHistoryList({ role }: TransactionHistoryListProps) {
  const [offset, setOffset] = useState(0)
  const query = useTransactions({ role, limit: PAGE_SIZE, offset })
  const label = role === 'buyer' ? '購入履歴' : '販売履歴'

  if (query.isError) return <ErrorMessage title={`${label}を取得できませんでした`} error={query.error} onRetry={() => void query.refetch()} />
  if (query.isPending) return <Loading label={`${label}を読み込み中…`} />
  const { items, total } = query.data
  if (total === 0) return <p className="tx-note">{role === 'buyer' ? 'まだ購入した商品はありません。' : 'まだ売れた商品はありません。'}</p>

  return (
    <>
      <ul className="tx-list" aria-label={label}>
        {items.map((tx) => (
          <li key={tx.id}>
            <Link className="tx-list-link" to={paths.transaction.getHref(tx.id)}>
              <ItemImage className="tx-thumb" url={tx.item.thumbnail_url} alt={tx.item.name} />
              <span className="tx-list-body">
                <span className="tx-list-name">{tx.item.name}</span>
                <span className="tx-list-meta">
                  {formatPrice(tx.price)} ・ {role === 'buyer' ? `出品者: ${tx.seller.display_name}` : `購入者: ${tx.buyer.display_name}`} ・{' '}
                  {formatDateTime(tx.created_at)}
                </span>
              </span>
              <StatusBadge kind="transaction" status={tx.status} />
            </Link>
          </li>
        ))}
      </ul>
      {total > PAGE_SIZE && (
        <div className="tx-pager">
          <button type="button" className="tx-button" disabled={offset === 0 || query.isFetching} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>
            前へ
          </button>
          <span className="tx-list-meta">
            {offset + 1}〜{Math.min(offset + PAGE_SIZE, total)} 件 / 全 {total} 件
          </span>
          <button type="button" className="tx-button" disabled={offset + PAGE_SIZE >= total || query.isFetching} onClick={() => setOffset(offset + PAGE_SIZE)}>
            次へ
          </button>
        </div>
      )}
    </>
  )
}
