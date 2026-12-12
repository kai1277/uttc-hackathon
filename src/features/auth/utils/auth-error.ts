import { isRecord } from '@/utils/type-guards'

/** Firebase の設定がなく、認証機能を使えない。 */
export class AuthUnavailableError extends Error {
  constructor() {
    super('Authentication is not configured')
    this.name = 'AuthUnavailableError'
  }
}

/** ログイン中に、さらにログイン・登録しようとした（画面側で防いでいる想定の実装ミス）。 */
export class AlreadySignedInError extends Error {
  constructor() {
    super('Already signed in')
    this.name = 'AlreadySignedInError'
  }
}

/** 別の認証操作（ログイン・登録・ログアウト）の実行中に、さらに認証操作を始めようとした。 */
export class AuthBusyError extends Error {
  constructor() {
    super('Another authentication operation is in progress')
    this.name = 'AuthBusyError'
  }
}

/**
 * 認証操作の結果が無効になった（Provider の停止、認証状態の別の変化と競合した等）。
 * 画面ではエラー表示・遷移・状態更新をせずに無視する。
 */
export class AuthOperationCancelledError extends Error {
  constructor() {
    super('Authentication operation was superseded')
    this.name = 'AuthOperationCancelledError'
  }
}

/** ログアウトを要求したが、認証基盤にユーザーが残っている（ログアウトを確認できない）。 */
export class SignOutUnconfirmedError extends Error {
  constructor() {
    super('Sign-out could not be confirmed')
    this.name = 'SignOutUnconfirmedError'
  }
}

/** 無効になった認証操作の結果か（画面では無視する）。 */
export const isAuthOperationCancelled = (error: unknown): boolean => error instanceof AuthOperationCancelledError

/** Firebase Authentication のエラーコード（'auth/...'）。それ以外の値なら null。 */
export function getAuthErrorCode(error: unknown): string | null {
  if (!isRecord(error)) return null
  const { code } = error
  return typeof code === 'string' && code.startsWith('auth/') ? code : null
}

export type AuthAction = 'sign-in' | 'sign-up' | 'sign-out'

const INVALID_CREDENTIALS = 'メールアドレスまたはパスワードが正しくありません'
const TOO_MANY_REQUESTS = '試行回数が上限に達しました。しばらく時間をおいてから再度お試しください'
const NETWORK = 'サーバーに接続できませんでした。通信環境を確認してください'
const UNAVAILABLE = '現在ログイン機能を利用できません（認証が設定されていません）'

const FALLBACK: Record<AuthAction, string> = {
  'sign-in': 'ログインに失敗しました',
  'sign-up': 'ユーザー登録に失敗しました',
  'sign-out': 'ログアウトに失敗しました',
}

/**
 * 認証エラーを画面に表示する固定文言に変換する。
 * Firebase の error.message・エラーコード・メールアドレス等の入力値は返さない。
 * ログイン失敗では「存在しない」「パスワード違い」「無効化されたアカウント」を同じ文言にし、
 * 登録失敗では既存アカウントの有無を断定しない（画面表示の配慮であり、これだけでアカウントの列挙は防げない。
 * Firebase 側のメールアドレス列挙保護の設定と合わせて扱う）。
 */
export function getAuthErrorMessage(error: unknown, action: AuthAction): string {
  if (error instanceof AuthUnavailableError) return UNAVAILABLE
  if (error instanceof AuthBusyError) return '他の認証処理を実行中です。完了してから再度お試しください'
  const code = getAuthErrorCode(error)
  switch (code) {
    case 'auth/network-request-failed':
      return NETWORK
    case 'auth/too-many-requests':
      return TOO_MANY_REQUESTS
    case 'auth/operation-not-allowed':
    case 'auth/invalid-api-key':
    case 'auth/api-key-not-valid.-please-pass-a-valid-api-key.':
      return UNAVAILABLE
  }
  if (action === 'sign-in') {
    switch (code) {
      case 'auth/invalid-credential':
      case 'auth/invalid-login-credentials':
      case 'auth/user-not-found':
      case 'auth/wrong-password':
      case 'auth/invalid-email':
      case 'auth/missing-password':
      case 'auth/user-disabled':
        return INVALID_CREDENTIALS
    }
  }
  if (action === 'sign-up') {
    switch (code) {
      case 'auth/email-already-in-use':
        return 'このメールアドレスでは登録できませんでした。既にアカウントをお持ちの場合はログインしてください'
      case 'auth/invalid-email':
        return 'メールアドレスの形式が正しくありません'
      case 'auth/weak-password':
      case 'auth/password-does-not-meet-requirements':
        return 'パスワードが要件を満たしていません（6 文字以上）'
    }
  }
  return FALLBACK[action]
}
