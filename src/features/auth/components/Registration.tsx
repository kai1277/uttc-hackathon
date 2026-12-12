import { useRef, useState, type ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ApiAbortError, ApiError, errorCode } from '@/lib/api-client'
import { useAuth } from '../hooks/use-auth'
import { meKey, useMe } from '../hooks/use-me'
import { register } from '../api/me'
import type { AuthSessionRef } from '../types'
export function Registration({ children }: { children: ReactNode }) {
  const me = useMe()
  const auth = useAuth()
  const client = useQueryClient()
  const [name, setName] = useState('')
  const busy = useRef(false)
  const mutation = useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async ({ session, name }: { session: AuthSessionRef; name: string }) => {
      if (!auth.isCurrentSession(session)) throw new ApiAbortError()
      const data = await register(name, () => auth.isCurrentSession(session))
      if (!auth.isCurrentSession(session)) throw new ApiAbortError()
      return data
    },
    onSuccess: (data, { session }) => {
      if (auth.isCurrentSession(session)) client.setQueryData(meKey(session.uid), data)
    },
    onSettled: () => {
      busy.current = false
    },
  })
  if (me.isPending || me.isFetching) return <p>登録状況を確認しています…</p>
  if (!me.error) return children
  if (!(me.error instanceof ApiError && me.error.status === 403 && errorCode(me.error) === 'user_not_registered'))
    return (
      <p>
        登録状況を確認できません。<button onClick={() => void me.refetch()}>再試行</button>
      </p>
    )
  const valid = name.trim() && [...name.trim()].length <= 50
  return (
    <form
      className="auth-form"
      onSubmit={(e) => {
        e.preventDefault()
        if (!valid || busy.current) return
        const session = auth.captureSession()
        if (session) {
          busy.current = true
          mutation.mutate({ session, name: name.trim() })
        }
      }}
    >
      <h2>ユーザー登録</h2>
      <label>
        表示名（1〜50文字）
        <input value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <button disabled={!valid || mutation.isPending}>{mutation.isPending ? '登録中…' : '登録を完了する'}</button>
      {mutation.error &&
        !(mutation.error instanceof ApiAbortError) &&
        auth.isCurrentSession(mutation.variables?.session) && (
          <p role="alert">登録を確認できません。再度お試しください。</p>
        )}
    </form>
  )
}
