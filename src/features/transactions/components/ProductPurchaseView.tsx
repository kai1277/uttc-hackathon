import { Link } from 'react-router'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Loading } from '@/components/ui/Loading'
import { env } from '@/config/env'
import { paths } from '@/config/paths'
import { canSubmitInPhase, type PurchaseFlowState, usePurchaseFlow } from '../hooks/use-purchase-flow'
import { usePurchaseItem } from '../hooks/use-purchase-item'
import type { PurchaseItem } from '../types'
import { formatPrice } from '../utils/format'
import { parseUuid } from '../utils/ids'
import { ItemImage } from './ItemImage'
import { MockScenarioPanel } from './MockScenarioPanel'
import { StatusBadge } from './StatusBadge'
import './transactions.css'

type ProductPurchaseViewProps = {
  /** ルートパラメータの値（未検証）。UUID でなければ取得せず「見つかりません」を表示する。 */
  productId: string | undefined
  /**
   * ログイン中の利用者のアプリ内部ユーザー ID（UUID。Firebase UID ではない）。出品者本人かどうかの判定に使う。
   * 【暫定】BE-02 接続前は mypage feature のモック（GET /api/me 相当）から取得した値。
   */
  viewerUserId: string
}

/** 購入確認画面（擬似決済）。表示している価格を expected_price として購入する。 */
export function ProductPurchaseView({ productId: rawId, viewerUserId }: ProductPurchaseViewProps) {
  const itemId = parseUuid(rawId)
  if (itemId === null) return <NotFound />
  return <PurchaseContent key={itemId} itemId={itemId} viewerUserId={viewerUserId} />
}

function NotFound() {
  return (
    <section className="card">
      <h1>商品が見つかりません</h1>
      <p>出品が取り消されたか、URL が正しくない可能性があります。</p>
      <Link to={paths.home.getHref()}>商品一覧へ</Link>
    </section>
  )
}

function PurchaseContent({ itemId, viewerUserId }: { itemId: string; viewerUserId: string }) {
  const itemQuery = usePurchaseItem(itemId)
  const flow = usePurchaseFlow(itemId)
  const backHref = paths.productDetail.getHref(itemId)

  const mockPanel = env.isDevelopment ? <MockScenarioPanel itemId={itemId} /> : null

  // 購入状況の確認中・結果は商品の取得状態より優先して表示する（失敗と誤認させない）
  const outcome = renderOutcome(flow.state, flow.recheck)
  if (outcome) {
    return (
      <>
        {outcome}
        {mockPanel}
      </>
    )
  }

  if (itemQuery.isError) {
    return (
      <ErrorMessage title="商品情報を取得できませんでした" error={itemQuery.error} onRetry={() => void itemQuery.refetch()} />
    )
  }
  if (itemQuery.isPending) return <Loading label="商品情報を読み込み中…" />
  const item = itemQuery.data
  if (item === null) return <NotFound />

  const isOwn = item.seller.id === viewerUserId
  const unavailableReason = isOwn
    ? '自分が出品した商品は購入できません。'
    : item.status !== 'listed'
      ? 'この商品は現在購入できません（販売中ではありません）。'
      : null

  return (
    <>
      <p className="tx-back">
        <Link to={backHref}>← 商品ページに戻る</Link>
      </p>
      <section className="card" aria-labelledby="purchase-title">
        <h1 id="purchase-title">購入内容の確認</h1>
        <div className="tx-purchase">
          <ItemImage url={item.images[0]?.url ?? null} alt={item.name} />
          <div>
            <h2 className="tx-title">{item.name}</h2>
            <p className="tx-price" data-testid="purchase-price">
              {formatPrice(item.price)}
            </p>
            <p>
              出品者: {item.seller.display_name} <StatusBadge kind="item" status={item.status} />
            </p>
            <PurchaseNotices state={flow.state} />
            <div className="tx-callout tx-callout--info" role="note">
              <p>これは擬似決済です。実際の請求・支払いは発生しません。</p>
              <p className="tx-note">購入すると商品は「取引中」になり、出品者が発送するまでは当事者がキャンセルできます。</p>
            </div>
            {unavailableReason ? (
              <p className="tx-callout tx-callout--warn" role="alert">
                {unavailableReason}
              </p>
            ) : (
              <PurchaseActions item={item} state={flow.state} onPurchase={flow.purchase} onRecheck={flow.recheck} onRetryRefresh={flow.retryRefresh} />
            )}
            <div className="tx-actions">
              <Link className="tx-button" to={backHref}>
                購入をやめて戻る
              </Link>
            </div>
          </div>
        </div>
      </section>
      {mockPanel}
    </>
  )
}

