import { ApiResponseFormatError } from '@/lib/api-client'
import { isRecord } from '@/utils/type-guards'
import type { MyItem, MyItemPage, UserMe } from '../types'

const ITEM_STATUSES = ['listed', 'reserved', 'sold', 'withdrawn'] as const
const isString = (v: unknown): v is string => typeof v === 'string'
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v)
const formatError = (url: string) => new ApiResponseFormatError({ status: 200, url, problem: 'invalid-json' })

export function parseUserMe(v: unknown, url: string): UserMe {
  if (!isRecord(v) || !isString(v.id) || !isString(v.display_name) || !isString(v.created_at) || !isString(v.updated_at)) {
    throw formatError(url)
  }
  return { id: v.id, display_name: v.display_name, created_at: v.created_at, updated_at: v.updated_at }
}

function parseMyItem(v: unknown, url: string): MyItem {
  if (
    !isRecord(v) ||
    !isString(v.id) ||
    !isString(v.name) ||
    !isInt(v.price) ||
    !ITEM_STATUSES.some((s) => s === v.status) ||
    !(v.thumbnail_url === null || isString(v.thumbnail_url)) ||
    !isString(v.created_at)
  ) {
    throw formatError(url)
  }
  const status = ITEM_STATUSES.find((s) => s === v.status) ?? 'listed'
  return { id: v.id, name: v.name, price: v.price, status, thumbnail_url: v.thumbnail_url, created_at: v.created_at }
}

export function parseMyItemPage(v: unknown, url: string): MyItemPage {
  if (!isRecord(v) || !Array.isArray(v.items) || !isInt(v.total) || !isInt(v.limit) || !isInt(v.offset)) throw formatError(url)
  return { items: v.items.map((i) => parseMyItem(i, url)), total: v.total, limit: v.limit, offset: v.offset }
}
