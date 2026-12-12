import { useEffect, useState } from 'react'
import { useAuth, type AuthSessionRef } from '@/features/auth'
import { ApiAbortError, ApiError } from '@/lib/api-client'
import { descriptionInput, retryDeadline } from '../api/description'
import { useDescription } from '../hooks/use-description'
import { useBusyGuard } from '../hooks/use-busy-guard'
import { getListingErrorMessage } from '../utils/error-message'
import type { ListingFormValues } from '../utils/validation'

export function AiDescriptionAssist({
  values,
  disabled,
  apply,
}: {
  values: ListingFormValues
  disabled: boolean
  apply: (text: string) => void
}) {
  const auth = useAuth()
  const guard = useBusyGuard()
  const mutation = useDescription()
  const [notes, setNotes] = useState('')
  const [draft, setDraft] = useState<{ session: AuthSessionRef; text: string } | null>(null)
  const [error, setError] = useState('')
  const [until, setUntil] = useState(0)
  const [now, setNow] = useState(Date.now)
  const waiting = until > now
  useEffect(() => {
    if (!waiting) return
    const timer = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(timer)
  }, [waiting])
  function generate() {
    if (guard.isBusy() || disabled || waiting) return
    const input = descriptionInput(values, notes)
    if (!input.name || [...input.name].length > 100) return setError('商品名を1〜100文字で入力してください')
    if ([...(input.brand ?? '')].length > 100 || [...(input.notes ?? '')].length > 500)
      return setError('ブランドは100文字、補足は500文字以内で入力してください')
    void guard.run(async () => {
      setError('')
      setUntil(0)
      setDraft(null)
      const session = auth.captureSession()
      if (!session) return
      const active = () => guard.isMounted() && auth.isCurrentSession(session)
      try {
        const text = await mutation.mutateAsync({ session, input })
        if (active()) setDraft({ session, text })
      } catch (e) {
        if (!active() || e instanceof ApiAbortError) return
        if (e instanceof ApiError && e.status === 429) {
          const end = retryDeadline(e.retryAfter)
          setUntil(end)
          setNow(Date.now())
          setError(end ? '利用上限に達しました。' : '利用上限に達しました。時間をおいて再度お試しください。')
        } else setError(getListingErrorMessage(e))
      }
    })
  }
  return (
    <div className="listing-ai">
      <label>
        生成用の補足（任意・500文字以内）
        <input disabled={disabled || guard.busy} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </label>
      <button type="button" disabled={disabled || guard.busy || waiting} onClick={generate}>
        {guard.busy ? '生成中…' : 'AIで説明文を生成'}
      </button>
      {error && (
        <p role="alert">
          {error}
          {waiting ? '再試行まで約' + Math.ceil((until - now) / 1000) + '秒' : until ? '再試行できます。' : ''}
        </p>
      )}
      {draft && (
        <>
          <p style={{ whiteSpace: 'pre-wrap' }}>{draft.text}</p>
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              if (!auth.isCurrentSession(draft.session) || !guard.isMounted()) return
              apply(draft.text)
              setDraft(null)
            }}
          >
            {values.description ? '説明文を上書きして採用' : '説明文に採用'}
          </button>
        </>
      )}
    </div>
  )
}
