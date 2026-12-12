/**
 * Firebase Authentication 上のユーザー（アプリ内部のユーザー＝バックエンドの UUID とは別物）。
 * uid は Firebase UID。アプリ内部のユーザー ID（UUID）は GET /api/meで扱う。
 */
export type AuthUser = {
  readonly uid: string
  readonly email: string | null
}

/**
 * 認証状態。
 * - initializing    … 永続化された認証状態を復元中（まだ未ログインと確定していない）
 * - unavailable     … Firebase の設定がない・初期化できない（認証機能は使えない）
 * - signed-out      … 未ログイン
 * - signed-in       … ログイン中。sessionId はログインごとに変わる番号（同じ UID の再ログイン・Provider の再作成でも変わる）
 * - signing-out     … ログアウト処理中。旧セッションは破棄済みで、保護画面・認証付き通信は使えない
 * - sign-out-failed … ログアウトに失敗し、認証基盤にユーザーが残っている（または確認できない）。
 *                     旧セッションは復活させず、保護画面・認証付き通信は使えないまま再試行を促す
 */
export type AuthState =
  | {
      readonly status: 'initializing' | 'unavailable' | 'signed-out' | 'signing-out' | 'sign-out-failed'
      readonly user: null
      readonly sessionId: null
      readonly expired?:boolean
    }
  | { readonly status: 'signed-in'; readonly user: AuthUser; readonly sessionId: number }

export type AuthStatus = AuthState['status']

/**
 * ある時点の認証セッションを表す参照（Mutation 等の開始時に捕捉し、副作用の直前に現在のセッションと照合する）。
 * トークン等の秘密情報は含まない。照合はオブジェクトの同一性で行うため、同じ UID の再ログインや
 * Provider の再作成後のセッションとも一致しない。
 */
export type AuthSessionRef = {
  readonly uid: string
  readonly sessionId: number
}

/** 認証基盤（Firebase SDK）が返すユーザー。getIdToken は Firebase SDK のトークン管理（自動更新）に任せる。 */
export type AdapterUser = {
  readonly uid: string
  readonly email: string | null
  getIdToken(force?:boolean): Promise<string>
}

/**
 * 認証基盤とのやり取り。実装は lib/firebase-adapter.ts（Firebase SDK を使う唯一の場所）。
 * 失敗時の例外は Firebase の AuthError（code: 'auth/...' を持つ）をそのまま投げる。
 */
export type AuthAdapter = {
  /** 認証状態の変化を購読する。購読直後（復元完了後）に現在のユーザーで 1 回呼ばれる。 */
  onUserChanged(listener: (user: AdapterUser | null) => void): () => void
  /** 認証基盤が現在保持しているユーザー（Firebase の auth.currentUser）。認証操作の完了時の照合に使う。 */
  currentUser(): AdapterUser | null
  signIn(email: string, password: string): Promise<AdapterUser>
  signUp(email: string, password: string): Promise<AdapterUser>
  signOut(): Promise<void>
}
