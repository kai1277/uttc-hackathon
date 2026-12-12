# listings feature（商品出品・編集・取り下げ・画像管理）

FE-04 の実装です。**API（I2〜I7・U2）は `mocks/mock-backend.ts` のモックで動作し、正式 API への通信は行いません。**

| ディレクトリ | 責務 |
| --- | --- |
| `api/` | API 関数（`getItem` / `createItem` / `updateItem` / `withdrawItem` / `getCategories` / `uploadImage` / `getMe`）と、レスポンスの型ガード（`parsers.ts`） |
| `mocks/` | 契約に沿ったメモリ上のモック。`api/` 以外から import しない |
| `hooks/` | Query（`listingKeys`）、セッション照合付き Mutation、画像の選択・object URL 管理、二重実行防止 |
| `components/` | 出品フォーム・編集画面・取り下げ・画像選択・AI ボタンの配置（クラス名は `listing-`） |
| `types/` | 契約の DTO（snake_case） |
| `utils/` | 入力検証・画像ファイルの事前確認・エラー文言・表示ラベル・UUID |

## モックの仕様
- 状態はメモリ上のみ（再読み込みで初期化）。状態の変更は呼び出し時点に行い、応答だけを 400ms 遅らせる。
- Firebase UID → 内部ユーザー UUID の暫定マッピング: モック起動後に最初に解決されたユーザーが「デモ出品者」。
  2 人目以降は新しい UUID（デモ商品の編集権限なし）。出品者本人の判定は内部 UUID（`seller.id` と `GET /api/me` の `id`）で行う。
- デモ商品（`/products/<ID>/edit` で開く）: `d0000001-0000-4000-8000-00000000000{1..5}` = 販売中・取引中・売り切れ・取り下げ済み・他の出品者。
- 画像: サイズと先頭バイトの形式判定のみ再現（総画素数・アニメーション・再エンコード等は再現しない）。ImageUpload に URL は含まない。

## 正式 API への移行
1. `api/*.ts` の各関数を JSDoc の `apiClient` 呼び出しに置き換え、モック専用の `firebaseUid` 引数を削除する（hooks の呼び出しも合わせる）。
2. `POST /api/images` は multipart/form-data が必要だが、共通 API クライアントは現在 JSON のみ送れる（要相談）。
3. `GET /api/me` の取得を mypage 等と共通化するか判断する（BE-02 完了後）。
4. `mocks/` と、`app/routes/product-new.tsx`・`product-edit.tsx` のモック注記を削除する。

**注意:** モックは本番ビルドの JS に含まれる。本番公開前に正式 API への置き換えとあわせて除去すること。
