// products feature の画面表示用モデル（暫定）。
// 正式な API レスポンス型（DTO）ではない。ARCH-01 で API 契約が確定したら、
// api/ で API の DTO（snake_case）を実行時に検証し、このモデルに変換して返す。
// 商品ステータス・カテゴリ ID 体系・出品者情報などは契約未確定のため定義しない。

/** 商品一覧（カード）の表示に必要な情報。 */
export type ProductSummary = {
  /** 商品 ID（UUID、小文字に正規化済み）。 */
  id: string
  title: string
  /** 価格（日本円の整数）。 */
  price: number
  /** 一覧用の画像 URL。画像がない商品は null。 */
  thumbnailUrl: string | null
  /** 表示用のカテゴリ名（正式なカテゴリ ID 体系ではない）。 */
  categoryLabel: string
}

/** 商品詳細の表示に必要な情報。 */
export type ProductDetail = ProductSummary & {
  description: string
  /** 表示順の画像 URL。画像がない商品は空配列。 */
  imageUrls: string[]
}

/** 一覧の並び順。 */
export type ProductSort = 'default' | 'price-asc' | 'price-desc'

/**
 * 一覧画面の絞り込み条件（フロントエンド内部の画面状態）。
 * バックエンドの検索 API のパラメータを定義するものではない。
 */
export type ProductListFilters = {
  /** 入力されたキーワード（前後の空白は除去済み。空文字なら絞り込まない）。 */
  keyword: string
  /** カテゴリ名。null なら全カテゴリ。 */
  category: string | null
  sort: ProductSort
}
