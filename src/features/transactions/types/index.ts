// transactions feature の型。バックエンドの API 契約（docs/openapi.yaml・api-contract.md の §2・§6）の
// レスポンスを api/ で実行時に検証した結果の型で、フィールド名は契約どおり snake_case のまま扱う。

/** 商品の状態（契約 ItemStatus）。 */
export type ItemStatus = 'listed' | 'reserved' | 'sold' | 'withdrawn'

/** 取引の状態（契約 TransactionStatus）。 */
export type TransactionStatus = 'purchased' | 'shipped' | 'completed' | 'cancelled'

/** 閲覧者から見た自分の役割（契約 Transaction.my_role）。 */
export type TransactionRole = 'buyer' | 'seller'

/**
 * ユーザーの公開情報（契約 UserPublic）。id はアプリ内部のユーザー ID（UUID）で、Firebase UID とは別物。
 */
export type UserPublic = {
  id: string
  display_name: string
  created_at: string
}

/** 取引に含まれる商品の要約（契約 TransactionItem）。 */
export type TransactionItem = {
  id: string
  name: string
  thumbnail_url: string | null
}

/** 取引（契約 Transaction）。当事者（購入者・出品者）にのみ返される。 */
export type Transaction = {
  id: string
  item: TransactionItem
  buyer: UserPublic
  seller: UserPublic
  my_role: TransactionRole
  price: number
  status: TransactionStatus
  created_at: string
  updated_at: string
  shipped_at: string | null
  completed_at: string | null
  cancelled_at: string | null
}

/** 取引一覧（契約 TransactionPage）。 */
export type TransactionPage = {
  items: Transaction[]
  total: number
  limit: number
  offset: number
}

/** 商品画像（契約 ItemImage）。 */
export type ItemImage = {
  id: string
  url: string
  sort_order: number
}

/**
 * 購入確認・購入状況の確認に使う商品詳細（契約 ItemDetail の一部）。
 * 購入の判断に必要な項目だけを検証して取り出す。
 */
export type PurchaseItem = {
  id: string
  name: string
  price: number
  status: ItemStatus
  seller: UserPublic
  images: ItemImage[]
}

/** 取引の状態を進める操作（T4 発送・T5 受取確認・T6 キャンセル）。 */
export type TransactionAction = 'ship' | 'complete' | 'cancel'

/** 取引一覧の取得条件（契約 T2 のクエリ）。 */
export type TransactionListParams = {
  role?: TransactionRole | 'all'
  status?: TransactionStatus
  item_id?: string
  limit?: number
  offset?: number
}
