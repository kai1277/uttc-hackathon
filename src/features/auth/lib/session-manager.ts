// 認証セッションの管理（FE01-04 / FE02-01〜03・05）。
//
// セッション
// - Firebase UID とは別に、ログインごとに新しいセッション（全 manager で一意の sessionId・AbortController・参照）を作る。
//   同じ UID の再ログインや Provider（manager）の再作成でも別セッションになる
// - セッションが変わる（ログイン・ログアウト・別ユーザーへの切替・他タブでの変更・manager の停止）と、
//   ①旧セッションを無効化（api-client が以後の完了結果を ApiAbortError にする）②旧セッションの通信を abort
//   ③実行中のクエリをキャンセル ④QueryClient のキャッシュ（クエリ・mutation）を全て除去 の順に行う
// - ID トークンの更新（同じログインの継続）ではセッションを変えず、キャッシュも消さない
// - 初回の認証状態の復元（initializing → signed-in / signed-out）はセッション変更ではないため、キャッシュは消さない
//
// ライフサイクル（start / stop）
// - start ごとに新しいライフサイクルを開始し、api-client に AuthSessionProvider を所有者単位で登録する
// - stop は購読と自分の登録を解除し、現在のセッションと実行中の認証操作を無効化する（StrictMode の再実行でも同じ）。
//   キャッシュの除去は、自分の登録がまだ有効な場合だけ行う（新しい manager のキャッシュを消さない）
// - 別の manager が登録して置き換えられた時点で（stop を待たずに）api-client から同期的に通知を受け、
//   購読解除・実行中の認証操作の無効化・セッションの終了（通信の abort）を行う。キャッシュは消さない。
//   順序: ①旧 manager の無効化（registerAuthSessionProvider の中）→ ②新しい manager がキャッシュを除去（start の中）。
//   以後、旧 manager の stop は何もしない（新しい登録・キャッシュに触れない）
// - 停止済み・置き換え済みのライフサイクルに属する認証状態の通知・認証操作の完了は、現在の状態を変更しない
//
// 認証状態の通知
// - 通知の引数だけでは確定せず、受信時点の認証基盤の現在のユーザー（currentUser）と UID が一致する場合だけ反映する。
//   一致しない通知は古い（後続の通知が届く）とみなして無視する。これにより、遅れて届いた別ユーザー・null の通知で
//   現在の状態を上書きしない（sign-out-failed は currentUser が実際に null の通知でだけ解除される）
//
// 認証操作（ログイン・登録・ログアウト）
// - manager 全体で同時に 1 つだけ実行する（別フォームからの重複は AuthBusyError）
// - 完了時は、操作が今も有効か（停止・置き換えがないか）を確認し、返されたユーザーではなく
//   認証基盤の現在のユーザー（currentUser）で状態を確定する。通知がどの操作に由来するかは仮定しない
// - ログアウトは開始時に旧セッションを破棄して signing-out にし、認証基盤の現在のユーザーで結果を確定する。
//   ユーザーが残っていれば sign-out-failed（旧セッションは復活させず、保護画面・認証付き通信は使えないまま再試行を促す）
import type { QueryClient } from '@tanstack/react-query'
import {
  AuthTokenError,
  registerAuthSessionProvider,
  type AuthSession,
  type AuthSessionProvider,
  type AuthSessionProviderRegistration,
} from '@/lib/api-client'
import type { AdapterUser, AuthAdapter, AuthSessionRef, AuthState } from '../types'
import {
  AlreadySignedInError,
  AuthBusyError,
  AuthOperationCancelledError,
  AuthUnavailableError,
  getAuthErrorCode,
  SignOutUnconfirmedError,
} from '../utils/auth-error'

const INITIALIZING: AuthState = { status: 'initializing', user: null, sessionId: null }
const UNAVAILABLE: AuthState = { status: 'unavailable', user: null, sessionId: null }
const SIGNED_OUT = { status: 'signed-out', user: null, sessionId: null } as const
const SIGNING_OUT: AuthState = { status: 'signing-out', user: null, sessionId: null }
const SIGN_OUT_FAILED: AuthState = { status: 'sign-out-failed', user: null, sessionId: null }

