// T3 GET /api/transactions/{transaction_id} — 取引詳細（当事者のみ。それ以外は 404）。
import { ApiError } from '@/lib/api-client'
import type { Transaction } from '../types'
import { marketplaceRequest } from './client'
import { parseTransaction } from './parse'

/** 取引を返す。存在しない・当事者でない（404）場合は null。 */
export async function getTransaction(
  transactionId: string,
  options: { actorUid: string; signal?: AbortSignal },
): Promise<Transaction | null> {
  const path = `/api/transactions/${encodeURIComponent(transactionId)}`
  try {
    const body = await marketplaceRequest(path, { signal: options.signal, actorUid: options.actorUid })
    return parseTransaction(body, path)
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null
    throw error
  }
}
