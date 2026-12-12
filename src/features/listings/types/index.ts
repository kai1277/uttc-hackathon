// listings feature の型。API 契約（ARCH-01: docs/openapi.yaml）の DTO に合わせて snake_case で定義する。
// 他 feature と共有が必要になった場合は、統合時に src/types/ への移動をユーザーに相談する（独断で移さない）。

export const ITEM_CONDITIONS = ['new', 'like_new', 'good', 'fair', 'poor', 'very_poor'] as const
/** 商品の状態（OpenAPI: ItemCondition）。 */
export type ItemCondition = (typeof ITEM_CONDITIONS)[number]

export const ITEM_STATUSES = ['listed', 'reserved', 'sold', 'withdrawn'] as const
/** 商品のステータス（OpenAPI: ItemStatus）。 */
export type ItemStatus = (typeof ITEM_STATUSES)[number]

export const IMAGE_CONTENT_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const
export type ImageContentType = (typeof IMAGE_CONTENT_TYPES)[number]

/** OpenAPI: Category */
export type Category = {
  id: string
  name: string
  sort_order: number
}

/** OpenAPI: UserPublic。id はアプリ内部のユーザー UUID（Firebase UID ではない）。 */
export type UserPublic = {
  id: string
  display_name: string
  created_at: string
}

/** OpenAPI: UserMe（GET /api/me）。出品者本人の判定に id（内部ユーザー UUID）だけを使う。 */
export type UserMe = UserPublic & {
  updated_at: string
}

/** OpenAPI: ItemImage。url はサーバーが発行する短時間の署名付き URL（恒久的な識別子として保存しない）。 */
export type ItemImage = {
  id: string
  url: string
  sort_order: number
}

/** OpenAPI: ItemDetail */
export type ItemDetail = {
  id: string
  name: string
  description: string
  brand: string | null
  condition: ItemCondition
  price: number
  status: ItemStatus
  category: Category
  seller: UserPublic
  /** sort_order 昇順、1〜5 件 */
  images: ItemImage[]
  created_at: string
  updated_at: string
}

/** OpenAPI: ItemCreate（POST /api/items のリクエスト） */
export type ItemCreate = {
  name: string
  description: string
  brand: string | null
  condition: ItemCondition
  price: number
  category_id: string
  /** 表示順の画像 ID（POST /api/images の id）。1〜5 件・重複不可 */
  image_ids: string[]
}

/**
 * OpenAPI: ItemUpdate（PATCH /api/items/{item_id} のリクエスト）。すべて任意。
 * status は含めない（契約上、未知のフィールドとして 422）。
 * image_ids を指定すると表示順の全体置換（既存の ItemImage.id と新規の ImageUpload.id を混在できる）。
 */
export type ItemUpdate = Partial<ItemCreate>

/** OpenAPI: ImageUpload（POST /api/images のレスポンス）。画像の URL は含まれない。 */
export type ImageUpload = {
  id: string
  content_type: ImageContentType
  size_bytes: number
  created_at: string
  expires_at: string
}
