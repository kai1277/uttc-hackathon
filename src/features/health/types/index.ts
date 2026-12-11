export type HealthCheckTarget = {
  label: string
  path: string
  /** 確認範囲の補足（画面に表示する固定文言）。 */
  note?: string
}

/** ヘルスチェック API の成功データ。HTTP 2xx なら補足情報の有無に関わらず必ず返る。 */
export type HealthCheckData = {
  /** バックエンドが返した補足情報（detail / status）。診断情報を含みうるため開発時のみ表示する。 */
  detail?: string
}

/**
 * - loading: 通信中
 * - paused:  オフライン等で通信を待機中
 * - ok / ng: HTTP 通信の成功・失敗
 * - skipped: API の接続先が未設定
 */
export type HealthCheckState = 'loading' | 'paused' | 'ok' | 'ng' | 'skipped'

export type HealthCheckResult = HealthCheckTarget & {
  state: HealthCheckState
  /** 画面に表示してよい文言のみを入れる。 */
  message?: string
}
