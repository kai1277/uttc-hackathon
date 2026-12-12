// API レスポンスの実行時検証（契約 §2 のスキーマ）。未検証の値を型変換せず、型ガードで絞り込んでから返す。
import { ApiError, ApiResponseFormatError } from '@/lib/api-client'
import { isRecord } from '@/utils/type-guards'
import type {
  ItemImage,
  ItemStatus,
  PurchaseItem,
  Transaction,
  TransactionItem,
  TransactionPage,
  TransactionStatus,
  UserPublic,
} from '../types'

const ITEM_STATUSES: readonly ItemStatus[] = ['listed', 'reserved', 'sold', 'withdrawn']
const TRANSACTION_STATUSES: readonly TransactionStatus[] = ['purchased', 'shipped', 'completed', 'cancelled']

const isString = (v: unknown): v is string => typeof v === 'string'
const isNullableString = (v: unknown): v is string | null => v === null || typeof v === 'string'
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v)
const isPrice = (v: unknown): v is number => isInt(v) && v >= 1 && v <= 9_999_999
const isItemStatus = (v: unknown): v is ItemStatus => ITEM_STATUSES.includes(v as ItemStatus)
const isTransactionStatus = (v: unknown): v is TransactionStatus => TRANSACTION_STATUSES.includes(v as TransactionStatus)

/** 応答が契約の形式でない（2xx だが内容が不正）。 */
export const formatError = (url: string) => new ApiResponseFormatError({ status: 200, url, problem: 'invalid-json' })

export function isUserPublic(v: unknown): v is UserPublic {
  return isRecord(v) && isString(v.id) && isString(v.display_name) && isString(v.created_at)
}

function isTransactionItem(v: unknown): v is TransactionItem {
  return isRecord(v) && isString(v.id) && isString(v.name) && isNullableString(v.thumbnail_url)
}

export function isTransaction(v: unknown): v is Transaction {
  return (
    isRecord(v) &&
    isString(v.id) &&
    isTransactionItem(v.item) &&
    isUserPublic(v.buyer) &&
    isUserPublic(v.seller) &&
    (v.my_role === 'buyer' || v.my_role === 'seller') &&
    isPrice(v.price) &&
    isTransactionStatus(v.status) &&
    isString(v.created_at) &&
    isString(v.updated_at) &&
    isNullableString(v.shipped_at) &&
    isNullableString(v.completed_at) &&
    isNullableString(v.cancelled_at)
  )
}

/** 1 件の取引を検証して返す（検証に必要な項目以外は落とす）。 */
export function parseTransaction(v: unknown, url: string): Transaction {
  if (!isTransaction(v)) throw formatError(url)
  return {
    id: v.id,
    item: { id: v.item.id, name: v.item.name, thumbnail_url: v.item.thumbnail_url },
    buyer: pickUser(v.buyer),
    seller: pickUser(v.seller),
    my_role: v.my_role,
    price: v.price,
    status: v.status,
    created_at: v.created_at,
    updated_at: v.updated_at,
    shipped_at: v.shipped_at,
    completed_at: v.completed_at,
    cancelled_at: v.cancelled_at,
  }
}

const pickUser = (u: UserPublic): UserPublic => ({ id: u.id, display_name: u.display_name, created_at: u.created_at })

export function parseTransactionPage(v: unknown, url: string): TransactionPage {
  if (!isRecord(v) || !Array.isArray(v.items) || !isInt(v.total) || !isInt(v.limit) || !isInt(v.offset)) {
    throw formatError(url)
  }
  return { items: v.items.map((t) => parseTransaction(t, url)), total: v.total, limit: v.limit, offset: v.offset }
}

function isItemImage(v: unknown): v is ItemImage {
  return isRecord(v) && isString(v.id) && isString(v.url) && isInt(v.sort_order)
}

/** 商品詳細（ItemDetail）から購入の判断に必要な項目を検証して取り出す。 */
export function parsePurchaseItem(v: unknown, url: string): PurchaseItem {
  if (
    !isRecord(v) ||
    !isString(v.id) ||
    !isString(v.name) ||
    !isPrice(v.price) ||
    !isItemStatus(v.status) ||
    !isUserPublic(v.seller) ||
    !Array.isArray(v.images) ||
    !v.images.every(isItemImage)
  ) {
    throw formatError(url)
  }
  return {
    id: v.id,
    name: v.name,
    price: v.price,
    status: v.status,
    seller: pickUser(v.seller),
    images: v.images
      .map((i) => ({ id: i.id, url: i.url, sort_order: i.sort_order }))
      .sort((a, b) => a.sort_order - b.sort_order),
  }
}

/**
 * ApiError のボディから契約のエラーコード（error.code）を取り出す。分岐にだけ使い、画面・ログには出さない。
 * 契約の形式でなければ null。
 */
export function getApiErrorCode(error: unknown): string | null {
  if (!(error instanceof ApiError) || !isRecord(error.body) || !isRecord(error.body.error)) return null
  const code = error.body.error.code
  return typeof code === 'string' ? code : null
}
