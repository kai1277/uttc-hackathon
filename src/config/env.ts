// 環境変数の読み込みはこのファイルに集約する。各所で import.meta.env を直接参照しない。

const rawApiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? ''

/**
 * Firebase の Web クライアント設定（公開してよい識別子のみ）。
 * サービスアカウントキー等のサーバー側の秘密情報はここに含めない（VITE_* は誰でも読める）。
 */
export type FirebaseClientConfig = {
  readonly apiKey: string
  readonly authDomain: string
  readonly projectId: string
  readonly appId: string
}

/** 4 つすべてが設定されている場合のみ設定を返す。1 つでも欠けていれば null（認証機能は無効になる）。 */
function readFirebaseConfig(): FirebaseClientConfig | null {
  const apiKey = (import.meta.env.VITE_FIREBASE_API_KEY ?? '').trim()
  const authDomain = (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN ?? '').trim()
  const projectId = (import.meta.env.VITE_FIREBASE_PROJECT_ID ?? '').trim()
  const appId = (import.meta.env.VITE_FIREBASE_APP_ID ?? '').trim()
  if (!apiKey || !authDomain || !projectId || !appId) return null
  return { apiKey, authDomain, projectId, appId }
}

export const env = {
  /** バックエンド API のベース URL（末尾スラッシュは除去済み）。未設定の場合は空文字。 */
  apiBaseUrl: rawApiBaseUrl.trim().replace(/\/+$/, ''),
  /** `vite`（dev server）で動作中か。本番ビルドでは false。診断情報の表示可否に使う。 */
  isDevelopment: import.meta.env.DEV,
  /** Firebase の公開クライアント設定。未設定（または不完全）の場合は null。 */
  firebase: readFirebaseConfig(),
} as const

export const isApiConfigured = env.apiBaseUrl !== ''
