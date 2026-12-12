// 一覧画面の絞り込み条件と URL Search Params の相互変換。
// URL Search Params はフロントエンド内部の画面状態であり、バックエンドの検索 API のパラメータではない。
// 不正な値・未知の値は安全な既定値にフォールバックする。
import { isRecord } from '@/utils/type-guards'
import type { ProductListFilters, ProductSort } from '../types'

export const KEYWORD_MAX_LENGTH = 100
const CATEGORY_MAX_LENGTH = 100

const PARAM = { keyword: 'q', category: 'category', sort: 'sort' } as const

const sortValues: readonly ProductSort[] = ['default', 'price-asc', 'price-desc']

const isProductSort = (value: string | null): value is ProductSort =>
  value !== null && (sortValues as readonly string[]).includes(value)

export const defaultProductListFilters: ProductListFilters = {
  keyword: '',
  category: null,
  sort: 'default',
}

/** キーワードの前後の空白を除き、長すぎる値を切り詰める。 */
export function normalizeKeyword(value: string): string {
  return [...value.trim()].slice(0, KEYWORD_MAX_LENGTH).join('').trim().split(/\s+/).slice(0, 5).join(' ')
}

/**
 * URL Search Params から絞り込み条件を読み取る。
 * カテゴリが実在するかは取得したデータに依存するため、ここでは形式のみ検証する
 * （存在しないカテゴリは resolveCategory で全カテゴリに戻す）。
 */
export function parseProductListParams(params: URLSearchParams): ProductListFilters {
  const keyword = normalizeKeyword(params.get(PARAM.keyword) ?? '')
  const rawCategory = params.get(PARAM.category)?.trim() ?? ''
  const category = rawCategory === '' || rawCategory.length > CATEGORY_MAX_LENGTH ? null : rawCategory
  const rawSort = params.get(PARAM.sort)
  const sort = isProductSort(rawSort) ? rawSort : defaultProductListFilters.sort
  const offset = Number(params.get('offset'))
  return {
    keyword,
    category,
    sort,
    ...(Number.isSafeInteger(offset) && offset > 0 && offset <= 10000 ? { offset } : {}),
  }
}

/** 絞り込み条件を URL Search Params にする（既定値の項目は含めない）。 */
export function toProductListParams(filters: ProductListFilters): URLSearchParams {
  const params = new URLSearchParams()
  if (filters.offset) params.set('offset', String(filters.offset))
  const keyword = normalizeKeyword(filters.keyword)
  if (keyword !== '') params.set(PARAM.keyword, keyword)
  if (filters.category !== null) params.set(PARAM.category, filters.category)
  if (filters.sort !== defaultProductListFilters.sort) params.set(PARAM.sort, filters.sort)
  return params
}

/** 一覧に存在しないカテゴリは null（全カテゴリ）にする。 */
export function resolveCategory(category: string | null, categoryLabels: readonly string[]): string | null {
  return category !== null && categoryLabels.includes(category) ? category : null
}

/**
 * 一覧の URL の search 部分（"?..." または ""）を検証・正規化する。
 * 詳細画面の「一覧に戻る」で、受け取った値をそのまま使わないために使う。
 */
export function sanitizeListSearch(search: unknown): string {
  if (typeof search !== 'string') return ''
  const params = toProductListParams(parseProductListParams(new URLSearchParams(search)))
  const query = params.toString()
  return query === '' ? '' : `?${query}`
}

// ---- 一覧 → 詳細 → 一覧で検索条件を引き継ぐための location.state ----

const LIST_SEARCH_STATE_KEY = 'productListSearch'

/** 商品カードのリンクに付ける location.state（一覧の search を保持する）。 */
export function createListLinkState(search: string): Record<string, string> {
  return { [LIST_SEARCH_STATE_KEY]: sanitizeListSearch(search) }
}

/** location.state から一覧の search を取り出す。無い・不正な場合は ""（通常の一覧）。 */
export function readListSearchFromState(state: unknown): string {
  if (!isRecord(state)) return ''
  return sanitizeListSearch(state[LIST_SEARCH_STATE_KEY])
}
