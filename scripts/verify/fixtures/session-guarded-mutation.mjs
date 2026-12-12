// 検証専用のフィクスチャ（auth-session.verify.mjs が使う。本番コードには含めない）。
// 業務 Mutation の代わりに、auth feature の規約（features/auth/index.ts・CLAUDE.md）どおりにセッション照合する
// Mutation を作り、実際の TanStack Query（MutationCache.build → execute。useMutation の mutate と同じ経路）で実行する。
//
// 規約の要点:
// - mutate の呼び出し直前に captureSession() で開始時のセッションを捕捉し、業務入力と一緒に variables で渡す
//   （有効なセッションがなければ開始しない）。onMutate では捕捉し直さない
// - onMutate・mutationFn・onSuccess・onError・onSettled は variables の同じ開始セッションで照合する
// - mutationFn は、認証付き通信を始める直前（await を挟まずに apiClient を呼ぶ位置）で照合し、失効していれば ApiAbortError

export const profileKey = (uid) => ['users', 'me', uid]
export const pendingKey = (uid) => ['users', 'me', uid, 'pending']

/**
 * @param auth  { captureSession, isCurrentSession }（useAuth() が返すものと同じ関数）
 * @param AbortError  api-client の ApiAbortError
 * @param send  業務 API の代わり（input を受け取り、apiClient の認証付き通信を返す）
 * @param onMutateWork  onMutate 内で副作用の前に await する処理
 * @param beforeSend  mutationFn 内で通信の前に await する処理
 * @param beforeSideEffect  onSuccess 内で副作用の前に await する処理
 */
export function buildGuardedMutation({ queryClient, auth, AbortError, send, onMutateWork, beforeSend, beforeSideEffect }) {
  return {
    retry: false,
    onMutate: async ({ session }) => {
      // 開始時のセッション（variables）で照合する。ここで captureSession() し直さない
      if (!auth.isCurrentSession(session)) return undefined
      if (onMutateWork) await onMutateWork()
      if (!auth.isCurrentSession(session)) return undefined
      queryClient.setQueryData(pendingKey(session.uid), { optimistic: true })
      return { optimistic: true }
    },
    mutationFn: async ({ session, input }) => {
      if (beforeSend) await beforeSend()
      // 認証付き通信の直前に照合する（この後 apiClient を呼ぶまでに await を挟まない）
      if (!auth.isCurrentSession(session)) throw new AbortError()
      return send(input)
    },
    onSuccess: async (data, { session }) => {
      if (!auth.isCurrentSession(session)) return
      if (beforeSideEffect) await beforeSideEffect()
      // await を挟んだので、副作用の直前にもう一度照合する
      if (!auth.isCurrentSession(session)) return
      queryClient.setQueryData(profileKey(session.uid), { from: 'onSuccess', data })
    },
    onError: (error, { session }, context) => {
      if (error instanceof AbortError || !auth.isCurrentSession(session)) return
      if (context?.optimistic) queryClient.setQueryData(profileKey(session.uid), { from: 'onError-rollback' })
    },
    onSettled: (_data, _error, { session }) => {
      if (!auth.isCurrentSession(session)) return
      queryClient.removeQueries({ queryKey: pendingKey(session.uid), exact: true })
      queryClient.setQueryData(profileKey(session.uid), (prev) => ({ ...prev, settled: true }))
    },
  }
}

/**
 * ユーザー操作に対応する mutate の呼び出しを模す: 直前に開始時のセッションを捕捉し、variables で渡す。
 * 有効なセッションがなければ開始せず null を返す。開始した場合は execute の Promise を返す。
 */
export function startGuardedMutation({ queryClient, auth, options, input }) {
  const session = auth.captureSession()
  if (!session) return null
  return queryClient.getMutationCache().build(queryClient, options).execute({ session, input })
}
