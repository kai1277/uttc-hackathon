// 一覧のクライアント側の検索・絞り込み・並び替え（純粋関数。引数の配列は変更しない）。
// 正式 API でサーバー側の検索に切り替える場合も、取得済みデータの表示処理として再利用できる。
import type { ProductListFilters, ProductSort, ProductSummary } from '../types'

/** 比較用の正規化: 全角英数を半角に揃え（NFKC）、英字の大文字小文字を区別しない。 */
const normalize = (text: string) => text.normalize('NFKC').toLowerCase()

/** キーワードを空白（全角空白を含む）で区切った検索語。空文字・空白のみなら空配列。 */
export function toSearchTerms(keyword: string): string[] {
  return normalize(keyword)
    .split(/\s+/)
    .filter((term) => term !== '')
}

/** 商品名がすべての検索語を含むか（検索語が無ければ常に true）。 */
export function matchesKeyword(product: ProductSummary, keyword: string): boolean {
  const terms = toSearchTerms(keyword)
  if (terms.length === 0) return true
  const title = normalize(product.title)
  return terms.every((term) => title.includes(term))
}

/** 一覧に含まれるカテゴリ名（出現順・重複なし）。 */
export function getCategoryLabels(products: readonly ProductSummary[]): string[] {
  return [...new Set(products.map((p) => p.categoryLabel))]
}

export function filterProducts(
  products: readonly ProductSummary[],
  { keyword, category }: Pick<ProductListFilters, 'keyword' | 'category'>,
): ProductSummary[] {
  return products.filter(
    (p) => (category === null || p.categoryLabel === category) && matchesKeyword(p, keyword),
  )
}

/** 並び替えた新しい配列を返す。同じ価格の商品は元の順序を保つ（安定ソート）。 */
export function sortProducts(products: readonly ProductSummary[], sort: ProductSort): ProductSummary[] {
  switch (sort) {
    case 'price-asc':
      return products.toSorted((a, b) => a.price - b.price)
    case 'price-desc':
      return products.toSorted((a, b) => b.price - a.price)
    case 'default':
      return [...products]
  }
}

/** 絞り込み → 並び替えを適用した表示用の配列を返す。 */
export function applyProductListFilters(
  products: readonly ProductSummary[],
  filters: ProductListFilters,
): ProductSummary[] {
  return sortProducts(filterProducts(products, filters), filters.sort)
}
