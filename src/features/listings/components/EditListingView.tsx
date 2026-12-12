import { ApiError } from '@/lib/api-client'
import { useSignedImages } from '@/hooks/use-signed-images'
import { useState } from 'react'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Loading } from '@/components/ui/Loading'
import { useAuth } from '@/features/auth'
import { useBusyGuard } from '../hooks/use-busy-guard'
import { useCategories } from '../hooks/use-categories'
import { useItem } from '../hooks/use-item'
import { useMe } from '../hooks/use-me'
import { getApiErrorCode } from '../utils/error-message'
import { STATUS_LABELS } from '../utils/labels'
import { parseItemId } from '../utils/uuid'
import { EditListingForm } from './EditListingForm'
import { WithdrawListingPanel } from './WithdrawListingPanel'
import './listings.css'

export type ListingNotice = { kind: 'success' | 'warning'; text: string }

/**
 * 商品の編集（I4）・取り下げ（I5）。itemId はルートパラメータ（未検証）。
 * 編集できるのは、出品者本人（GET /api/me の内部ユーザー UUID と ItemDetail.seller.id が一致）かつ listed の場合だけ。
 * Firebase UID は出品者の判定に使わない。
 */
export function EditListingView({ itemId: rawItemId }: { itemId: string | undefined }) {
  const itemId = parseItemId(rawItemId)
  const { sessionId } = useAuth()
  const item = useItem(itemId)
  const images = useSignedImages(itemId ?? '', item)
  const me = useMe()
  const categories = useCategories()
  // 編集の保存と取り下げを同時に実行しないよう、1 つのガードを共有する
  const guard = useBusyGuard()
  const [notice, setNotice] = useState<ListingNotice | null>(null)

  if (!itemId) return <ErrorMessage title="商品が見つかりません" />
  if (item.isError && (!item.data || images.expired || (item.error instanceof ApiError && item.error.status < 500))) {
    if (getApiErrorCode(item.error) === 'not_found') return <ErrorMessage title="商品が見つかりません" />
    return <ErrorMessage title="商品を読み込めませんでした" error={item.error} onRetry={() => void item.refetch()} />
  }
  if (me.isError) {
    return (
      <ErrorMessage title="ユーザー情報を読み込めませんでした" error={me.error} onRetry={() => void me.refetch()} />
    )
  }
  if (categories.isError) {
    return (
      <ErrorMessage
        title="カテゴリを読み込めませんでした"
        error={categories.error}
        onRetry={() => void categories.refetch()}
      />
    )
  }
  if (item.isPending || me.isPending || categories.isPending) return <Loading label="商品を読み込み中…" />

  if (!categories.data.length) return <p>利用可能なカテゴリがありません。</p>
  const detail = item.data
  const noticeBox = notice && (
    <div className={notice.kind === 'success' ? 'listing-notice' : 'listing-warning'} role="status">
      <p>{notice.text}</p>
    </div>
  )

  if (detail.seller.id !== me.data.id) {
    return (
      <>
        {noticeBox}
        <ErrorMessage title="この商品を編集する権限がありません" />
      </>
    )
  }

  if (detail.status !== 'listed') {
    const text =
      detail.status === 'withdrawn'
        ? `「${detail.name}」は出品を取り下げ済みです。編集はできません。`
        : `「${detail.name}」は${STATUS_LABELS[detail.status]}のため、編集・取り下げはできません。`
    return (
      <>
        {noticeBox}
        <section className="card listing-panel">
          <p className="badge">{STATUS_LABELS[detail.status]}</p>
          <p>{text}</p>
        </section>
      </>
    )
  }

  return (
    <>
      {noticeBox}
      {/* 保存後（updated_at の変化）・セッション切替時は最新の商品情報でフォームを作り直す */}
      <div onErrorCapture={images.onErrorCapture}>
        <EditListingForm
          key={`${sessionId ?? 'none'}:${detail.id}:${detail.updated_at}`}
          item={images.expired ? { ...detail, images: detail.images.map((i) => ({ ...i, url: '' })) } : detail}
          categories={categories.data}
          guard={guard}
          onNotice={setNotice}
        />
      </div>
      <WithdrawListingPanel key={`withdraw:${sessionId ?? 'none'}`} item={detail} guard={guard} onNotice={setNotice} />
    </>
  )
}
