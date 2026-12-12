// transactions feature の Query Key。すべて 'transactions' から始め、ユーザー固有のため Firebase UID を含める。
import type { TransactionListParams } from '../types'

export const transactionKeys = {
  /** その利用者の transactions feature のクエリ全体（プロフィール変更時の再取得等に使う）。 */
  all: (uid: string) => ['transactions', uid] as const,
  lists: (uid: string) => [...transactionKeys.all(uid), 'list'] as const,
  list: (uid: string, params: TransactionListParams) => [...transactionKeys.lists(uid), params] as const,
  detail: (uid: string, transactionId: string) => [...transactionKeys.all(uid), 'detail', transactionId] as const,
  purchaseItem: (uid: string, itemId: string) => [...transactionKeys.all(uid), 'purchase-item', itemId] as const,
}
