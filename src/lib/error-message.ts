import {
  ApiAbortError,
  ApiConfigError,
  ApiError,
  ApiNetworkError,
  ApiResponseFormatError,
} from '@/lib/api-client'

// 画面に表示するエラー文言はこの関数で作る。
// 生の例外メッセージ・スタックトレース・バックエンドの診断文字列は返さない（固定文言＋HTTP ステータスのみ）。
export function getPublicErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return `サーバーがエラーを返しました（HTTP ${error.status}）`
  if (error instanceof ApiResponseFormatError) return 'サーバーの応答形式が不正です'
  if (error instanceof ApiNetworkError) return 'サーバーに接続できませんでした'
  if (error instanceof ApiAbortError) return '通信は中断されました'
  if (error instanceof ApiConfigError) return 'API の接続先が設定されていません'
  return '予期しないエラーが発生しました'
}