function PurchaseNotices({ state }: { state: PurchaseFlowState }) {
  if (state.phase === 'idle' && state.notice === 'price-changed') {
    return (
      <div className="tx-callout tx-callout--warn" role="alert">
        <p>商品の価格が変更されました。最新の価格を確認のうえ、購入する場合はもう一度ボタンを押してください。</p>
      </div>
    )
  }
  if (state.phase === 'unconfirmed') {
    return (
      <div className="tx-callout tx-callout--warn" role="alert">
        <p>購入はまだ確定していません。</p>
        <p className="tx-note">
          最初の購入処理がまだ完了していない可能性があります。しばらくしてから「購入状況を再確認」してください。
          表示中の最新価格で購入する場合は「この価格で購入する」を押してください。
        </p>
      </div>
    )
  }
  if (state.phase === 'failed') return <ErrorMessage title="購入できませんでした" error={state.error} />
  if (state.phase === 'refresh-failed') {
    return (
      <div className="tx-callout tx-callout--warn" role="alert">
        <p>商品の価格が変更されましたが、最新の情報を取得できませんでした。購入はされていません。</p>
      </div>
    )
  }
  return null
}

type PurchaseActionsProps = {
  item: PurchaseItem
  state: PurchaseFlowState
  onPurchase: (item: PurchaseItem) => void
  onRecheck: () => void
  onRetryRefresh: () => void
}

function PurchaseActions({ item, state, onPurchase, onRecheck, onRetryRefresh }: PurchaseActionsProps) {
  if (state.phase === 'refresh-failed') {
    return (
      <div className="tx-actions">
        <button type="button" className="tx-button tx-button--primary" onClick={onRetryRefresh}>
          最新の価格を取得する
        </button>
      </div>
    )
  }
  const canSubmit = canSubmitInPhase(state)
  const submitting = state.phase === 'submitting' || state.phase === 'refreshing'
  return (
    <div className="tx-actions">
      <button
        type="button"
        className="tx-button tx-button--primary"
        disabled={!canSubmit}
        aria-busy={submitting}
        onClick={() => onPurchase(item)}
      >
        {submitting
          ? '購入処理中…'
          : state.phase === 'unconfirmed'
            ? `この価格で購入する（${formatPrice(item.price)}）`
            : `${formatPrice(item.price)} で購入する`}
      </button>
      {state.phase === 'unconfirmed' && (
        <button type="button" className="tx-button" onClick={onRecheck}>
          購入状況を再確認
        </button>
      )}
    </div>
  )
}

/** 購入状況の確認中・確認結果の表示。該当しない状態では null（購入確認の画面を表示する）。 */
function renderOutcome(state: PurchaseFlowState, onRecheck: () => void) {
  const recheckButton = (disabled = false) => (
    <div className="tx-actions">
      <button type="button" className="tx-button tx-button--primary" onClick={onRecheck} disabled={disabled}>
        購入状況を再確認
      </button>
      <Link className="tx-button" to={paths.mypage.getHref()}>
        マイページの購入履歴を見る
      </Link>
    </div>
  )
  switch (state.phase) {
    case 'checking':
    case 'check-failed':
      return (
        <section className="card" aria-live="polite">
          <h1>購入状況を確認中</h1>
          <p role="status">
            購入の結果を確認できませんでした。購入が成立している可能性があるため、購入状況を確認しています。
            購入ボタンを再度押す必要はありません。
          </p>
          {state.phase === 'checking' ? (
            <Loading label="購入状況を確認中…" />
          ) : (
            <p className="tx-callout tx-callout--warn">
              購入状況を取得できませんでした。通信状態を確認して「購入状況を再確認」を押してください。
            </p>
          )}
          {recheckButton(state.phase === 'checking')}
        </section>
      )
    case 'sold-to-other':
      return (
        <section className="card">
          <h1>この商品は他の利用者が購入しました</h1>
          <p>購入状況を確認しましたが、あなたの購入は見つかりませんでした。</p>
          {recheckButton()}
          <p>
            <Link to={paths.home.getHref()}>他の商品を探す</Link>
          </p>
        </section>
      )
    case 'withdrawn':
      return (
        <section className="card">
          <h1>この商品は購入できません</h1>
          <p>出品が取り消されたか、商品が見つかりません。</p>
          <Link to={paths.home.getHref()}>他の商品を探す</Link>
        </section>
      )
    case 'own-item':
      return (
        <section className="card">
          <h1>自分の商品は購入できません</h1>
          <Link to={paths.mypage.getHref()}>マイページへ</Link>
        </section>
      )
    default:
      return null
  }
}
