import { useState, type FormEvent } from 'react'
import { useAuth } from '@/features/auth'
import { ApiAbortError, ApiNetworkError, ApiResponseFormatError, ApiError } from '@/lib/api-client'
import type { BusyGuard } from '../hooks/use-busy-guard'
import { useImageEntries } from '../hooks/use-image-entries'
import { ImageUploadFailedError, useImageUploader } from '../hooks/use-image-uploader'
import { useUpdateItem } from '../hooks/use-listing-mutations'
import type { Category, ItemDetail, ItemUpdate } from '../types'
import { getApiErrorCode, getListingErrorMessage } from '../utils/error-message'
import { isValidImageIds, validateListing, type ListingFieldErrors, type ListingFormValues } from '../utils/validation'
import type { ListingNotice } from './EditListingView'
import { ListingFormFields } from './ListingFormFields'
import { ListingImagesField } from './ListingImagesField'

type Props = {
  item: ItemDetail
  categories: Category[]
  guard: BusyGuard
  onNotice: (notice: ListingNotice | null) => void
}

const toValues = (item: ItemDetail): ListingFormValues => ({
  name: item.name,
  description: item.description,
  categoryId: item.category.id,
  brand: item.brand ?? '',
  condition: item.condition,
  price: String(item.price),
})

/** 権限・状態の変化を示すエラー（商品を取得し直し、画面全体の表示で知らせる）。 */
const STALE_CODES = ['item_not_editable', 'forbidden', 'not_found']

/** 商品の編集フォーム。変更した項目だけを PATCH し、status は送らない。 */
export function EditListingForm({ item, categories, guard, onNotice }: Props) {
  const { captureSession, isCurrentSession } = useAuth()
  const images = useImageEntries(item.images)
  const uploader = useImageUploader(images)
  const updateItem = useUpdateItem()
  const [values, setValues] = useState<ListingFormValues>(() => toValues(item))
  const [errors, setErrors] = useState<ListingFieldErrors>({})
  const [submitted, setSubmitted] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const categoryIds = categories.map((c) => c.id)
  const validate = (next: ListingFormValues) =>
    validateListing(next, { categoryIds, imageCount: images.getEntries().length })

  const handleChange = <K extends keyof ListingFormValues>(key: K, value: ListingFormValues[K]) => {
    const next = { ...values, [key]: value }
    setValues(next)
    if (submitted) setErrors(validate(next).errors)
  }

  /** 画像が初期状態（既存画像のみ・同じ順序）から変わったかどうか。 */
  const imagesChanged = () => {
    const current = images.getEntries()
    return (
      current.length !== item.images.length ||
      current.some((e, i) => e.kind !== 'existing' || e.imageId !== item.images[i].id)
    )
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (guard.isBusy() || images.isChecking) return
    setSubmitted(true)
    const result = validate(values)
    setErrors(result.errors)
    if (!result.ok) {
      setFormError('入力内容を確認してください')
      return
    }
    const v = result.value
    const patch: ItemUpdate = {}
    if (v.name !== item.name) patch.name = v.name
    if (v.description !== item.description) patch.description = v.description
    if (v.brand !== item.brand) patch.brand = v.brand
    if (v.condition !== item.condition) patch.condition = v.condition
    if (v.price !== item.price) patch.price = v.price
    if (v.category_id !== item.category.id) patch.category_id = v.category_id
    const changeImages = imagesChanged()
    if (!changeImages && Object.keys(patch).length === 0) {
      setFormError('変更された項目はありません')
      return
    }
    const session = captureSession()
    if (!session) {
      setFormError('ログインが必要です')
      return
    }
    setFormError(null)
    onNotice(null)
    void guard.run(async () => {
      const active = () => isCurrentSession(session) && guard.isMounted()
      try {
        if (changeImages) {
          // 表示順の全体置換（既存の ItemImage.id と新規の ImageUpload.id を混在させる）
          const imageIds = await uploader.uploadAll(session)
          if (!active()) return
          if (!isValidImageIds(imageIds)) {
            setFormError('画像の指定が不正です。画像を選び直してください')
            return
          }
          patch.image_ids = imageIds
        }
        if (!active()) return
        await updateItem.mutateAsync({ session, input: { itemId: item.id, patch } })
        if (!active()) return
        onNotice({ kind: 'success', text: '商品情報を保存しました。' })
      } catch (error) {
        if (error instanceof ApiAbortError || !active()) return
        if (error instanceof ImageUploadFailedError) {
          setFormError('アップロードできなかった画像があります。該当の画像を削除するか、もう一度保存してください')
          return
        }
        const code = getApiErrorCode(error)
        if (code === 'invalid_image') images.clearUploadIds()
        if (code && STALE_CODES.includes(code)) {
          onNotice({ kind: 'warning', text: getListingErrorMessage(error) })
          return
        }
        if (
          error instanceof ApiNetworkError ||
          error instanceof ApiResponseFormatError ||
          (error instanceof ApiError && error.status >= 500)
        ) {
          setFormError('送信結果を確認できません。再送する前にマイページで出品状況を確認してください。')
          return
        }
        setFormError(getListingErrorMessage(error))
      }
    })
  }

  const disabled = guard.busy
  const imagesError = submitted && images.entries.length === 0 ? '画像を1枚以上選択してください' : undefined
  return (
    <form className="card listing-form" onSubmit={handleSubmit} noValidate aria-busy={guard.busy}>
      <h2>商品情報の編集</h2>
      {formError && (
        <p className="listing-form-error" role="alert">
          {formError}
        </p>
      )}
      <ListingImagesField images={images} error={imagesError} disabled={disabled} />
      <ListingFormFields
        values={values}
        errors={errors}
        categories={categories}
        disabled={disabled}
        onChange={handleChange}
      />
      <button type="submit" className="listing-submit" disabled={disabled || images.isChecking}>
        {uploader.uploading ? '画像をアップロード中…' : updateItem.isPending ? '保存中…' : '変更を保存する'}
      </button>
    </form>
  )
}
