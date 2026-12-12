// auth feature の外部公開インターフェース。他の場所からはこのファイル経由で import する。
//
// 開発規約（認証が必要な機能を実装するとき）:
// - 認証付き API は features/<feature>/api/ で apiClient.<method>(path, ..., { auth: true }) と明示する。
//   公開 API には auth を付けない。headers で Authorization を直接指定しない（ApiAuthError になる）
// - ユーザー固有のクエリは queryKey に Firebase UID を含める（例: ['users', 'me', uid]）。
//   uid は useAuth().user?.uid から取得し、enabled は status === 'signed-in' のときだけにする
// - セッションが変わると（同じ UID の再ログイン・Provider の再作成を含む）、実行中のクエリはキャンセルされ、
//   QueryClient のキャッシュは全て除去される。旧セッションの認証付きリクエストは ApiAbortError になる
//
// Mutation の規約（mutate から onMutate・mutationFn までに非同期の境界があり、その間にセッションが切り替わりうるため）:
// - mutate / mutateAsync を呼ぶ直前に useAuth().captureSession() で開始時のセッションを捕捉し、業務入力と一緒に
//   variables で渡す。null（未ログイン・ログアウト中等）なら開始しない。onMutate で捕捉し直さない
// - onMutate・mutationFn・onSuccess・onError・onSettled では variables の同じ開始セッションを isCurrentSession で照合し、
//   false なら何もしない（mutationFn では ApiAbortError を投げる）。await の後は副作用・通信の直前にもう一度照合する
// - mutationFn では、照合と apiClient の呼び出しの間に await を挟まない
// - 旧セッションからの通信・rollback・invalidate・キャッシュ更新・画面遷移・通知・エラー表示はしない
// - ApiAbortError を通常の業務エラーとして扱わない（表示しない）
// - 同じ UID で再ログインした場合も別セッション（照合は一致しない）。Provider の置き換え・再作成後も旧参照は無効
// - クライアント側で通信を中断しても、サーバー側の処理が取り消されるとは限らない
//   （必要に応じて、新しいセッションで最新の状態を取得し直す）
//
//   例:
//     const { captureSession, isCurrentSession } = useAuth()
//     const mutation = useMutation({
//       mutationFn: ({ session, input }: { session: AuthSessionRef; input: Input }) => {
//         if (!isCurrentSession(session)) throw new ApiAbortError()
//         return updateSomething(input) // 内部で apiClient.<method>(..., { auth: true })。照合との間に await を挟まない
//       },
//       onSuccess: async (data, { session }) => {
//         if (!isCurrentSession(session)) return
//         await somethingAsync()
//         if (!isCurrentSession(session)) return
//         queryClient.setQueryData(['users', 'me', session.uid], data)
//       },
//       onError: (error, { session }) => {
//         if (error instanceof ApiAbortError || !isCurrentSession(session)) return
//         // 表示・rollback
//       },
//     })
//     const onSubmit = (input: Input) => {
//       const session = captureSession() // ユーザー操作の時点で捕捉する
//       if (!session) return
//       mutation.mutate({ session, input })
//     }
export { AuthNav } from './components/AuthNav'
export { AuthProvider } from './components/AuthProvider'
export { GuestOnly } from './components/GuestOnly'
export { LoginForm } from './components/LoginForm'
export { RegisterForm } from './components/RegisterForm'
export { RequireAuth } from './components/RequireAuth'
export { useAuth } from './hooks/use-auth'
export type { AuthSessionRef, AuthState, AuthStatus, AuthUser } from './types'
export {meKey,useMe} from './hooks/use-me'
export {parseUserMe,type UserMe} from './api/me'
