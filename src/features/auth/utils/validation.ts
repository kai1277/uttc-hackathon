// ログイン・登録フォームの入力チェック（形式のみ。最終的な判定は Firebase が行う）。
// 戻り値は表示用の固定文言。問題がなければ null。

export const PASSWORD_MIN_LENGTH = 6 // Firebase Authentication の最低要件
export const PASSWORD_MAX_LENGTH = 4096
export const EMAIL_MAX_LENGTH = 254

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+$/

export function validateEmail(email: string): string | null {
  const value = email.trim()
  if (value === '') return 'メールアドレスを入力してください'
  if (value.length > EMAIL_MAX_LENGTH || !EMAIL_PATTERN.test(value)) return 'メールアドレスの形式が正しくありません'
  return null
}

export function validateLoginInput(email: string, password: string): string | null {
  return validateEmail(email) ?? (password === '' ? 'パスワードを入力してください' : null)
}

export function validateRegisterInput(email: string, password: string, passwordConfirm: string): string | null {
  const emailError = validateEmail(email)
  if (emailError) return emailError
  if (password.length < PASSWORD_MIN_LENGTH) return `パスワードは ${PASSWORD_MIN_LENGTH} 文字以上で入力してください`
  if (password.length > PASSWORD_MAX_LENGTH) return 'パスワードが長すぎます'
  if (password !== passwordConfirm) return 'パスワード（確認）が一致しません'
  return null
}
