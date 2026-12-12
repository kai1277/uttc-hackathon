/** Firebase の設定がない環境での案内（設定値や内部情報は表示しない）。 */
export function AuthUnavailableNotice() {
  return (
    <div className="error-message" role="alert">
      <p className="error-title">現在ログイン機能を利用できません</p>
      <p className="error-detail">認証が設定されていません。時間をおいて再度お試しください。</p>
    </div>
  )
}
