// 画面に表示する操作の判定（契約 T4〜T6）。モック API・バックエンドでも同じ規則を検証する（画面の制限だけに頼らない）。
import type { Transaction, TransactionAction } from '../types'

/** 現在の役割と状態で実行できる操作。発送は出品者・受取確認は購入者・キャンセルは発送前の当事者のみ。 */
export function availableActions(tx: Pick<Transaction, 'my_role' | 'status'>): TransactionAction[] {
  const actions: TransactionAction[] = []
  if (tx.status === 'purchased' && tx.my_role === 'seller') actions.push('ship')
  if (tx.status === 'shipped' && tx.my_role === 'buyer') actions.push('complete')
  if (tx.status === 'purchased') actions.push('cancel')
  return actions
}
