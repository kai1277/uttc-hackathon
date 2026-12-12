# transactions feature（購入確認・購入状況の確認・取引詳細）／ mypage feature

購入確認と結果照会の商品情報は I2、本人確認は U2 から取得します。T1〜T6 は FE-INT-03 までモックです。購入操作時に商品 ID・名前・価格をモックに渡します。実出品者とモック上の販売者は別のため、実出品者の販売履歴には反映されません。
契約: uttc-hackathon-backend の `docs/openapi.yaml`・`docs/api-contract.md`（U2・U3・U5・I2・T1〜T6、§6.1）。

| 場所 | 責務 |
| --- | --- |
| `mocks/marketplace-mock.ts` | 擬似バックエンド（ユーザー・商品・取引のメモリ上の状態、契約どおりの応答とエラー、権限・状態遷移の検証、障害の注入 `mockControl`） |
| `mocks/seed.ts` | 初期データ。商品 ID・商品名・価格は FE-03 のサンプル商品と一致（値を複製） |
| `api/` | T1〜T6（モック）・I2（正式 API） の呼び出しとレスポンスの型ガード。`client.ts` が送信先（現在はモック） |
| `utils/purchase-outcome.ts` | 購入結果が不明な場合の確認処理（§6.1。購入 API は呼ばない） |
| `utils/classify-purchase-error.ts` | 購入の失敗の分類（結果不明・価格変更・取り下げ・自分の商品・確定した失敗・中断） |
| `hooks/use-purchase-flow.ts` | 購入確認画面の状態（送信・価格変更・確認中・未確定・他の人が購入 等）とセッション照合 |
| `hooks/purchase-mutation.ts`・`use-transaction-action.ts` | 購入・発送/受取確認/キャンセルの Mutation 設定（FE-02 の規約） |
| `components/` | `ProductPurchaseView`・`TransactionDetailView`・`TransactionHistoryList`・`StatusBadge`、開発時のみの `MockScenarioPanel` |

mypage feature（`features/mypage`）はプロフィール（U2・U3）と自分の出品一覧（U5）を持ち、購入履歴・販売履歴は
`TransactionHistoryList`（`features/transactions` の公開インターフェース）を使う。取引の取得・状態管理は transactions だけにある。

## Query Key（すべて Firebase UID を含む）

- `['transactions', uid, 'list', params]` / `['transactions', uid, 'detail', id]` / `['transactions', uid, 'purchase-item', itemId]`
- `['users', 'me', uid]` / `['mypage', uid, 'items', userId, filter, offset]`

## 開発時の動作確認

購入確認画面には開発時（`npm run dev`）だけ「モック操作」パネルが表示され、次の購入 POST の障害
（購入前の通信障害・購入成立後の通信障害・5xx・遅れて成立・応答なし）、価格変更、他の利用者の購入、取り下げ、
取引一覧の取得失敗を再現できる。状態はメモリ上だけなので再読み込みで初期化される。

## 正式 API への移行

1. `api/client.ts` の `marketplaceRequest(path, opts)` 呼び出しを `apiClient.<method>(path, ..., { auth: true, signal })` に置き換え、
   モック専用の `actorUid`・`isSessionActive` 引数を api/・hooks から削除する（Firebase UID は queryKey にだけ使う）。
2. `mocks/`・`components/MockScenarioPanel.tsx` を削除し、画面の「モックデータ」の注記（`MypageView`・`app/routes/product-purchase.tsx`）を削除する。
3. 画像の署名付き URL の期限切れ時の再取得（契約 §2.1）は未実装（現在は代替表示のみ）。
4. 購入 POST は共通クライアントの401再送対象から除外する。
5. `scripts/verify/transactions-*.verify.mjs` はモック前提。正式 API 接続時はモック API サーバー（`scripts/verify/mock-api.mjs`）を使う形に更新する。

**注意:** モックは本番ビルドの JS に含まれる（開発時の操作パネルは除外される）。本番公開前に正式 API への置き換えとあわせて除去すること。
