import { useState } from 'react'
import { useAuth } from '@/features/auth'
import { ApiAbortError } from '@/lib/api-client'
import type { BusyGuard } from '../hooks/use-busy-guard'
import { useWithdrawItem } from '../hooks/use-listing-mutations'
import type { ItemDetail } from '../types'
import { getListingErrorMessage } from '../utils/error-message'
import type { ListingNotice } from './EditListingView'

type Props = {
  item: ItemDetail
  guard: BusyGuard
  onNotice: (notice: ListingNotice | null) => void
}

/** 出品の取り下げ（I5）。確認操作を挟む。取り下げ後は商品を取得し直し、画面全体が取り下げ済みの表示になる。 */
export function WithdrawListingPanel({ item, guard, onNotice }: Props) {
  const { captureSession, isCurrentSession } = useAuth()
  const withdraw = useWithdrawItem()
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleConfirm = () => {
    if (guard.isBusy()) return
    const session = captureSession()
    if (!session) {
      setError('ログインが必要です')
      return
    }
    setError(null)
    onNotice(null)
    void guard.run(async () => {
      const active = () => isCurrentSession(session) && guard.isMounted()
      try {
        await withdraw.mutateAsync({ session, input: { itemId: item.id } })
        if (!active()) return
        setConfirming(false)
        onNotice({ kind: 'success', text: `「${item.name}」の出品を取り下げました。` })
      } catch (err) {
        if (err instanceof ApiAbortError || !active()) return
        setConfirming(false)
        onNotice({ kind: 'warning', text: getListingErrorMessage(err) })
      }
    })
  }

  return (
    <section className="card listing-panel" aria-labelledby="listing-withdraw-heading">
      <h2 id="listing-withdraw-heading">出品の取り下げ</h2>
      <p className="listing-hint">取り下げた商品は購入できなくなり、他の人には表示されません。取り下げ後は編集できません。</p>
      {error && (
        <p className="listing-form-error" role="alert">
          {error}
        </p>
      )}
      {!confirming ? (
        <button type="button" className="listing-danger" onClick={() => setConfirming(true)} disabled={guard.busy}>
          出品を取り下げる
        </button>
      ) : (
        <div role="alertdialog" aria-labelledby="listing-withdraw-confirm" className="listing-panel">
          <p id="listing-withdraw-confirm">「{item.name}」の出品を取り下げます。よろしいですか？</p>
          <div className="listing-image-actions">
            <button type="button" className="listing-danger" onClick={handleConfirm} disabled={guard.busy}>
              {withdraw.isPending ? '取り下げ中…' : '取り下げる'}
            </button>
            <button type="button" onClick={() => setConfirming(false)} disabled={guard.busy}>
              キャンセル
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
