/** 価格入力欄付近に置く「AIで参考価格を確認」と参考価格の表示領域（未接続）。 */
export function AiPriceAssist() {
  return (
    <div className="listing-ai">
      <button type="button" disabled aria-describedby="listing-ai-price-note">
        AIで参考価格を確認（準備中）
      </button>
      <p className="listing-hint" aria-live="polite">
        参考価格: <span>—</span>
      </p>
      <p id="listing-ai-price-note" className="listing-hint">
        この機能はまだ接続されていません。参考価格は表示されません。
      </p>
    </div>
  )
}
