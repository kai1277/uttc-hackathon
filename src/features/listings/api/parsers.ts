// API レスポンス（unknown）を契約どおりの型に絞り込む型ガード。
// 形式が契約と異なる場合は ApiResponseFormatError（契約違反）にする。
import { ApiResponseFormatError } from '@/lib/api-client'
import { isRecord } from '@/utils/type-guards'
import {
  IMAGE_CONTENT_TYPES,
  ITEM_CONDITIONS,
  ITEM_STATUSES,
  type Category,
  type ImageContentType,
  type ImageUpload,
  type ItemCondition,
  type ItemDetail,
  type ItemImage,
  type ItemStatus,
  type UserPublic,
} from '../types'
import { isUuid } from '../utils/uuid'

const isString = (v: unknown): v is string => typeof v === 'string'
const isNonEmptyString = (v: unknown): v is string => isString(v) && v.length > 0
const isDate = (v: unknown): v is string => isString(v) && Number.isFinite(Date.parse(v))
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v)
const isPrice = (v: unknown): v is number => isInt(v) && v >= 1 && v <= 9_999_999
const isCondition = (v: unknown): v is ItemCondition => ITEM_CONDITIONS.some((c) => c === v)
const isStatus = (v: unknown): v is ItemStatus => ITEM_STATUSES.some((s) => s === v)
const isContentType = (v: unknown): v is ImageContentType => IMAGE_CONTENT_TYPES.some((t) => t === v)

const isCategory = (v: unknown): v is Category =>
  isRecord(v) && isUuid(v.id) && isNonEmptyString(v.name) && isInt(v.sort_order) && v.sort_order >= 0

const isUserPublic = (v: unknown): v is UserPublic =>
  isRecord(v) && isUuid(v.id) && isNonEmptyString(v.display_name) && isDate(v.created_at)

const isItemImage = (v: unknown): v is ItemImage =>
  isRecord(v) &&
  isUuid(v.id) &&
  isNonEmptyString(v.url) &&
  isInt(v.sort_order) &&
  v.sort_order >= 0 &&
  v.sort_order <= 4

const isItemDetail = (v: unknown): v is ItemDetail =>
  isRecord(v) &&
  isUuid(v.id) &&
  isNonEmptyString(v.name) &&
  isNonEmptyString(v.description) &&
  (v.brand === null || isNonEmptyString(v.brand)) &&
  isCondition(v.condition) &&
  isPrice(v.price) &&
  isStatus(v.status) &&
  isCategory(v.category) &&
  isUserPublic(v.seller) &&
  Array.isArray(v.images) &&
  v.images.length >= 1 &&
  v.images.length <= 5 &&
  v.images.every(isItemImage) &&
  new Set(v.images.map((i) => i.id)).size === v.images.length &&
  isDate(v.created_at) &&
  isDate(v.updated_at)

const formatError = () => new ApiResponseFormatError({ status: 200, url: '', problem: 'invalid-json' })

export function parseItemDetail(value: unknown): ItemDetail {
  if (!isItemDetail(value)) throw formatError()
  // 契約上 images は sort_order 昇順だが、表示順の前提が崩れないよう念のため並べ直す
  return { ...value, images: [...value.images].sort((a, b) => a.sort_order - b.sort_order) }
}

export function parseCategoryList(value: unknown): Category[] {
  if (!isRecord(value) || !Array.isArray(value.items) || !value.items.every(isCategory)) throw formatError()
  return value.items
}

export function parseImageUpload(value: unknown): ImageUpload {
  if (
    !isRecord(value) ||
    !isUuid(value.id) ||
    !isContentType(value.content_type) ||
    !isInt(value.size_bytes) ||
    value.size_bytes < 1 ||
    value.size_bytes > 5_242_880 ||
    !isString(value.created_at) ||
    !isString(value.expires_at) ||
    !(Date.parse(value.expires_at) > Date.parse(value.created_at))
  ) {
    throw formatError()
  }
  return {
    id: value.id,
    content_type: value.content_type,
    size_bytes: value.size_bytes,
    created_at: value.created_at,
    expires_at: value.expires_at,
  }
}

export function parsePage(v: unknown) {
  if (
    !isRecord(v) ||
    !Array.isArray(v.items) ||
    !isInt(v.total) ||
    v.total < 0 ||
    !isInt(v.limit) ||
    v.limit < 1 ||
    !isInt(v.offset) ||
    v.offset < 0
  )
    throw formatError()
  const items = v.items.map((i: unknown) => {
    if (
      !isRecord(i) ||
      !isUuid(i.id) ||
      !isUuid(i.category_id) ||
      !isUuid(i.seller_id) ||
      !isPrice(i.price) ||
      !isNonEmptyString(i.name) ||
      !isStatus(i.status) ||
      !isCondition(i.condition) ||
      !isNonEmptyString(i.thumbnail_url) ||
      !isString(i.created_at) ||
      !Number.isFinite(Date.parse(i.created_at))
    )
      throw formatError()
    return {
      id: i.id,
      name: i.name,
      price: i.price,
      status: i.status,
      category_id: i.category_id,
      thumbnail_url: i.thumbnail_url,
      created_at: i.created_at,
    }
  })
  return { items, total: v.total, limit: v.limit, offset: v.offset }
}
