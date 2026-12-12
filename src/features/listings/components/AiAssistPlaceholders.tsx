// AI・ML 機能（M1 説明文生成・M2 価格予測）の UI の配置のみ。
// 入出力の契約が暫定（AI-01 / ML-01 で確定）のため、通信・型は定義しない。ボタンは無効のままにする。

/** 商品説明文の入力欄付近に置く「AIで説明文を生成」（未接続）。 */
export function AiDescriptionAssist() {
  return (
    <div className="listing-ai">
      <button type="button" disabled aria-describedby="listing-ai-description-note">
        AIで説明文を生成（準備中）
      </button>
      <p id="listing-ai-description-note" className="listing-hint">
        この機能はまだ接続されていません。現在は利用できず、説明文は自動生成されません。
      </p>
    </div>
  )
}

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
