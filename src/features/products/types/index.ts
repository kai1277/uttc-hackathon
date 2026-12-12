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

/** 一覧の並び順。 */
export type ProductSort = 'default' | 'price-asc' | 'price-desc'

/**
 * 一覧画面の絞り込み条件（フロントエンド内部の画面状態）。
 * バックエンドの検索 API のパラメータを定義するものではない。
 */
export type ProductListFilters = {
  /** 入力されたキーワード（前後の空白は除去済み。空文字なら絞り込まない）。 */
  keyword: string
  offset?: number
  /** カテゴリ UUID または旧 URL のカテゴリ名。null なら全カテゴリ。 */
  category: string | null
  sort: ProductSort
}
