import { useState, useId, type ChangeEvent } from 'react'
import type { ImageEntriesController } from '../hooks/use-image-entries'
import { ACCEPT_IMAGE_TYPES } from '../utils/image-file'
import { IMAGES_MAX } from '../utils/validation'

type Props = {
  images: ImageEntriesController
  error?: string
  disabled: boolean
}

/** 商品画像の選択・プレビュー・並べ替え・削除（1〜5 枚、JPEG・PNG・WebP、1 枚 5MiB 以下）。 */
export function ListingImagesField({ images, error, disabled }: Props) {
  const inputId = useId()
  const { entries, rejections } = images
  const full = entries.length >= IMAGES_MAX

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? [])
    // 同じファイルを続けて選び直せるよう値を消す
    event.target.value = ''
    if (files.length > 0) images.addFiles(files)
  }

  return (
    <div className="listing-field" role="group" aria-labelledby={`${inputId}-label`}>
      <span id={`${inputId}-label`} className="listing-label">
        商品画像<span className="listing-required">必須</span>
      </span>
      <p className="listing-hint">
        JPEG・PNG・WebP、1枚5MiBまで、1〜{IMAGES_MAX}枚（{entries.length}/{IMAGES_MAX}
        枚）。1枚目が一覧のサムネイルになります。
      </p>
      <label htmlFor={inputId} className="listing-hint">
        画像を追加
      </label>
      <input
        id={inputId}
        type="file"
        accept={ACCEPT_IMAGE_TYPES}
        multiple
        onChange={handleChange}
        disabled={disabled || full}
        aria-invalid={error ? true : undefined}
      />
      {full && <p className="listing-hint">画像は最大{IMAGES_MAX}枚です。追加するには先に削除してください。</p>}
      {error && <p className="listing-field-error">{error}</p>}
      {rejections.length > 0 && (
        <ul className="listing-rejections" role="alert">
          {rejections.map((r, i) => (
            <li key={`${r.fileName}-${i}`}>
              {r.fileName}: {r.message}
            </li>
          ))}
        </ul>
      )}
      {entries.length > 0 && (
        <ol className="listing-images" aria-label="選択中の画像（表示順）">
          {entries.map((entry, index) => {
            const src = entry.kind === 'existing' ? entry.url : entry.previewUrl
            const label = entry.kind === 'existing' ? '登録済みの画像' : entry.file.name
            let state = '登録済み'
            if (entry.kind === 'new') {
              if (entry.status === 'checking') state = '確認中…'
              else if (entry.error) state = ''
              else if (entry.uploadId) state = 'アップロード済み'
              else state = '送信時にアップロードします'
            }
            return (
              <li key={entry.key} className="listing-image">
                <span className="listing-image-order">{index + 1}</span>
                {!src ? <span>画像を更新中…</span> : <Preview src={src} index={index} />}
                <div className="listing-image-meta">
                  <p>{label}</p>
                  {state && <p className="listing-hint">{state}</p>}
                  {entry.kind === 'new' && entry.error && <p className="listing-field-error">{entry.error}</p>}
                </div>
                <div className="listing-image-actions">
                  <button
                    type="button"
                    onClick={() => images.move(entry.key, -1)}
                    disabled={disabled || index === 0}
                    aria-label={`${index + 1}枚目を前へ移動`}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    onClick={() => images.move(entry.key, 1)}
                    disabled={disabled || index === entries.length - 1}
                    aria-label={`${index + 1}枚目を後ろへ移動`}
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    onClick={() => images.remove(entry.key)}
                    disabled={disabled}
                    aria-label={`${index + 1}枚目を削除`}
                  >
                    削除
                  </button>
                </div>
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}

function Preview({ src, index }: { src: string; index: number }) {
  const [failed, setFailed] = useState<string | null>(null)
  return failed === src ? (
    <span>画像なし</span>
  ) : (
    <img src={src} alt={`${index + 1}枚目の画像`} onError={() => setFailed(src)} />
  )
}
