import { ITEM_CONDITIONS, type ItemCondition, type ItemCreate } from '../types'
import { isUuid } from './uuid'

export const NAME_MAX = 100
export const DESCRIPTION_MAX = 2000
export const BRAND_MAX = 100
export const PRICE_MIN = 1
export const PRICE_MAX = 9_999_999
export const IMAGES_MIN = 1
export const IMAGES_MAX = 5

/** フォームの入力値（画面状態。すべて文字列で保持する）。 */
export type ListingFormValues = {
  name: string
  description: string
  categoryId: string
  brand: string
  condition: ItemCondition | ''
  price: string
}

export type ListingFieldErrors = Partial<Record<keyof ListingFormValues | 'images', string>>

export const emptyListingValues: ListingFormValues = {
  name: '',
  description: '',
  categoryId: '',
  brand: '',
  condition: '',
  price: '',
}

/** 文字数（サーバー側の Python の len と揃えるためコードポイント数で数える）。 */
export const countChars = (value: string) => [...value].length

/** 前後の空白（全角スペース・タブを含む）を除去する。契約 §1.1 と同じく、長さの検証は除去後に行う。 */
const clean = (value: string) => value.trim()

const PRICE_PATTERN = /^[0-9]+$/

/** 送信値（契約の型）。検証に失敗した場合は errors を返す。 */
export type ListingValidationResult =
  | { ok: true; value: Omit<ItemCreate, 'image_ids'>; errors: ListingFieldErrors }
  | { ok: false; errors: ListingFieldErrors }

export function validateListing(
  values: ListingFormValues,
  options: { categoryIds: readonly string[]; imageCount: number },
): ListingValidationResult {
  const errors: ListingFieldErrors = {}
  const name = clean(values.name)
  const description = clean(values.description)
  const brand = clean(values.brand)
  const price = values.price.trim()

  if (countChars(name) < 1) errors.name = '商品名を入力してください'
  else if (countChars(name) > NAME_MAX) errors.name = `商品名は${NAME_MAX}文字以内で入力してください`

  if (countChars(description) < 1) errors.description = '商品説明を入力してください'
  else if (countChars(description) > DESCRIPTION_MAX) errors.description = `商品説明は${DESCRIPTION_MAX}文字以内で入力してください`

  if (countChars(brand) > BRAND_MAX) errors.brand = `ブランドは${BRAND_MAX}文字以内で入力してください`

  if (!values.categoryId) errors.categoryId = 'カテゴリを選択してください'
  else if (!isUuid(values.categoryId) || !options.categoryIds.includes(values.categoryId)) {
    errors.categoryId = 'カテゴリを選び直してください'
  }

  const condition = ITEM_CONDITIONS.find((c) => c === values.condition)
  if (!condition) errors.condition = '商品の状態を選択してください'

  let priceValue = 0
  if (price === '') errors.price = '価格を入力してください'
  else if (!PRICE_PATTERN.test(price)) errors.price = '価格は半角数字（整数）で入力してください'
  else {
    priceValue = Number(price)
    if (!Number.isSafeInteger(priceValue) || priceValue < PRICE_MIN || priceValue > PRICE_MAX) {
      errors.price = `価格は${PRICE_MIN.toLocaleString()}〜${PRICE_MAX.toLocaleString()}円の範囲で入力してください`
    }
  }

  const { imageCount } = options
  if (imageCount < IMAGES_MIN) errors.images = '画像を1枚以上選択してください'
  else if (imageCount > IMAGES_MAX) errors.images = `画像は${IMAGES_MAX}枚までです`

  if (Object.keys(errors).length > 0 || !condition) return { ok: false, errors }
  return {
    ok: true,
    errors,
    value: {
      name,
      description,
      brand: brand === '' ? null : brand,
      condition,
      price: priceValue,
      category_id: values.categoryId,
    },
  }
}

/** 送信する image_ids（表示順）の検証。アップロード後の ID で、件数と重複を確認する。 */
export function isValidImageIds(imageIds: readonly string[]): boolean {
  return (
    imageIds.length >= IMAGES_MIN &&
    imageIds.length <= IMAGES_MAX &&
    imageIds.every(isUuid) &&
    new Set(imageIds).size === imageIds.length
  )
}