// 全 manager で共有する連番（manager を作り直しても過去のセッション・操作と衝突しない）
let nextSessionId = 1
let nextOperationId = 1

type ActiveSession = {
  readonly ref: AuthSessionRef
  readonly controller: AbortController
  readonly apiSession: AuthSession
  /** 同じログインの再通知で差し替わることがあるため可変（UID は変わらない） */
  user: AdapterUser
}

/** start ごとに作るライフサイクル（オブジェクトの同一性で区別する） */
type Lifecycle = {
  readonly registration: AuthSessionProviderRegistration
  unsubscribe: (() => void) | null
}

type Operation = {
  readonly id: number
  readonly kind: 'sign-in' | 'sign-up' | 'sign-out'
  readonly lifecycle: Lifecycle
}

export type AuthSessionManager = {
  getState(): AuthState
  subscribe(listener: () => void): () => void
  /** 認証状態の購読と、api-client への AuthSessionProvider の登録を開始する（開始済みなら何もしない）。 */
  start(): void
  /** 購読と登録を解除し、現在のセッションと実行中の認証操作を無効化する。 */
  stop(): void
  signIn(email: string, password: string): Promise<void>
  signUp(email: string, password: string): Promise<void>
  /** 旧セッションの通信・キャッシュを即座に破棄してから、認証基盤のログアウトを行う。 */
  signOut(reason?: 'expired'): Promise<void>
  /** 現在の認証セッションの参照（未ログイン等は null）。Mutation の開始時に捕捉する。 */
  captureSession(): AuthSessionRef | null
  /** 捕捉した参照が、現在も有効な同じセッションか。副作用（キャッシュ更新・遷移・表示）の直前に確認する。 */
  isCurrentSession(ref: AuthSessionRef | null | undefined): boolean
}

