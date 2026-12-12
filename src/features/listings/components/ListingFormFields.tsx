import { useId } from 'react'
import { ITEM_CONDITIONS, type Category } from '../types'
import { CONDITION_LABELS } from '../utils/labels'
import {
  BRAND_MAX,
  DESCRIPTION_MAX,
  NAME_MAX,
  PRICE_MAX,
  PRICE_MIN,
  countChars,
  type ListingFieldErrors,
  type ListingFormValues,
} from '../utils/validation'
import { AiDescriptionAssist } from './AiDescriptionAssist'
import { AiPriceAssist } from './AiAssistPlaceholders'

type Props = {
  values: ListingFormValues
  errors: ListingFieldErrors
  categories: readonly Category[]
  disabled: boolean
  onChange: <K extends keyof ListingFormValues>(key: K, value: ListingFormValues[K]) => void
}

function Counter({ value, max }: { value: string; max: number }) {
  const n = countChars(value.trim())
  return (
    <p className={`listing-counter${n > max ? ' over' : ''}`}>
      {n} / {max}
    </p>
  )
}

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null
  return (
    <p id={id} className="listing-field-error">
      {message}
    </p>
  )
}

/** 出品・編集で共通の入力欄（画像以外）。 */
export function ListingFormFields({ values, errors, categories, disabled, onChange }: Props) {
  const id = useId()
  const f = (name: string) => `${id}-${name}`
  const invalid = (key: keyof ListingFieldErrors) => (errors[key] ? true : undefined)
  const describedBy = (key: keyof ListingFieldErrors) => (errors[key] ? f(`${key}-error`) : undefined)

  return (
    <>
      <div className="listing-field">
        <label htmlFor={f('name')}>
          商品名<span className="listing-required">必須</span>
        </label>
        <input
          id={f('name')}
          type="text"
          value={values.name}
          onChange={(e) => onChange('name', e.target.value)}
          disabled={disabled}
          aria-invalid={invalid('name')}
          aria-describedby={describedBy('name')}
        />
        <Counter value={values.name} max={NAME_MAX} />
        <FieldError id={f('name-error')} message={errors.name} />
      </div>

      <div className="listing-field">
        <label htmlFor={f('description')}>
          商品説明<span className="listing-required">必須</span>
        </label>
        <AiDescriptionAssist values={values} disabled={disabled} apply={(text) => onChange('description', text)} />
        <textarea
          id={f('description')}
          value={values.description}
          onChange={(e) => onChange('description', e.target.value)}
          disabled={disabled}
          aria-invalid={invalid('description')}
          aria-describedby={describedBy('description')}
        />
        <Counter value={values.description} max={DESCRIPTION_MAX} />
        <FieldError id={f('description-error')} message={errors.description} />
      </div>

      <div className="listing-field">
        <label htmlFor={f('category')}>
          カテゴリ<span className="listing-required">必須</span>
        </label>
        <select
          id={f('category')}
          value={values.categoryId}
          onChange={(e) => onChange('categoryId', e.target.value)}
          disabled={disabled}
          aria-invalid={invalid('categoryId')}
          aria-describedby={describedBy('categoryId')}
        >
          <option value="">選択してください</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <FieldError id={f('categoryId-error')} message={errors.categoryId} />
      </div>

      <div className="listing-field">
        <label htmlFor={f('brand')}>ブランド（任意）</label>
        <input
          id={f('brand')}
          type="text"
          value={values.brand}
          onChange={(e) => onChange('brand', e.target.value)}
          disabled={disabled}
          aria-invalid={invalid('brand')}
          aria-describedby={describedBy('brand')}
        />
        <Counter value={values.brand} max={BRAND_MAX} />
        <FieldError id={f('brand-error')} message={errors.brand} />
      </div>

      <div className="listing-field">
        <label htmlFor={f('condition')}>
          商品の状態<span className="listing-required">必須</span>
        </label>
        <select
          id={f('condition')}
          value={values.condition}
          onChange={(e) => {
            const next = ITEM_CONDITIONS.find((c) => c === e.target.value)
            onChange('condition', next ?? '')
          }}
          disabled={disabled}
          aria-invalid={invalid('condition')}
          aria-describedby={describedBy('condition')}
        >
          <option value="">選択してください</option>
          {ITEM_CONDITIONS.map((c) => (
            <option key={c} value={c}>
              {CONDITION_LABELS[c]}
            </option>
          ))}
        </select>
        <FieldError id={f('condition-error')} message={errors.condition} />
      </div>

      <div className="listing-field">
        <label htmlFor={f('price')}>
          価格（円）<span className="listing-required">必須</span>
        </label>
        <div className="listing-price">
          <span aria-hidden="true">¥</span>
          <input
            id={f('price')}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={values.price}
            onChange={(e) => onChange('price', e.target.value)}
            disabled={disabled}
            aria-invalid={invalid('price')}
            aria-describedby={describedBy('price')}
          />
        </div>
        <p className="listing-hint">
          {PRICE_MIN.toLocaleString()}〜{PRICE_MAX.toLocaleString()}円の整数（半角数字）
        </p>
        <FieldError id={f('price-error')} message={errors.price} />
        <AiPriceAssist />
      </div>
    </>
  )
}
