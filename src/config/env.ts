// 環境変数の読み込みはこのファイルに集約する。各所で import.meta.env を直接参照しない。

const rawApiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? ''

export const env = {
  /** バックエンド API のベース URL（末尾スラッシュは除去済み）。未設定の場合は空文字。 */
  apiBaseUrl: rawApiBaseUrl.trim().replace(/\/+$/, ''),
  /** `vite`（dev server）で動作中か。本番ビルドでは false。診断情報の表示可否に使う。 */
  isDevelopment: import.meta.env.DEV,
} as const

export const isApiConfigured = env.apiBaseUrl !== ''