export function createAuthSessionManager(adapter: AuthAdapter | null, queryClient: QueryClient): AuthSessionManager {
  let state: AuthState = adapter ? INITIALIZING : UNAVAILABLE
  let active: ActiveSession | null = null
  let lifecycle: Lifecycle | null = null
  let operation: Operation | null = null
  const listeners = new Set<() => void>()

  const provider: AuthSessionProvider = { current: () => (isLive(lifecycle) && active ? active.apiSession : null) }

  // await を挟んだ後の状態の読み直し用（TypeScript の絞り込みを持ち越さない）
  const readState = (): AuthState => state

  const setState = (next: AuthState) => {
    if (next === state) return
    state = next
    for (const listener of listeners) listener()
  }

  const clearCache = () => {
    void queryClient.cancelQueries()
    queryClient.clear()
  }

  /** 旧セッションを終了する（参照を外してから abort）。clear が true ならクエリをキャンセルしてキャッシュを全て除去する。 */
  const endSession = (clear: boolean) => {
    const ended = active
    // 先に参照を外す: これ以降に完了する旧セッションの通信は api-client で ApiAbortError になる
    active = null
    ended?.controller.abort()
    if (clear) clearCache()
  }

  const startSession = (user: AdapterUser) => {
    const controller = new AbortController()
    const ref: AuthSessionRef = Object.freeze({ uid: user.uid, sessionId: nextSessionId++ })
    const session: ActiveSession = {
      ref,
      controller,
      user,
      apiSession: {
        signal: controller.signal,
        reauthenticate: () => {
          if (active === session) void manager.signOut('expired').catch(() => undefined)
        },
        getIdToken: async (force) => {
          try {
            return await session.user.getIdToken(force)
          } catch (error) {
            // Firebase のエラー（message 等）は外に出さず、通信失敗かどうかだけを伝える
            const network = getAuthErrorCode(error) === 'auth/network-request-failed'
            throw new AuthTokenError(network ? 'network' : 'unavailable')
          }
        },
      },
    }
    active = session
    setState({ status: 'signed-in', user: { uid: user.uid, email: user.email }, sessionId: ref.sessionId })
  }

  /** 認証基盤から見たユーザーを状態に反映する（通知・認証操作の完了時の照合の両方で使う）。 */
  const handleUser = (user: AdapterUser | null) => {
    switch (state.status) {
      case 'unavailable':
        return
      case 'signing-out':
        // ログアウトの結果は操作の完了時に currentUser で確定する（通知の由来・順序は仮定しない）
        return
      case 'sign-out-failed':
        // ユーザーが残っている間は旧セッションを復活させない。ログアウトが確認できた場合だけ未ログインにする
        if (!user) setState(SIGNED_OUT)
        return
      case 'initializing':
        if (user) startSession(user)
        else setState(SIGNED_OUT)
        return
      case 'signed-out':
        if (!user) return
        endSession(true)
        startSession(user)
        return
      case 'signed-in':
        if (user && active && active.ref.uid === user.uid) {
          // 同じログインの再通知（ID トークンの更新・他タブでの同一ユーザーの同期等）: セッションもキャッシュも維持する
          active.user = user
          if (state.user.email !== user.email) setState({ ...state, user: { uid: user.uid, email: user.email } })
          return
        }
        // ログアウト・別ユーザーへの切替
        endSession(true)
        if (user) startSession(user)
        else setState(SIGNED_OUT)
        return
    }
  }

  /** ライフサイクルが今も有効か（停止されていない、かつ api-client への登録が置き換えられていない） */
  const isLive = (l: Lifecycle | null): l is Lifecycle => l !== null && lifecycle === l && l.registration.isActive()

  const beginOperation = (kind: Operation['kind']): Operation => {
    if (!isLive(lifecycle)) throw new AuthOperationCancelledError()
    if (operation) throw new AuthBusyError()
    const op: Operation = { id: nextOperationId++, kind, lifecycle }
    operation = op
    return op
  }
  /** 操作が今も有効か（manager が停止・再開されていないか、別の操作に置き換わっていないか） */
  const isOperationValid = (op: Operation) => operation === op && isLive(op.lifecycle)
  const finishOperation = (op: Operation) => {
    if (operation === op) operation = null
  }

  /** ログイン・登録の共通処理。結果は返されたユーザーではなく、認証基盤の現在のユーザーで確定する。 */
  const runSignInOperation = async (
    kind: 'sign-in' | 'sign-up',
    action: (adapter: AuthAdapter) => Promise<AdapterUser>,
  ) => {
    if (!adapter) throw new AuthUnavailableError()
    // 停止済み・置き換え済みの manager では新しい操作を始めない
    if (!isLive(lifecycle)) throw new AuthOperationCancelledError()
    if (state.status === 'signed-in') throw new AlreadySignedInError()
    if (state.status !== 'signed-out') throw new AuthBusyError()
    const op = beginOperation(kind)
    let user: AdapterUser
    try {
      user = await action(adapter)
    } catch (error) {
      if (!isOperationValid(op)) throw new AuthOperationCancelledError()
      finishOperation(op)
      throw error
    }
    if (!isOperationValid(op)) throw new AuthOperationCancelledError()
    finishOperation(op)
    handleUser(adapter.currentUser())
    // 認証基盤の現在のユーザーがこの操作の結果と一致しない（別の変化と競合した）場合、画面は成功として扱わない
    const settled = readState()
    if (settled.status !== 'signed-in' || settled.user.uid !== user.uid) throw new AuthOperationCancelledError()
  }

  /**
   * ライフサイクルを終える（stop と、登録が置き換えられたときの共通処理）。
   * 購読解除・実行中の認証操作の無効化・現在のセッションの終了（abort）を行い、終えたかを返す。
   */
  const endLifecycle = (ended: Lifecycle): boolean => {
    if (lifecycle !== ended) return false
    lifecycle = null
    operation = null // 実行中の認証操作を無効化する（完了しても状態・画面を更新しない）
    ended.unsubscribe?.()
    return true
  }

  /** 認証状態の通知を処理する。受信時点の currentUser と一致しない（古い）通知は無視する。 */
  const handleNotification = (owner: Lifecycle, user: AdapterUser | null) => {
    if (!adapter || !isLive(owner)) return
    const current = adapter.currentUser()
    if ((user?.uid ?? null) !== (current?.uid ?? null)) return
    handleUser(user)
  }

  const manager: AuthSessionManager = {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    start() {
      if (lifecycle) return
      // registration は登録直後に確定する（置き換え通知は、後で別の manager が登録したときにだけ届く）
      let current: Lifecycle | null = null
      const registration = registerAuthSessionProvider(provider, () => {
        // 別の manager に置き換えられた: stop を待たずに無効化する（キャッシュは新しい manager が管理する）
        if (current && endLifecycle(current)) {
          endSession(false)
          if (adapter) setState(INITIALIZING)
        }
      })
      current = { registration, unsubscribe: null }
      lifecycle = current
      // まだ解除されていない別の Provider から引き継いだ場合は、その Provider のキャッシュを残さない
      // （旧 Provider は registerAuthSessionProvider の中で無効化済みのため、以後キャッシュに書き込まない）
      if (registration.replacedOther) clearCache()
      const owner = current
      if (adapter) {
        setState(INITIALIZING)
        // 購読直後に同期的に通知されても処理できるよう、ライフサイクルを確定してから購読する
        owner.unsubscribe = adapter.onUserChanged((user) => {
          // 停止済み・置き換え済みのライフサイクルへの通知は handleNotification で無視する
          handleNotification(owner, user)
        })
      }
    },
    stop() {
      const ended = lifecycle
      // 停止済み、または置き換えられて無効化済みなら何もしない（新しい登録・キャッシュに触れない）
      if (!ended || !endLifecycle(ended)) return
      const owned = ended.registration.isActive()
      ended.registration.unregister()
      const hadSession = active !== null || state.status === 'signing-out' || state.status === 'sign-out-failed'
      endSession(false)
      // 新しい Provider に置き換えられている場合、そのキャッシュは消さない（置き換え時に新しい側が除去済み）
      if (owned && hadSession) clearCache()
      if (adapter) setState(INITIALIZING)
    },
    signIn: (email, password) => runSignInOperation('sign-in', (a) => a.signIn(email, password)),
    signUp: (email, password) => runSignInOperation('sign-up', (a) => a.signUp(email, password)),
    async signOut(reason) {
      if (!adapter) return
      if (!isLive(lifecycle)) throw new AuthOperationCancelledError()
      if (state.status === 'signed-out') return
      if (state.status !== 'signed-in' && state.status !== 'sign-out-failed') throw new AuthBusyError()
      const op = beginOperation('sign-out')
      // ログアウトの完了を待たずに、旧セッションの通信・キャッシュを破棄する
      endSession(true)
      setState(SIGNING_OUT)
      let failure: unknown = null
      try {
        await adapter.signOut()
      } catch (error) {
        failure = error
      }
      if (!isOperationValid(op)) throw new AuthOperationCancelledError()
      finishOperation(op)
      // 成功・失敗のどちらでも、認証基盤の現在のユーザーで結果を確定する
      if (adapter.currentUser() === null) {
        setState(reason === 'expired' ? { ...SIGNED_OUT, expired: true } : SIGNED_OUT)
        return
      }
      setState(SIGN_OUT_FAILED)
      throw failure ?? new SignOutUnconfirmedError()
    },
    captureSession: () => (isLive(lifecycle) && active ? active.ref : null),
    isCurrentSession: (ref) =>
      ref != null && isLive(lifecycle) && active !== null && active.ref === ref && !active.controller.signal.aborted,
  }
  return manager
}
