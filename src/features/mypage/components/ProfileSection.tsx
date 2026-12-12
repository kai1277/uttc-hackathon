import { type FormEvent, useRef, useState } from 'react'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { useAuth } from '@/features/auth'
import { formatDateTime } from '@/features/transactions'
import { ApiAbortError } from '@/lib/api-client'
import { useUpdateProfile } from '../hooks/use-update-profile'
import type { UserMe } from '../types'
import { DISPLAY_NAME_MAX, validateDisplayName } from '../utils/display-name'
import './mypage.css'

/** プロフィールの表示と表示名の編集（U3）。 */
export function ProfileSection({ me }: { me: UserMe }) {
  const { captureSession, isCurrentSession } = useAuth()
  const busy = useRef(false)
  const mutation = useUpdateProfile()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(me.display_name)
  const [fieldError, setFieldError] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<unknown>(undefined)
  const [saved, setSaved] = useState(false)

  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (busy.current || mutation.isPending) return
    const result = validateDisplayName(draft)
    if (!result.ok) {
      setFieldError(result.message)
      return
    }
    const session = captureSession() // 操作の時点のセッション
    if (!session) return
    setFieldError(null)
    setSaveError(undefined)
    setSaved(false)
    busy.current = true
    mutation.mutate(
      { session, displayName: result.value },
      {
        onSettled: () => {
          busy.current = false
        },
        onSuccess: (updated) => {
          if (!isCurrentSession(session)) return
          setDraft(updated.display_name)
          setEditing(false)
          setSaved(true)
        },
        onError: (error) => {
          if (error instanceof ApiAbortError || !isCurrentSession(session)) return
          setSaveError(error)
        },
      },
    )
  }

  return (
    <section className="card" aria-labelledby="mypage-profile">
      <h2 id="mypage-profile">プロフィール</h2>
      {!editing ? (
        <>
          <p className="mypage-profile-name" data-testid="display-name">
            {me.display_name}
          </p>
          <p className="mypage-note">登録日: {formatDateTime(me.created_at)}</p>
          <button
            type="button"
            className="mypage-button"
            onClick={() => {
              setDraft(me.display_name)
              setFieldError(null)
              setSaveError(undefined)
              setSaved(false)
              setEditing(true)
            }}
          >
            表示名を編集
          </button>
          {saved && (
            <p className="mypage-success" role="status">
              表示名を変更しました。
            </p>
          )}
        </>
      ) : (
        <form className="mypage-form" onSubmit={onSubmit} noValidate>
          <label htmlFor="mypage-display-name" className="mypage-note" style={{ width: '100%', margin: 0 }}>
            表示名（{DISPLAY_NAME_MAX} 文字以内）
          </label>
          <input
            id="mypage-display-name"
            name="display_name"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            aria-invalid={fieldError !== null}
            aria-describedby={fieldError ? 'mypage-display-name-error' : undefined}
            disabled={mutation.isPending}
          />
          <button type="submit" className="mypage-button mypage-button--primary" disabled={mutation.isPending}>
            {mutation.isPending ? '保存中…' : '保存'}
          </button>
          <button
            type="button"
            className="mypage-button"
            disabled={mutation.isPending}
            onClick={() => setEditing(false)}
          >
            キャンセル
          </button>
          {fieldError && (
            <p id="mypage-display-name-error" className="mypage-field-error" role="alert">
              {fieldError}
            </p>
          )}
        </form>
      )}
      {saveError !== undefined && <ErrorMessage title="表示名を変更できませんでした" error={saveError} />}
    </section>
  )
}
