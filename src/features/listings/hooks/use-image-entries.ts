import { useEffect, useRef, useState } from 'react'
import type { ItemImage } from '../types'
import { checkImageFile } from '../utils/image-file'
import { IMAGES_MAX } from '../utils/validation'

/** 編集時の既存画像（ItemImage.id）。url はサーバーが発行した署名付き URL。 */
export type ExistingImageEntry = { kind: 'existing'; key: string; imageId: string; url: string }

/**
 * 新しく選択した画像。previewUrl は URL.createObjectURL のローカル URL（削除・画面離脱時に解放する）。
 * uploadId は POST /api/images で取得した ImageUpload.id（未アップロードなら null）。
 */
export type NewImageEntry = {
  kind: 'new'
  key: string
  file: File
  previewUrl: string
  status: 'checking' | 'ready'
  expiresAt: number
  uploadId: string | null
  error: string | null
}

export type ImageEntry = ExistingImageEntry | NewImageEntry
export type ImageRejection = { fileName: string; message: string }

const toExisting = (images: readonly ItemImage[]): ImageEntry[] =>
  images.map((img) => ({ kind: 'existing', key: `existing:${img.id}`, imageId: img.id, url: img.url }))

/**
 * 画像の選択・確認・並べ替え・削除と、object URL の解放を管理する。
 * 状態は ref と state の両方に持ち、連続した操作でも最新の一覧を基準に更新する。
 */
export function useImageEntries(initialImages: readonly ItemImage[] = []) {
  const [entries, setEntries] = useState<ImageEntry[]>(() => toExisting(initialImages))
  const [rejections, setRejections] = useState<ImageRejection[]>([])
  const entriesRef = useRef(entries)
  const objectUrlsRef = useRef(new Set<string>())
  const mountedRef = useRef(false)
  const counterRef = useRef(0)

  useEffect(() => {
    mountedRef.current = true
    const urls = objectUrlsRef.current
    return () => {
      mountedRef.current = false
      // 画面離脱時に、このフォームで作成した object URL をすべて解放する
      urls.forEach((url) => URL.revokeObjectURL(url))
      urls.clear()
    }
  }, [])

  const commit = (next: ImageEntry[]) => {
    entriesRef.current = next
    if (mountedRef.current) setEntries(next)
  }

  const revoke = (url: string) => {
    if (objectUrlsRef.current.delete(url)) URL.revokeObjectURL(url)
  }

  const updateNew = (key: string, patch: Partial<Omit<NewImageEntry, 'kind' | 'key'>>) => {
    commit(entriesRef.current.map((e) => (e.key === key && e.kind === 'new' ? { ...e, ...patch } : e)))
  }

  const addFiles = (files: readonly File[]) => {
    const nextRejections: ImageRejection[] = []
    const room = IMAGES_MAX - entriesRef.current.length
    const accepted = files.slice(0, Math.max(room, 0))
    files
      .slice(accepted.length)
      .forEach((file) =>
        nextRejections.push({ fileName: file.name, message: `画像は最大${IMAGES_MAX}枚までのため追加しませんでした` }),
      )
    const added: NewImageEntry[] = accepted.map((file) => {
      const previewUrl = URL.createObjectURL(file)
      objectUrlsRef.current.add(previewUrl)
      counterRef.current += 1
      return {
        kind: 'new',
        key: `new:${counterRef.current}`,
        file,
        previewUrl,
        status: 'checking',
        expiresAt: 0,
        uploadId: null,
        error: null,
      }
    })
    commit([...entriesRef.current, ...added])
    setRejections(nextRejections)

    added.forEach((entry) => {
      void checkImageFile(entry.file, entry.previewUrl).then((problem) => {
        // 画面離脱後・確認中に削除された場合は何もしない（URL は解放済み）
        if (!mountedRef.current || !entriesRef.current.some((e) => e.key === entry.key)) return
        if (problem) {
          commit(entriesRef.current.filter((e) => e.key !== entry.key))
          revoke(entry.previewUrl)
          setRejections((prev) => [...prev, { fileName: entry.file.name, message: problem }])
        } else {
          updateNew(entry.key, { status: 'ready' })
        }
      })
    })
  }

  const remove = (key: string) => {
    const target = entriesRef.current.find((e) => e.key === key)
    if (!target) return
    commit(entriesRef.current.filter((e) => e.key !== key))
    if (target.kind === 'new') revoke(target.previewUrl)
  }

  const move = (key: string, delta: -1 | 1) => {
    const list = [...entriesRef.current]
    const from = list.findIndex((e) => e.key === key)
    const to = from + delta
    if (from < 0 || to < 0 || to >= list.length) return
    const [moved] = list.splice(from, 1)
    list.splice(to, 0, moved)
    commit(list)
  }

  return {
    entries: entries.map((e) =>
      e.kind === 'existing' ? { ...e, url: initialImages.find((i) => i.id === e.imageId)?.url ?? e.url } : e,
    ),
    rejections,
    /** 送信処理中に最新の一覧を参照する（state は再描画まで古い場合がある）。 */
    getEntries: () => entriesRef.current,
    isChecking: entries.some((e) => e.kind === 'new' && e.status === 'checking'),
    addFiles,
    remove,
    move,
    setUploadId: (key: string, uploadId: string, expiresAt: number) =>
      updateNew(key, { expiresAt, uploadId, error: null }),
    setUploadError: (key: string, error: string) => updateNew(key, { error }),
    /** 画像 ID が無効になった（invalid_image）場合に、次の送信で新しい画像をアップロードし直す。 */
    clearUploadIds: () =>
      commit(entriesRef.current.map((e) => (e.kind === 'new' ? { ...e, expiresAt: 0, uploadId: null } : e))),
  }
}

export type ImageEntriesController = ReturnType<typeof useImageEntries>
