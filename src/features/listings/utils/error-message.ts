import { ApiError, errorCode } from '@/lib/api-client'
import { getPublicErrorMessage } from '@/lib/error-message'
export const getApiErrorCode = errorCode

// code ごとの固定文言（サーバーの message は使わない）
const CODE_MESSAGES: Record<string, string> = {
  not_found: '商品が見つかりません',
  forbidden: 'この商品を操作する権限がありません',
  item_not_editable: '販売中ではないため、この商品は編集・取り下げできません',
  invalid_image: '画像が無効になりました（有効期限切れ等）。画像を選び直すか、もう一度送信してください',
  invalid_category: '選択したカテゴリは存在しません。カテゴリを選び直してください',
  validation_error: '入力内容に誤りがあります',
  payload_too_large: '画像のファイルサイズが大きすぎます（5MiB以下）',
  image_dimensions_too_large: '画像の画素数が大きすぎます',
  processed_image_too_large: '画像を処理した結果のファイルサイズが大きすぎます',
  unsupported_media_type: '対応していない画像形式です（JPEG・PNG・WebP）',
  corrupted_image: '画像が壊れているため読み込めません',
  animated_image_not_supported: 'アニメーション画像は使用できません',
  upload_limit_exceeded: 'アップロード中の画像が上限に達しました。時間をおいて再度お試しください',
  service_unavailable: 'サービスを一時的に利用できません',
  ai_unavailable: '説明文を生成できません。時間をおいて再度お試しください',
  storage_unavailable: '画像の保存先を利用できません。時間をおいて再度お試しください',
  user_not_registered: 'ユーザー登録が完了していません',
  unauthorized: 'ログインの有効期限が切れました。再度ログインしてください',
}

/** listings の画面に表示する文言。不明な場合は共通の固定文言（HTTP ステータスのみ）にする。 */
export function getListingErrorMessage(error: unknown): string {
  const code = getApiErrorCode(error)
  if (code && Object.hasOwn(CODE_MESSAGES, code)) return CODE_MESSAGES[code]
  if (error instanceof ApiError && error.status >= 500)
    return 'サーバーで問題が発生しました。時間をおいて再度お試しください'
  return getPublicErrorMessage(error)
}
