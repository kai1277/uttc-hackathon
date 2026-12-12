// T2 GET /api/transactions — 自分が当事者の取引一覧。
import type { TransactionListParams, TransactionPage } from '../types'
import { marketplaceRequest } from './client'
import { parseTransactionPage } from './parse'

const PATH = '/api/transactions'

export async function getTransactions(
  params: TransactionListParams,
  options: { actorUid: string; signal?: AbortSignal },
): Promise<TransactionPage> {
  const body = await marketplaceRequest(PATH, { query: { ...params }, signal: options.signal, actorUid: options.actorUid })
  return parseTransactionPage(body, PATH)
}
