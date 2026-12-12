import { useAuth, type AuthSessionRef } from '@/features/auth'
import { ApiAbortError } from '@/lib/api-client'
import { getListingErrorMessage } from '../utils/error-message'
import type { ImageEntriesController } from './use-image-entries'
import { useUploadImage } from './use-listing-mutations'

/** 一部の画像をアップロードできなかった（各画像のエラーは一覧に表示済み）。 */
export class ImageUploadFailedError extends Error {
  constructor() {
    super('Image upload failed')
    this.name = 'ImageUploadFailedError'
  }
}

/**
 * 未アップロードの新しい画像を表示順に 1 枚ずつ POST /api/images し、表示順の image_ids を返す。
 * 既存画像は ItemImage.id、新しい画像は ImageUpload.id を使う。アップロード済みの画像は再送しない。
 * session は呼び出し側がユーザー操作の時点で captureSession() したもの。
 */
export function useImageUploader(images: ImageEntriesController) {
  const { isCurrentSession } = useAuth()
  const upload = useUploadImage()

  const uploadAll = async (session: AuthSessionRef): Promise<string[]> => {
    const ids: string[] = []
    let failed = false
    for (const entry of images.getEntries()) {
      if (entry.kind === 'existing') {
        ids.push(entry.imageId)
        continue
      }
      if (entry.uploadId && entry.expiresAt > Date.now()) {
        ids.push(entry.uploadId)
        continue
      }
      if (!isCurrentSession(session)) throw new ApiAbortError()
      if (!entry.file) {
        images.setUploadError(entry.key, 'ファイルを選び直してください')
        failed = true
        continue
      }
      try {
        const result = await upload.mutateAsync({ session, input: entry.file })
        if (!isCurrentSession(session)) throw new ApiAbortError()
        images.setUploadId(entry.key, result.id, Date.parse(result.expires_at))
        ids.push(result.id)
      } catch (error) {
        if (error instanceof ApiAbortError || !isCurrentSession(session)) throw new ApiAbortError()
        images.setUploadError(entry.key, getListingErrorMessage(error))
        failed = true
      }
    }
    if (failed) throw new ImageUploadFailedError()
    for (const e of images.getEntries()) {
      if (e.kind === 'new' && e.expiresAt <= Date.now()) {
        images.setUploadError(e.key, '有効期限が切れました。もう一度送信するか画像を選び直してください')
        throw new ImageUploadFailedError()
      }
    }
    return ids
  }

  return { uploadAll, uploading: upload.isPending }
}
