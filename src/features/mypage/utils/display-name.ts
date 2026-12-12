// 表示名の検証（契約 U3: 前後の空白（全角スペース・タブを含む）を除去した後 1〜50 文字）。
export const DISPLAY_NAME_MAX = 50

export type DisplayNameResult = { ok: true; value: string } | { ok: false; message: string }

export function validateDisplayName(raw: string): DisplayNameResult {
  const value = raw.replace(/^[\s　]+|[\s　]+$/g, '')
  const length = [...value].length // サロゲートペアも 1 文字として数える
  if (length === 0) return { ok: false, message: '表示名を入力してください' }
  if (length > DISPLAY_NAME_MAX) return { ok: false, message: `表示名は ${DISPLAY_NAME_MAX} 文字以内で入力してください` }
  return { ok: true, value }
}
