// T4 発送 / T5 受取確認 / T6 キャンセル。リクエストボディなし。
import type { Transaction, TransactionAction } from '../types'
import { marketplaceRequest } from './client'
import { parseTransaction } from './parse'

export async function transitionTransaction(
  transactionId: string,
  action: TransactionAction,
  /** isSessionActive は【暫定・モック専用】開始時のセッションの照合。正式 API 接続時は削除する。 */
  options: { actorUid: string; isSessionActive?: () => boolean; signal?: AbortSignal },
): Promise<Transaction> {
  const path = `/api/transactions/${encodeURIComponent(transactionId)}/${action}`
  const body = await marketplaceRequest(path, {
    method: 'POST',
    signal: options.signal,
    actorUid: options.actorUid,
    isSessionActive: options.isSessionActive,
  })
  return parseTransaction(body, path)
}
