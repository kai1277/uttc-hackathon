// 購入結果が不明な場合の確認処理（api-contract.md §6.1 の復旧フロー）。購入 API（T1）は呼ばない。
//
//   T2（item_id・role=buyer）で cancelled 以外の自分の取引を探す
//     → ある: purchased（既存の取引へ）
//     → ない: I2 で商品を再取得
//         reserved / sold → T2 を再取得して自分の取引を再確認 → ある: purchased / ない: sold-to-other
//         listed          → unconfirmed（最初の購入処理が未完了の可能性。購入は未確定）
//         404             → withdrawn
//   どの取得に失敗しても check-failed（「購入状況を確認中」のまま、再確認を促す）。
//   isActive() が false になった時点（認証セッションの変更・画面の破棄・新しい確認の開始）で aborted を返し、以降の通信をしない。
import { ApiAbortError } from '@/lib/api-client'
import type { PurchaseItem, Transaction, TransactionPage } from '../types'

export type PurchaseOutcome =
  | { kind: 'purchased'; transaction: Transaction }
  | { kind: 'sold-to-other'; item: PurchaseItem }
  | { kind: 'unconfirmed'; item: PurchaseItem }
  | { kind: 'withdrawn' }
  | { kind: 'check-failed' }
  | { kind: 'aborted' }

export type PurchaseOutcomeDeps = {
  /** T2 GET /api/transactions?item_id={itemId}&role=buyer */
  listMyPurchases: (itemId: string) => Promise<TransactionPage>
  /** I2 GET /api/items/{itemId}（404 は null） */
  getItem: (itemId: string) => Promise<PurchaseItem | null>
  /** 処理を続けてよいか（開始時の認証セッションが現在のものか等）。通信の前と await の後に確認する。 */
  isActive: () => boolean
}

/** cancelled 以外の自分の（購入者としての）取引。キャンセル後の再販売で残る過去の取引は購入成功とみなさない。 */
export function findActivePurchase(page: TransactionPage, itemId: string): Transaction | null {
  return page.items.find((t) => t.item.id === itemId && t.my_role === 'buyer' && t.status !== 'cancelled') ?? null
}

const ABORTED = { kind: 'aborted' } as const
const FAILED = { kind: 'check-failed' } as const

export async function checkPurchaseOutcome(itemId: string, deps: PurchaseOutcomeDeps): Promise<PurchaseOutcome> {
  const { isActive } = deps
  type FindResult = { kind: 'found'; transaction: Transaction } | { kind: 'none' } | typeof ABORTED | typeof FAILED
  const findMine = async (): Promise<FindResult> => {
    if (!isActive()) return ABORTED
    try {
      const page = await deps.listMyPurchases(itemId)
      if (!isActive()) return ABORTED
      const transaction = findActivePurchase(page, itemId)
      return transaction ? { kind: 'found', transaction } : { kind: 'none' }
    } catch (error) {
      return !isActive() || error instanceof ApiAbortError ? ABORTED : FAILED
    }
  }

  const first = await findMine()
  if (first.kind === 'aborted' || first.kind === 'check-failed') return first
  if (first.kind === 'found') return { kind: 'purchased', transaction: first.transaction }

  if (!isActive()) return ABORTED
  let item: PurchaseItem | null
  try {
    item = await deps.getItem(itemId)
  } catch (error) {
    return !isActive() || error instanceof ApiAbortError ? ABORTED : FAILED
  }
  if (!isActive()) return ABORTED
  if (item === null || item.status === 'withdrawn') return { kind: 'withdrawn' }
  if (item.status === 'listed') return { kind: 'unconfirmed', item }

  // reserved / sold: 最初の確認の直後に自分の購入が確定した可能性があるため、自分の取引を再確認する
  const second = await findMine()
  if (second.kind === 'aborted' || second.kind === 'check-failed') return second
  if (second.kind === 'found') return { kind: 'purchased', transaction: second.transaction }
  return { kind: 'sold-to-other', item }
}
