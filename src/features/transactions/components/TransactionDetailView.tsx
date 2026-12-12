import { useState } from 'react'
import { Link } from 'react-router'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Loading } from '@/components/ui/Loading'
import { paths } from '@/config/paths'
import { useAuth } from '@/features/auth'
import { ApiAbortError, ApiError } from '@/lib/api-client'
import { getApiErrorCode } from '../api/parse'
import { useTransaction } from '../hooks/use-transaction'
import { useTransactionAction } from '../hooks/use-transaction-action'
import type { Transaction, TransactionAction } from '../types'
import { formatDateTime, formatPrice, ROLE_LABELS } from '../utils/format'
import { parseUuid } from '../utils/ids'
import { availableActions } from '../utils/transaction-rules'
import { ItemImage } from './ItemImage'
import { StatusBadge } from './StatusBadge'
import './transactions.css'

type TransactionDetailViewProps = {
  /** ルートパラメータの値（未検証）。 */
  transactionId: string | undefined
}

/** 取引詳細。当事者以外・存在しない取引は区別せず「見つかりません」を表示する（API も 404）。 */
export function TransactionDetailView({ transactionId: rawId }: TransactionDetailViewProps) {
  const transactionId = parseUuid(rawId)
  const query = useTransaction(transactionId)

  if (transactionId === null) return <NotFound />
  if (query.isError) {
    return <ErrorMessage title="取引情報を取得できませんでした" error={query.error} onRetry={() => void query.refetch()} />
  }
  if (query.isPending) return <Loading label="取引情報を読み込み中…" />
  if (query.data === null) return <NotFound />
  return <TransactionDetail transaction={query.data} />
}

function NotFound() {
  return (
    <section className="card">
      <h1>取引が見つかりません</h1>
      <p>URL が正しくないか、閲覧できない取引です。</p>
      <Link to={paths.mypage.getHref()}>マイページへ</Link>
    </section>
  )
}

const ACTION_LABELS: Record<TransactionAction, string> = {
  ship: '発送したことを通知する',
  complete: '受け取りを確認して取引を完了する',
  cancel: '取引をキャンセルする',
}

const ACTION_DONE: Record<TransactionAction, string> = {
  ship: '発送を通知しました。',
  complete: '取引が完了しました。',
  cancel: '取引をキャンセルしました。',
}

/** 状態ごとの案内（自分の役割に応じて次にすること）。 */
function guidance(tx: Transaction): string {
  switch (tx.status) {
    case 'purchased':
      return tx.my_role === 'seller' ? '商品を発送したら「発送したことを通知する」を押してください。' : '出品者の発送をお待ちください。'
    case 'shipped':
      return tx.my_role === 'buyer' ? '商品が届いたら「受け取りを確認して取引を完了する」を押してください。' : '購入者の受け取り確認をお待ちください。'
    case 'completed':
      return 'この取引は完了しました。'
    case 'cancelled':
      return 'この取引はキャンセルされました。商品は再び販売中になります。'
  }
}

function actionErrorMessage(error: unknown): string {
  const code = getApiErrorCode(error)
  if (code === 'invalid_transaction_status') return '取引の状態が変わったため、この操作はできませんでした。最新の状態を表示しています。'
  if (error instanceof ApiError && error.status === 403) return 'この操作を行う権限がありません。'
  if (error instanceof ApiError && error.status === 404) return '取引が見つかりません。'
  return '操作を完了できませんでした。'
}

function TransactionDetail({ transaction: tx }: { transaction: Transaction }) {
  const { captureSession, isCurrentSession } = useAuth()
  const mutation = useTransactionAction()
  const [result, setResult] = useState<{ kind: 'done'; action: TransactionAction } | { kind: 'error'; error: unknown } | null>(null)
  const actions = availableActions(tx)
  const pending = mutation.isPending

  const run = (action: TransactionAction) => {
    if (mutation.isPending) return
    const session = captureSession() // 操作の時点のセッション
    if (!session) return
    setResult(null)
    mutation.mutate(
      { session, transactionId: tx.id, action },
      {
        onSuccess: () => {
          if (isCurrentSession(session)) setResult({ kind: 'done', action })
        },
        onError: (error) => {
          if (error instanceof ApiAbortError || !isCurrentSession(session)) return
          setResult({ kind: 'error', error })
        },
      },
    )
  }

  return (
    <>
      <p className="tx-back">
        <Link to={paths.mypage.getHref()}>← マイページに戻る</Link>
      </p>
      <article className="card" aria-labelledby="tx-title">
        <h1 id="tx-title">取引詳細</h1>
        <div className="tx-purchase">
          <ItemImage url={tx.item.thumbnail_url} alt={tx.item.name} />
          <div>
            <h2 className="tx-title">
              {tx.my_role === 'buyer' ? (
                <Link to={paths.productDetail.getHref(tx.item.id)}>{tx.item.name}</Link>
              ) : (
                tx.item.name
              )}
            </h2>
            <p className="tx-price">{formatPrice(tx.price)}</p>
            <p>
              <StatusBadge kind="transaction" status={tx.status} />
            </p>
            <p>{guidance(tx)}</p>
            <dl className="tx-dl">
              <dt>あなたの役割</dt>
              <dd data-testid="my-role">{ROLE_LABELS[tx.my_role]}</dd>
              <dt>購入者</dt>
              <dd>{tx.buyer.display_name}</dd>
              <dt>出品者</dt>
              <dd>{tx.seller.display_name}</dd>
              <dt>購入日時</dt>
              <dd>{formatDateTime(tx.created_at)}</dd>
              <dt>発送日時</dt>
              <dd>{formatDateTime(tx.shipped_at)}</dd>
              <dt>完了日時</dt>
              <dd>{formatDateTime(tx.completed_at)}</dd>
              {tx.cancelled_at !== null && (
                <>
                  <dt>キャンセル日時</dt>
                  <dd>{formatDateTime(tx.cancelled_at)}</dd>
                </>
              )}
              <dt>最終更新</dt>
              <dd>{formatDateTime(tx.updated_at)}</dd>
            </dl>
            {result?.kind === 'done' && (
              <p className="tx-callout tx-callout--info" role="status">
                {ACTION_DONE[result.action]}
              </p>
            )}
            {result?.kind === 'error' && (
              <p className="tx-callout tx-callout--warn" role="alert">
                {actionErrorMessage(result.error)}
              </p>
            )}
            {actions.length > 0 && (
              <div className="tx-actions">
                {actions.map((action) => (
                  <button
                    key={action}
                    type="button"
                    className={`tx-button ${action === 'cancel' ? 'tx-button--danger' : 'tx-button--primary'}`}
                    disabled={pending}
                    onClick={() => run(action)}
                  >
                    {pending && mutation.variables?.action === action ? '処理中…' : ACTION_LABELS[action]}
                  </button>
                ))}
              </div>
            )}
            {tx.status === 'purchased' && <p className="tx-note">キャンセルは発送前のみ、購入者・出品者のどちらからでも行えます。</p>}
          </div>
        </div>
      </article>
    </>
  )
}
