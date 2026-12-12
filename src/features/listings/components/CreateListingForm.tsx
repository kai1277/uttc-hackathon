import { useState, type FormEvent } from 'react'
import { Navigate } from 'react-router'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Loading } from '@/components/ui/Loading'
import { paths } from '@/config/paths'
import { useAuth } from '@/features/auth'
import { ApiAbortError, ApiNetworkError, ApiResponseFormatError, ApiError } from '@/lib/api-client'
import { useBusyGuard } from '../hooks/use-busy-guard'
import { useCategories } from '../hooks/use-categories'
import { useImageEntries } from '../hooks/use-image-entries'
import { ImageUploadFailedError, useImageUploader } from '../hooks/use-image-uploader'
import { useCreateItem } from '../hooks/use-listing-mutations'
import type { Category, ItemDetail } from '../types'
import { getApiErrorCode, getListingErrorMessage } from '../utils/error-message'
import {
  emptyListingValues,
  isValidImageIds,
  validateListing,
  type ListingFieldErrors,
  type ListingFormValues,
} from '../utils/validation'
import { ListingFormFields } from './ListingFormFields'
import { ListingImagesField } from './ListingImagesField'
import './listings.css'

/**
 * 商品出品（I3）。カテゴリ（I6）を読み込んでからフォームを表示する。
 * 認証セッションが切り替わったら（ログアウト・別ユーザー・再ログイン）フォームを作り直し、
 * 旧セッションでアップロードした画像 ID や入力内容を引き継がない。
 */
export function CreateListingForm() {
  const { sessionId } = useAuth()
  const categories = useCategories()

  if (categories.isPending) return <Loading label="カテゴリを読み込み中…" />
  if (categories.isError) {
    return (
      <ErrorMessage
        title="カテゴリを読み込めませんでした"
        error={categories.error}
        onRetry={() => void categories.refetch()}
      />
    )
  }
  if (!categories.data.length) return <p>利用可能なカテゴリがありません。</p>
  return <CreateListingFormInner key={`${sessionId ?? 'none'}`} categories={categories.data} />
}

function CreateListingFormInner({ categories }: { categories: Category[] }) {
  const { captureSession, isCurrentSession } = useAuth()
  const guard = useBusyGuard()
  const images = useImageEntries()
  const uploader = useImageUploader(images)
  const createItem = useCreateItem()
  const [values, setValues] = useState<ListingFormValues>(emptyListingValues)
  const [errors, setErrors] = useState<ListingFieldErrors>({})
  const [submitted, setSubmitted] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [created, setCreated] = useState<ItemDetail | null>(null)

  const categoryIds = categories.map((c) => c.id)
  const validate = (next: ListingFormValues) =>
    validateListing(next, { categoryIds, imageCount: images.getEntries().length })

  const handleChange = <K extends keyof ListingFormValues>(key: K, value: ListingFormValues[K]) => {
    const next = { ...values, [key]: value }
    setValues(next)
    // 一度送信した後は、入力のたびに検証結果を更新する
    if (submitted) setErrors(validate(next).errors)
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
    // ユーザー操作の時点のセッションを捕捉し、アップロード・出品のすべてで同じものを照合する
    const session = captureSession()
    if (!session) {
      setFormError('ログインが必要です')
      return
    }
    setFormError(null)
    void guard.run(async () => {
      const active = () => isCurrentSession(session) && guard.isMounted()
      try {
        const imageIds = await uploader.uploadAll(session)
        if (!active()) return
        if (!isValidImageIds(imageIds)) {
          setFormError('画像の指定が不正です。画像を選び直してください')
          return
        }
        const item = await createItem.mutateAsync({ session, input: { ...result.value, image_ids: imageIds } })
        if (!active()) return
        setCreated(item)
      } catch (error) {
        // 旧セッション・画面離脱後の結果は表示しない
        if (error instanceof ApiAbortError || !active()) return
        if (error instanceof ImageUploadFailedError) {
          setFormError('アップロードできなかった画像があります。該当の画像を削除するか、もう一度送信してください')
          return
        }
        if (getApiErrorCode(error) === 'invalid_image') images.clearUploadIds()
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

  if (created) return <Navigate replace to={paths.productDetail.getHref(created.id)} />
  const disabled = guard.busy
  // 画像の追加・削除は入力欄の onChange を通らないため、件数のエラーは描画時に求める
  const imagesError = submitted && images.entries.length === 0 ? '画像を1枚以上選択してください' : undefined
  return (
    <form className="card listing-form" onSubmit={handleSubmit} noValidate aria-busy={guard.busy}>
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
        {uploader.uploading ? '画像をアップロード中…' : guard.busy ? '出品中…' : '出品する'}
      </button>
    </form>
  )
}
