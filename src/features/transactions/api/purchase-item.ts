// T1 POST /api/items/{item_id}/purchase — 購入（擬似決済）。
// - expected_price（購入確認画面で表示した価格）を必ず送る
// - 自動再送しない（呼び出し側の Mutation も retry: false）
// - 応答がタイムアウトした場合は PurchaseTimeoutError（購入の結果は不明。失敗と断定しない）
import { ApiAbortError } from '@/lib/api-client'
import type { Transaction } from '../types'
import { marketplaceRequest } from './client'
import { parseTransaction } from './parse'

/** 購入の応答を待つ上限。超えた場合は通信を中断し、結果不明として扱う。 */
export const PURCHASE_TIMEOUT_MS = 15_000

/** 購入の応答が時間内に返らなかった（サーバー側で購入が成立している可能性がある）。 */
export class PurchaseTimeoutError extends Error {
  constructor() {
    super('Purchase request timed out')
    this.name = 'PurchaseTimeoutError'
  }
}

export async function purchaseItem(params: {
  itemId: string
  expectedPrice: number
  actorUid: string
  /** 【暫定・モック専用】開始時のセッションの照合（MockRequestOptions.isSessionActive）。正式 API 接続時は削除する。 */
  isSessionActive?: () => boolean
  signal?: AbortSignal
  timeoutMs?: number
}): Promise<Transaction> {
  const path = `/api/items/${encodeURIComponent(params.itemId)}/purchase`
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, params.timeoutMs ?? PURCHASE_TIMEOUT_MS)
  const onAbort = () => controller.abort()
  params.signal?.addEventListener('abort', onAbort, { once: true })
  if (params.signal?.aborted) controller.abort()
  try {
    const body = await marketplaceRequest(path, {
      method: 'POST',
      body: { expected_price: params.expectedPrice },
      signal: controller.signal,
      actorUid: params.actorUid,
      isSessionActive: params.isSessionActive,
    })
    return parseTransaction(body, path)
  } catch (error) {
    if (error instanceof ApiAbortError && timedOut) throw new PurchaseTimeoutError()
    throw error
  } finally {
    clearTimeout(timer)
    params.signal?.removeEventListener('abort', onAbort)
  }
}
