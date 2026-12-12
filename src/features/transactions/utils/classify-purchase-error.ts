// 購入（T1）の失敗の分類。api-contract.md §6.1 に従い、結果が分からない失敗を「購入失敗」と断定しない。
import { ApiAbortError, ApiError, ApiNetworkError, ApiResponseFormatError } from '@/lib/api-client'
import { getApiErrorCode } from '../api/parse'
import { PurchaseTimeoutError } from '../api/purchase-item'

/**
 * - aborted          … 中断（認証セッションの変更等）。業務エラーとして扱わず、何も表示しない
 * - price-changed    … 409 price_changed。商品を再取得して最新価格で再確認を求める（購入は行われていない）
 * - unknown-outcome  … 通信障害・タイムアウト・5xx・応答形式の不正・409 item_not_purchasable。購入状況を確認する
 * - withdrawn        … 404。出品取り下げ等で購入できない
 * - own-item         … 403 cannot_purchase_own_item
 * - failed           … それ以外（4xx 等、購入が行われていないことが確定している失敗・送信できなかった失敗）
 */
export type PurchaseErrorKind = 'aborted' | 'price-changed' | 'unknown-outcome' | 'withdrawn' | 'own-item' | 'failed'

export function classifyPurchaseError(error: unknown): PurchaseErrorKind {
  if (error instanceof ApiAbortError) return 'aborted'
  if (error instanceof PurchaseTimeoutError || error instanceof ApiNetworkError) return 'unknown-outcome'
  // 2xx だが応答を解釈できない: サーバーで購入が成立している可能性がある
  if (error instanceof ApiResponseFormatError) return 'unknown-outcome'
  if (error instanceof ApiError) {
    if (error.status >= 500) return 'unknown-outcome'
    const code = getApiErrorCode(error)
    if (error.status === 409 && code === 'price_changed') return 'price-changed'
    // 二度押し・再送で自分の購入が先に成立している場合もこのコードになるため、自分の取引を確認する
    if (error.status === 409 && code === 'item_not_purchasable') return 'unknown-outcome'
    if (error.status === 404) return 'withdrawn'
    if (error.status === 403 && code === 'cannot_purchase_own_item') return 'own-item'
  }
  return 'failed'
}
